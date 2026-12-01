# Speech sidecar for pilot mode. JSON lines on stdin, JSON lines on stdout.
# Keeps the last bufferSec seconds of what the PC plays in memory (never on disk), records from
# there on "start", and on "stop" transcribes with faster-whisper; the audio is saved only if asked.
import json, os, pathlib, subprocess, sys, threading, time, wave, collections, site

for sp in site.getsitepackages() + [getattr(sys, '_MEIPASS', '')]:
    for sub in ('cublas', 'cudnn'):
        d = pathlib.Path(sp, 'nvidia', sub, 'bin')
        if d.exists():
            os.add_dll_directory(str(d)); os.environ['PATH'] = f'{d};{os.environ["PATH"]}'

import numpy as np

MAX_SEC = 400  # the app stops a recording at 290 s; plus up to 60 s kept from before Record (Live reads chunks by index, so none may drop)
# the game comes first: half the cores, below-normal priority (all cores froze the game and the mouse for ~10 s)
THREADS = max(2, (os.cpu_count() or 4) // 2)
try:
    import ctypes
    ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x4000)
except Exception:
    pass
HELPER = pathlib.Path(getattr(sys, '_MEIPASS', pathlib.Path(__file__).parent / 'bin')) / 'capture.exe'
QUIET = 0x08000000  # CREATE_NO_WINDOW


