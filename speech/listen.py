# Speech sidecar for pilot mode. JSON lines on stdin, JSON lines on stdout.
# Keeps the last bufferSec seconds of what the PC plays in memory (never on disk), records from
# there on "start", and on "stop" transcribes with faster-whisper; the audio is saved only if asked.
import json, os, pathlib, sys, threading, time, wave, collections, site

for sp in site.getsitepackages() + [getattr(sys, '_MEIPASS', '')]:
    for sub in ('cublas', 'cudnn'):
        d = pathlib.Path(sp, 'nvidia', sub, 'bin')
        if d.exists():
            os.add_dll_directory(str(d)); os.environ['PATH'] = f'{d};{os.environ["PATH"]}'

import numpy as np

MAX_SEC = 300
out_lock = threading.Lock()


def say(**msg):
    with out_lock:
        sys.stdout.write(json.dumps(msg) + '\n'); sys.stdout.flush()


class Capture:
    def __init__(self):
        import pyaudiowpatch as pyaudio
        self.pa = pyaudio.PyAudio()
        dev = self.pa.get_default_wasapi_loopback()
        self.rate, self.channels, self.name = int(dev['defaultSampleRate']), dev['maxInputChannels'], dev['name']
        self.chunks = collections.deque()  # (arrival time, bytes)
        self.buffer_sec, self.started = 15, None
        self.lock = threading.Lock()
        self.stream = self.pa.open(format=pyaudio.paInt16, channels=self.channels, rate=self.rate, input=True,
                                   input_device_index=dev['index'], frames_per_buffer=1024, stream_callback=self.take)

    def take(self, data, _frames, _info, _status):
        now = time.monotonic()
        with self.lock:
            self.chunks.append((now, data))
            keep_from = self.started if self.started is not None else now - self.buffer_sec
            keep_from = max(keep_from, now - MAX_SEC)
            while self.chunks and self.chunks[0][0] < keep_from:
                self.chunks.popleft()
        return (None, 0)  # paContinue

    def start(self):
        with self.lock:
            self.started = time.monotonic() - self.buffer_sec

    def stop(self):
        with self.lock:
            data = b''.join(c for _t, c in self.chunks)
            self.started = None
        return data


def unloop(words):
    out, seen, sentence = [], set(), []
    for w in words:
        sentence.append(w)
        if w['w'].endswith(('.', '?', '!')):
            key = ' '.join(x['w'].lower() for x in sentence)
            if key in seen:
                return out
            seen.add(key); out += sentence; sentence = []
    return out + sentence


def cuda_libs():
    # the installer ships without the 1 GB CUDA libraries; without them the graphics card cannot be used
    import ctypes
    try:
        ctypes.WinDLL('cublas64_12.dll'); ctypes.WinDLL('cudnn64_9.dll')
        return True
    except OSError:
        return False


class Ear:
    def __init__(self):
        self.model, self.key, self.lock = None, None, threading.Lock()

    def load(self, engine, models):
        with self.lock:
            return self._load(engine, models)

    def warm(self, engine, models):
        try:
            self.load(engine, models)
        except Exception as e:
            say(event='error', reason='model', detail=str(e))

    def _load(self, engine, models):
        import ctranslate2
        from faster_whisper import WhisperModel
        gpu = ctranslate2.get_cuda_device_count() > 0 and cuda_libs()
        name = 'small.en' if engine == 'light' else 'large-v3-turbo'
        device = 'cuda' if gpu and engine != 'light' else 'cpu'
        key = (name, device)
        if key != self.key:
            say(event='model', state='loading', name=name, device=device)
            try:
                self.model = WhisperModel(name, device=device, compute_type='float16' if device == 'cuda' else 'int8', download_root=models or None)
            except Exception:
                if device != 'cuda':
                    raise
                device, key = 'cpu', (name, 'cpu')
                self.model = WhisperModel(name, device='cpu', compute_type='int8', download_root=models or None)
            self.key = key
            say(event='model', state='ready', name=name, device=device)
        return self.model

    def hear(self, pcm, rate, channels, cfg):
        samples = np.frombuffer(pcm, np.int16).reshape(-1, channels).mean(axis=1) / 32768
        # loopback audio is captured before the volume knob and can be very quiet (real briefs peak near 0.006)
        if len(samples) < 2 * rate or np.abs(samples).max() < 0.0003:
            return '', [], len(samples) / rate  # silence: Whisper would invent words ("We'll be right back.")
        idx = np.arange(0, max(len(samples) - 1, 0), rate / 16000)
        clip = np.interp(idx, np.arange(len(samples)), samples).astype(np.float32)
        model = self.load(cfg.get('engine', 'auto'), cfg.get('models', ''))
        # no VAD: it cut real briefs down to one line (clip 16:58); the parser drops Whisper's made-up endings
        segments, _ = model.transcribe(clip, language='en', initial_prompt=cfg.get('prompt') or None, vad_filter=False, word_timestamps=True,
                                       temperature=0.0)  # no retries: retrying a loop took 262 s on an 82 s brief; loops are filtered below
        words = []
        for s in segments:
            if s.no_speech_prob > 0.6 and s.avg_logprob < -1:
                continue
            ws = [{'w': w.word.strip(), 's': round(w.start, 2), 'e': round(w.end, 2)} for w in (s.words or [])]
            # a looping segment ("Final attack heading 1-8-0." x20) compresses far better than speech (13 against ~1.4):
            # keep it up to the first sentence it repeats
            words += unloop(ws) if s.compression_ratio > 2.4 else ws
        return ' '.join(w['w'] for w in words), words, len(clip) / 16000


