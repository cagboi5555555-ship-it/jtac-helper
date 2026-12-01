import sys, threading, collections, time
sys.path.insert(0, str(__import__('pathlib').Path(__file__).parent))  # run: speech/.venv/Scripts/python speech/test_listen.py
import listen

cap = listen.Capture.__new__(listen.Capture)
cap.chunks, cap.lock, cap.buffer_sec, cap.started = collections.deque(), threading.Lock(), 3, None
cap.rate, cap.channels = 48000, 2
cap.start = lambda: setattr(cap, 'started', time.monotonic() - cap.buffer_sec)

cap.start()
for _ in range(5): cap.take(b'A' * 8)
items, rate, ch = cap.stop()
cap.start()  # the next Record starts before the first is transcribed
for _ in range(3): cap.take(b'B' * 8)
assert b''.join(items) == b'A' * 40, 'the first recording keeps exactly its own audio'
assert (rate, ch) == (48000, 2)
items2, _, _ = cap.stop()
assert b'B' * 24 in b''.join(items2)

class FakeEar:
    def pieces(self, part, cfg, tail=''):
        return [(0, len(part) / 16000, [{'w': 'word', 's': 0, 'e': 1}])]

cap.start()
live = listen.Live(FakeEar(), cap, {})
pcm = (b'\x10\x00' * 2) * 48000  # one second of stereo 16-bit
for _ in range(3): cap.take(pcm)
live.running = False
items, rate, ch = cap.stop()
cap.start(); cap.take(b'\x00\x00' * 4)  # a new Record must not leak into the old one
words, seconds = live.finish(items)
assert abs(seconds - 3) < 0.01, seconds
print('stop audio passed')