def apps():
    # apps playing sound right now (speech/capture.cs): [{pid, exe, title}]
    try:
        return json.loads(subprocess.run([str(HELPER), 'list'], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=10, creationflags=QUIET).stdout or '[]')
    except Exception:
        return []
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
        self.app, self.helper, self.pid = '', None, 0
        self.stream = self.pa.open(format=pyaudio.paInt16, channels=self.channels, rate=self.rate, input=True,
                                   input_device_index=dev['index'], frames_per_buffer=1024, stream_callback=self.everything)
        threading.Thread(target=self.watch, daemon=True).start()

    def everything(self, data, _frames, _info, _status):
        if not self.helper:  # one app picked and running: the rest of the PC is not heard
            self.take(data)
        return (None, 0)  # paContinue

    # "Listen to": one app (TeamSpeak for TFAR / ACRE radios) instead of everything; followed across restarts of that app
    def watch(self):
        last = None
        while True:
            h = self.helper  # pick() and follow_default() clear it from other threads
            if h and h.poll() is not None:
                self.helper, self.pid, h = None, 0, None
            if self.app and not h:
                found = next((a for a in apps() if a['exe'].lower() == self.app.lower()), None)
                if found:
                    self.pid = found['pid']
                    self.helper = subprocess.Popen([str(HELPER), str(self.pid), str(self.rate), str(self.channels)], stdout=subprocess.PIPE,
                                                   stderr=subprocess.DEVNULL, creationflags=QUIET)
                    threading.Thread(target=self.read, args=(self.helper,), daemon=True).start()
            elif not self.app and h:
                h.kill(); self.helper, self.pid = None, 0
            now = (self.app, bool(self.helper))
            if now != last:
                say(event='source', app=self.app, live=bool(self.helper)); last = now
            time.sleep(3)

    def read(self, helper):
        while True:
            data = helper.stdout.read(self.rate * self.channels // 25)
            if not data:
                return
            if helper is self.helper:
                self.take(data)

    def pick(self, app):
        if app != self.app:
            self.app = app
            h, self.helper = self.helper, None
            if h:
                h.kill()

    def take(self, data):
        now = time.monotonic()
        with self.lock:
            self.chunks.append((now, data))
            keep_from = self.started if self.started is not None else now - self.buffer_sec
            keep_from = max(keep_from, now - MAX_SEC)
            while self.chunks and self.chunks[0][0] < keep_from:
                self.chunks.popleft()

    def since(self, n):
        with self.lock:
            items = list(self.chunks)[n:]
            return b''.join(c for _t, c in items), n + len(items)

    def start(self):
        try:
            self.follow_default()
        except Exception as e:  # keep the device that works; never let Record crash the engine
            say(event='device_error', detail=str(e))
        with self.lock:
            self.started = time.monotonic() - self.buffer_sec

    def follow_default(self):
        import pyaudiowpatch as pyaudio
        pa = pyaudio.PyAudio()  # a fresh one: the old one does not see devices added since
        try:
            dev = pa.get_default_wasapi_loopback()
        except Exception:
            pa.terminate(); return
        if dev['name'] == self.name:
            pa.terminate(); return
        rate, channels = int(dev['defaultSampleRate']), dev['maxInputChannels']
        old, was = self.stream, (self.rate, self.channels)
        with self.lock:  # the new device starts clean: no audio of the old format mixed in
            self.chunks.clear()
            self.rate, self.channels = rate, channels
        try:
            self.stream = pa.open(format=pyaudio.paInt16, channels=channels, rate=rate, input=True,
                                  input_device_index=dev['index'], frames_per_buffer=1024, stream_callback=self.everything)
        except Exception:
            with self.lock:
                self.chunks.clear()
                self.rate, self.channels = was
            pa.terminate(); raise
        try:
            old.stop_stream(); old.close()
        except Exception:
            pass
        self.pa, self.name = pa, dev['name']
        h, self.helper = self.helper, None
        if h:
            h.kill()  # restarted by watch() in the new format
        say(event='device', device=self.name)

    def stop(self):
        # the recording as it is at Stop, with its format: the next Record may start before it is turned into text
        with self.lock:
            items = [c for _t, c in self.chunks]
            self.started = None
            return items, self.rate, self.channels


def to16k(pcm, rate, channels):
    samples = np.frombuffer(pcm, np.int16).reshape(-1, channels).mean(axis=1) / 32768
    idx = np.arange(0, max(len(samples) - 1, 0), rate / 16000)
    return np.interp(idx, np.arange(len(samples)), samples).astype(np.float32)


def memory_gb():
    import ctypes

    class Status(ctypes.Structure):
        _fields_ = [('length', ctypes.c_ulong), ('load', ctypes.c_ulong), ('total', ctypes.c_ulonglong), ('free', ctypes.c_ulonglong),
                    ('pt', ctypes.c_ulonglong), ('pf', ctypes.c_ulonglong), ('vt', ctypes.c_ulonglong), ('vf', ctypes.c_ulonglong), ('ve', ctypes.c_ulonglong)]
    s = Status(); s.length = ctypes.sizeof(Status)
    return s.total / 2 ** 30 if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(s)) else 0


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
        self.model, self.key, self.lock, self.slow, self.busy = None, None, threading.Lock(), False, threading.Lock()

    def load(self, models):
        with self.lock:
            return self._load(models)

    def warm(self, models):
        try:
            self.load(models)
        except Exception as e:
            say(event='error', reason='model', detail=str(e))

    def _load(self, models):
        import ctranslate2
        from faster_whisper import WhisperModel
        gpu = ctranslate2.get_cuda_device_count() > 0 and cuda_libs()
        # picked for the PC: the best model on a graphics card or a strong processor, the small one where it would be slow
        # the big model needs ~2 GB on top of the game: below 16 GB of memory it can make the whole PC swap and freeze
        strong = gpu or ((os.cpu_count() or 4) >= 8 and memory_gb() >= 16 and not self.slow)
        name = 'large-v3-turbo' if strong else 'small.en'
        device = 'cuda' if gpu else 'cpu'
        key = (name, device)
        if key != self.key:
            from faster_whisper.utils import download_model
            try:
                download_model(name, local_files_only=True, cache_dir=models or None)
            except Exception:
                say(event='model', state='downloading', name=name, size='1.6 GB' if strong else '0.5 GB')
            say(event='model', state='loading', name=name, device=device)
            try:
                self.model = WhisperModel(name, device=device, compute_type='float16' if device == 'cuda' else 'int8', download_root=models or None,
                                          cpu_threads=THREADS)
            except Exception:
                if device != 'cuda':
                    raise
                device, key = 'cpu', (name, 'cpu')
                self.model = WhisperModel(name, device='cpu', compute_type='int8', download_root=models or None, cpu_threads=THREADS)
            self.key = key
            say(event='model', state='ready', name=name, device=device)
        return self.model

    # one piece of 16 kHz audio -> [(start, end, words)] per segment (a skipped segment keeps its times, with no words)
    def pieces(self, clip, cfg, tail=''):
        model = self.load(cfg.get('models', ''))
        prompt = ' '.join(x for x in (cfg.get('prompt'), tail) if x) or None
        with self.busy:
            began = time.monotonic()
            # no VAD: it cut real briefs down to one line (clip 16:58); the parser drops Whisper's made-up endings
            # no retries (temperature 0): retrying a loop took 262 s on an 82 s brief; loops are cut below
            segments = list(model.transcribe(clip, language='en', initial_prompt=prompt, vad_filter=False, word_timestamps=True, temperature=0.0)[0])
            took = time.monotonic() - began
        seconds = len(clip) / 16000
        # Whisper always works on a 30 s block, so judge the speed per block: slower than 60 % of real time on the
        # processor means the small model from now on
        if self.key == ('large-v3-turbo', 'cpu') and took > 0.6 * max(seconds, 30) and seconds > 5:
            self.slow = True
        out = []
        for s in segments:
            ws = [] if s.no_speech_prob > 0.6 and s.avg_logprob < -1 else [{'w': w.word.strip(), 's': round(w.start, 2), 'e': round(w.end, 2)} for w in (s.words or [])]
            # a looping segment ("Final attack heading 1-8-0." x20) compresses far better than speech (13 against ~1.4):
            # keep it up to the first sentence it repeats
            out.append((s.start, s.end, unloop(ws) if s.compression_ratio > 2.4 else ws))
        return out

    def hear(self, pcm, rate, channels, cfg):
        clip = to16k(pcm, rate, channels)
        # loopback audio is captured before the volume knob and can be very quiet (real briefs peak near 0.006)
        if len(clip) < 32000 or np.abs(clip).max() < 0.0003:
            return '', [], len(clip) / 16000  # silence: Whisper would invent words ("We'll be right back.")
        words = [w for _s, _e, ws in self.pieces(clip, cfg) for w in ws]
        return ' '.join(w['w'] for w in words), words, len(clip) / 16000