def save_clip(path, pcm, rate, channels, heard, words, seconds):
    p = pathlib.Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(p), 'wb') as w:
        w.setnchannels(channels); w.setsampwidth(2); w.setframerate(rate); w.writeframes(pcm)
    p.with_suffix('.heard.json').write_text(json.dumps({'heard': heard, 'words': words, 'seconds': seconds}), encoding='utf8')


def transcribe_file(ear, path, cfg):
    # an added recording: write <name>.heard.json next to it, like a recording made in the app
    try:
        with wave.open(path) as w:
            rate, channels, pcm = w.getframerate(), w.getnchannels(), w.readframes(w.getnframes())
        heard, words, seconds = ear.hear(pcm, rate, channels, cfg)
        pathlib.Path(path).with_suffix('.heard.json').write_text(json.dumps({'heard': heard, 'words': words, 'seconds': seconds}), encoding='utf8')
        say(event='file', path=path, heard=heard, seconds=round(seconds, 1))
    except Exception as e:
        say(event='error', reason='file', detail=str(e), path=path)


class Buttons:
    # mouse buttons bound in the app (Middle, Mouse4, Mouse5): a press is reported, never blocked from the game
    def __init__(self):
        self.map, self.listener = {}, None

    def update(self, new, clear=False):
        self.map = dict(new)
        if self.map and not self.listener:
            from pynput import mouse
            names = {mouse.Button.middle: 'Middle', mouse.Button.x1: 'Mouse4', mouse.Button.x2: 'Mouse5'}

            def click(_x, _y, button, pressed):
                action = self.map.get(names.get(button))
                if pressed and action:
                    say(event='button', action=action)
            self.listener = mouse.Listener(on_click=click, daemon=True)
            self.listener.start()


def main():
    cfg, ear = {}, Ear()
    try:
        cap = Capture()
    except Exception as e:
        say(event='error', reason='no_audio', detail=str(e)); return
    say(event='ready', device=cap.name)
    busy = threading.Lock()
    buttons = Buttons()

    def finish(save):
        with busy:
            pcm = cap.stop()
            if not pcm:
                say(event='heard', heard='', words=[], seconds=0, file=''); return
            try:
                heard, words, seconds = ear.hear(pcm, cap.rate, cap.channels, cfg)
                file = ''
                if save:
                    save_clip(save, pcm, cap.rate, cap.channels, heard, words, seconds); file = save
                say(event='heard', heard=heard, words=words, seconds=round(seconds, 1), file=file)
            except Exception as e:
                say(event='error', reason='transcribe', detail=str(e))

    for line in sys.stdin:
        try:
            msg = json.loads(line)
        except ValueError:
            continue
        cmd = msg.get('cmd')
        if cmd == 'config':
            cfg.update({k: msg[k] for k in ('engine', 'models', 'prompt') if k in msg})
            if isinstance(msg.get('bufferSec'), (int, float)):
                cap.buffer_sec = max(0, min(60, msg['bufferSec']))
        elif cmd == 'start':
            cap.start(); say(event='recording')
        elif cmd == 'stop':
            threading.Thread(target=finish, args=(msg.get('save') or '',), daemon=True).start()
        elif cmd == 'buttons':
            buttons.update(msg.get('map') or {}, clear=True)
        elif cmd == 'file':
            threading.Thread(target=transcribe_file, args=(ear, msg.get('path', ''), cfg), daemon=True).start()
        elif cmd == 'warm':
            threading.Thread(target=ear.warm, args=(cfg.get('engine', 'auto'), cfg.get('models', '')), daemon=True).start()
        elif cmd == 'quit':
            break


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        say(event='error', reason='crash', detail=str(e))
