"""Synthesise Cap Duel's original sound effects (no third-party samples).

Run: python3 tools/make_sounds.py  ->  android/app/src/main/res/raw/*.wav
"""
import array, math, os, wave

RATE = 44100
OUT = os.path.join(os.path.dirname(__file__), '..', 'android', 'app', 'src', 'main', 'res', 'raw')


def tone(freq, length, gain=0.5, attack=0.004, decay=8.0, harmonics=((1, 1.0),), glide_to=None):
    n = int(RATE * length)
    samples = []
    phase = 0.0
    for i in range(n):
        t = i / RATE
        f = freq if glide_to is None else freq + (glide_to - freq) * (i / n)
        phase += 2 * math.pi * f / RATE
        env = min(1.0, t / attack) * math.exp(-decay * t)
        value = sum(amp * math.sin(phase * h) for h, amp in harmonics)
        samples.append(gain * env * value)
    return samples


def mix(*parts):
    """parts: (offset_seconds, samples)"""
    end = max(int(o * RATE) + len(s) for o, s in parts)
    out = [0.0] * end
    for offset, s in parts:
        start = int(offset * RATE)
        for i, v in enumerate(s):
            out[start + i] += v
    return out


def write(name, samples):
    peak = max(1e-9, max(abs(v) for v in samples))
    scale = min(1.0, 0.9 / peak)
    fade = int(RATE * 0.004)
    data = array.array('h')
    for i, v in enumerate(samples):
        tail = min(1.0, (len(samples) - i) / fade)
        data.append(int(max(-1, min(1, v * scale * tail)) * 32767))
    with wave.open(os.path.join(OUT, name + '.wav'), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE)
        w.writeframes(data.tobytes())


bell = ((1, 1.0), (2, 0.35), (3, 0.12))
write('sfx_tap', [v * 0.55 for v in tone(1250, 0.05, decay=70, harmonics=((1, 1.0), (2, 0.4)))])
write('sfx_tick', [v * 0.35 for v in tone(1900, 0.03, decay=120, harmonics=((1, 1.0), (3, 0.2)))])
write('sfx_correct', mix((0, tone(659.25, 0.12, decay=18, harmonics=bell)),
                         (0.075, tone(987.77, 0.32, decay=9, harmonics=bell))))
write('sfx_wrong', mix((0, tone(220, 0.30, decay=7, glide_to=160, harmonics=((1, 1.0), (3, 0.33), (5, 0.12)))),
                       (0.02, tone(110, 0.25, gain=0.35, decay=9, glide_to=82))))
write('sfx_finish', mix(*[(i * 0.085, tone(f, 0.16 if i < 3 else 0.5, decay=12 if i < 3 else 5, harmonics=bell))
                          for i, f in enumerate((523.25, 659.25, 783.99, 1046.5))]))