class Live:
    # turns the recording into text while it runs, so Stop only has the last few seconds left.
    # Every STEP seconds of new audio, all finished segments are kept; the last one may be cut mid-word, so it waits.
    # Whisper costs the same for any piece up to 30 s, so pieces are long: a 30 s brief is still one block at Stop,
    # a longer one has only its last block left.
    STEP = 24

    def __init__(self, ear, cap, cfg):
        self.ear, self.cap, self.cfg = ear, cap, cfg
        self.rate, self.channels = cap.rate, cap.channels
        self.clip, self.n, self.leftover, self.done, self.words = np.zeros(0, np.float32), 0, b'', 0, []
        self.running = True
        self.thread = threading.Thread(target=self.run, daemon=True)
        self.thread.start()

    def pull(self, items=None):
        if items is not None:
            data, self.n = b''.join(items[self.n:]), len(items)
        elif self.running:
            data, self.n = self.cap.since(self.n)
        else:
            return
        data = self.leftover + data
        cut = len(data) - len(data) % (2 * self.channels)
        self.leftover = data[cut:]
        if cut:
            self.clip = np.concatenate([self.clip, to16k(data[:cut], self.rate, self.channels)])

    def run(self):
        while self.running:
            time.sleep(1)
            self.pull()
            if len(self.clip) - self.done >= self.STEP * 16000:
                try:
                    self.step(final=False)
                except Exception as e:
                    say(event='error', reason='live', detail=str(e)); return

    def step(self, final):
        part = self.clip[self.done:]
        if len(part) < 8000 or np.abs(part).max() < 0.0003:
            self.done = len(self.clip)  # silence: nothing to turn into text
            return
        segs = self.ear.pieces(part, self.cfg, ' '.join(w['w'] for w in self.words[-40:]))
        if not final and len(segs) < 2:
            return  # one segment still growing: wait for the next step
        keep, upto = (segs, len(part) / 16000) if final else (segs[:-1], segs[-1][0])
        off = self.done / 16000
        new = [{'w': w['w'], 's': round(w['s'] + off, 2), 'e': round(w['e'] + off, 2)} for _s, _e, ws in keep for w in ws]
        # where two pieces meet, Whisper may say the same words again: drop the repeat
        said = lambda ws: [w['w'].lower().strip('.,?!') for w in ws]
        for k in range(min(8, len(new), len(self.words)), 0, -1):
            if said(self.words[-k:]) == said(new[:k]):
                new = new[k:]; break
        self.words += new
        self.done += max(1, int(upto * 16000))

    def finish(self, items):
        self.running = False
        self.thread.join()
        self.pull(items)
        self.step(final=True)
        return self.words, len(self.clip) / 16000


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
    # the hook runs in capture.exe: a hook in this process stalled every click on the PC while Whisper was busy
    def __init__(self):
        self.map, self.helper = {}, None

    def update(self, new, clear=False):
        self.map = dict(new)
        if self.map and not (self.helper and self.helper.poll() is None):
            self.helper = subprocess.Popen([str(HELPER), 'buttons'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                           text=True, creationflags=QUIET)
            threading.Thread(target=self.read, args=(self.helper,), daemon=True).start()
        elif not self.map and self.helper:
            self.helper.kill(); self.helper = None

    def read(self, helper):
        for line in helper.stdout:
            action = self.map.get(line.strip())
            if action and helper is self.helper:
                say(event='button', action=action)


def main():
    cfg, ear = {}, Ear()
    try:
        cap = Capture()
    except Exception as e:
        say(event='error', reason='no_audio', detail=str(e)); return
    say(event='ready', device=cap.name)
    busy = threading.Lock()
    buttons = Buttons()
    live = None

    def finish(save, hint, live, items, rate, channels):
        with busy:
            try:
                pcm = b''.join(items)
                if live:  # real time (experimental): only the rest is left to turn into text
                    words, seconds = live.finish(items)
                else:  # the default: the whole recording at once, after Stop
                    _heard, words, seconds = ear.hear(pcm, rate, channels, cfg) if pcm else ('', [], 0)
                if seconds < 2:
                    words = []  # a tap, not a brief
                heard = ' '.join(w['w'] for w in words)
                file = ''
                if save and pcm:
                    save_clip(save, pcm, rate, channels, heard, words, seconds); file = save
                say(event='heard', heard=heard, words=words, seconds=round(seconds, 1), file=file, hint=hint)
            except Exception as e:
                say(event='error', reason='transcribe', detail=str(e))

    for line in sys.stdin:
        try:
            msg = json.loads(line)
        except ValueError:
            continue
        cmd = msg.get('cmd')
        if cmd == 'config':
            cfg.update({k: msg[k] for k in ('models', 'prompt', 'realtime') if k in msg})
            if isinstance(msg.get('app'), str):
                cap.pick(msg['app'])
            if isinstance(msg.get('bufferSec'), (int, float)):
                cap.buffer_sec = max(0, min(60, msg['bufferSec']))
        elif cmd == 'start':
            cap.start(); live = Live(ear, cap, cfg) if cfg.get('realtime') else None; say(event='recording')
        elif cmd == 'stop':
            if live:
                live.running = False
            threading.Thread(target=finish, args=(msg.get('save') or '', msg.get('hint') or '', live, *cap.stop()), daemon=True).start()
            live = None
        elif cmd == 'apps':
            threading.Thread(target=lambda: say(event='apps', apps=apps()), daemon=True).start()
        elif cmd == 'buttons':
            buttons.update(msg.get('map') or {}, clear=True)
        elif cmd == 'file':
            threading.Thread(target=transcribe_file, args=(ear, msg.get('path', ''), cfg), daemon=True).start()
        elif cmd == 'warm':
            threading.Thread(target=ear.warm, args=(cfg.get('models', ''),), daemon=True).start()
        elif cmd == 'quit':
            break


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        say(event='error', reason='crash', detail=str(e))
