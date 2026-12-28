"""Makes the clips that the notes of a bass are learned from (ADR 0044).

python scripts/bass-clips.py train <data> <out> <count> <seed>   clips to learn from
python scripts/bass-clips.py phone <data> fixtures               the lesson of `pnpm accuracy`

<data> has the folders nsynth (each part with its audio), guitarset (mic and ann) and
babyslakh_16k. All of them are CC BY 4.0.
"""

import glob
import json
import multiprocessing
import os
import re
import sys
from fractions import Fraction

import numpy as np
import scipy.signal as signal
import soundfile

RATE = 48_000
SECONDS = 16
LOWEST = 20
# Of 100 clips: played for real, by a synthesizer, and lessons with loose notes.
REAL, SYNTHETIC = 0.25, 0.15


def hz_of(midi):
    return 440 * 2 ** ((midi - 69) / 12)


def filtered(sound, order, hz, kind):
    return signal.sosfilt(signal.butter(order, hz, kind, fs=RATE, output="sos"), sound)


def read(file):
    sound, rate = soundfile.read(file, always_2d=True)
    return sound[:, 0], rate


def resampled(sound, rate, ratio):
    """Played `ratio` times faster. Returns also the ratio that it really got."""
    by = Fraction(RATE / rate / ratio).limit_denominator(150)
    return signal.resample_poly(sound, by.numerator, by.denominator), RATE / rate / float(by)


# Recordings with their notes ---------------------------------------------------------


def midi_notes(file):
    data = open(file, "rb").read()
    count, division = (int.from_bytes(data[i : i + 2], "big") for i in (10, 12))
    events, start = [], 14
    for _ in range(count):
        at, end = start + 8, start + 8 + int.from_bytes(data[start + 4 : start + 8], "big")
        tick = status = 0

        def number():
            nonlocal at
            value = 0
            while True:
                byte = data[at]
                at += 1
                value = value * 128 + (byte & 127)
                if byte < 128:
                    return value

        while at < end:
            tick += number()
            if data[at] & 128:
                status = data[at]
                at += 1
            if status == 0xFF:
                kind = data[at]
                at += 1
                length = number()
                if kind == 0x51:
                    events.append((tick, 0, int.from_bytes(data[at : at + 3], "big")))
                at += length
            elif status >= 0xF0:
                at += number()
            else:
                kind, first = status >> 4, data[at]
                at += 1
                second = 0
                if kind not in (12, 13):
                    second = data[at]
                    at += 1
                if kind == 9 and second > 0:
                    events.append((tick, 1, first))
        start = end
    notes, tempo, before, seconds = [], 500_000, 0, 0.0
    for tick, kind, value in sorted(events, key=lambda event: event[:2]):
        seconds += (tick - before) * tempo / 1e6 / division
        before = tick
        if kind == 0:
            tempo = value
        else:
            # A bass sounds an octave under what is written.
            notes.append((seconds, value - 12))
    return notes


def jams_notes(file):
    notes = [
        (note["time"], note["value"])
        for part in json.load(open(file))["annotations"]
        if part["namespace"] == "note_midi"
        for note in part["data"]
    ]
    return sorted(notes)


def recordings(data):
    found = {"slakh": [], "guitar": []}
    for track in sorted(glob.glob(f"{data}/babyslakh_16k/Track*")):
        meta = open(f"{track}/metadata.yaml").read()
        for stem, about in re.findall(r"^  (S\d+):\n((?:    .*\n)+)", meta, re.M):
            sound = f"{track}/stems/{stem}.wav"
            if "inst_class: Bass" in about and os.path.exists(sound):
                found["slakh"].append((sound, f"{track}/MIDI/{stem}.mid"))
    # The last guitarist is only for measuring.
    for sound in sorted(glob.glob(f"{data}/guitarset/mic/0[0-4]_*_solo_mic.wav")):
        name = os.path.basename(sound)[: -len("_mic.wav")]
        found["guitar"].append((sound, f"{data}/guitarset/ann/{name}.jams"))
    return found


def played(dice, found):
    """A piece of a recording, in another tuning. A guitar sounds as low as a bass."""
    kind = "slakh" if dice.random() < 0.5 else "guitar"
    sound_file, notes_file = found[kind][dice.integers(len(found[kind]))]
    sound, rate = read(sound_file)
    notes = midi_notes(notes_file) if kind == "slakh" else jams_notes(notes_file)
    shift = dice.uniform(-7, 6) if kind == "slakh" else dice.uniform(-18, -8)
    length = int(SECONDS * 2 ** (shift / 12) * rate)
    first = notes[dice.integers(len(notes))][0] - 0.3
    start = max(0, min(int(first * rate), len(sound) - length))
    sound, ratio = resampled(sound[start : start + length], rate, 2 ** (shift / 12))
    moved = [((at - start / rate) / ratio, midi + 12 * np.log2(ratio)) for at, midi in notes]
    return sound, [note for note in moved if 0 <= note[0] < len(sound) / RATE]


# Loose notes -------------------------------------------------------------------------


def string(dice):
    """What makes the notes of a synthetic string alike."""
    return {
        "stiffness": 10 ** dice.uniform(-5, -3.4),
        "pickup": dice.uniform(0.05, 0.5),
        "dark": dice.uniform(0.2, 1.8),
        "decay": 10 ** dice.uniform(-0.6, 0.6),
        "decay_by_harmonic": dice.uniform(0.05, 0.6),
        "bend": dice.uniform(0, 0.006),
        "rise": dice.uniform(0.0005, 0.012),
        "click": dice.uniform(0, 0.5),
    }


def synthetic_note(dice, midi, seconds, like):
    hz, t = hz_of(midi), np.arange(int(seconds * RATE)) / RATE
    k = np.arange(1, int(min(60, 5000 / hz)) + 1)
    level = np.sin(np.pi * k * dice.uniform(0.04, 0.45)) * np.sin(np.pi * k * like["pickup"])
    level = level / k ** like["dark"] * np.exp(dice.normal(0, 0.35, len(k)))
    decay = like["decay"] * (1 + like["decay_by_harmonic"] * k)
    decay = decay * np.exp(dice.normal(0, 0.3, len(k)))
    turns = np.cumsum(1 + like["bend"] * np.exp(-t / 0.03)) / RATE
    sound = np.zeros(len(t))
    for i, each in enumerate(k):
        its = each * hz * np.sqrt(1 + like["stiffness"] * each**2)
        wave = np.sin(2 * np.pi * its * turns + dice.uniform(0, 2 * np.pi))
        sound += level[i] * np.exp(-decay[i] * t) * wave
    sound *= np.minimum(1, t / like["rise"])
    click = dice.standard_normal(960) * np.exp(-np.arange(960) / 192)
    sound[:960] += click[: len(sound)] * like["click"] * np.abs(sound).max()
    return sound / (np.abs(sound).max() + 1e-9)


def knock(dice):
    length = int(dice.uniform(0.015, 0.08) * RATE)
    sound = dice.standard_normal(length) * np.exp(-np.arange(length) / (length / 5))
    sound = filtered(sound, 2, dice.uniform(100, 1500), "lowpass")
    return sound / np.abs(sound).max()


def add(sound, at, what):
    start = int(at * RATE)
    if 0 <= start < len(sound):
        sound[start : start + len(what)] += what[: len(sound) - start]


def is_in_tune(files):
    """Some instruments of NSynth sound an octave away from the name of their notes."""
    close = 0
    for file in files:
        sound, rate = read(file)
        x = sound[3000 : 3000 + 8192] - sound[3000 : 3000 + 8192].mean()
        size = len(x)
        same = np.fft.irfft(np.abs(np.fft.rfft(x, 2 * size)) ** 2)[:size]
        energy = np.concatenate([[0], np.cumsum(x * x)])
        lag = np.arange(size)
        same = 2 * same / np.maximum(energy[size - lag] + energy[size] - energy[lag], 1e-9)
        lags = range(int(rate / 1400), min(int(rate / 18), size - 1))
        peaks = [i for i in lags if same[i - 1] < same[i] >= same[i + 1]]
        best = max((same[i] for i in peaks), default=0)
        if best > 0.5:
            period = next(i for i in peaks if same[i] > 0.93 * best)
            close += abs(69 + 12 * np.log2(rate / period / 440) - int(file[-11:-8])) < 0.45
    return close >= 10


def nsynth(data):
    """Files of each instrument by note."""
    groups = {}
    for kind in ("bass", "guitar"):
        for file in sorted(glob.glob(f"{data}/nsynth/*/audio/{kind}_*.wav")):
            name, midi, _ = os.path.basename(file)[:-4].rsplit("-", 2)
            if 22 <= int(midi) <= 70:
                groups.setdefault(name, {}).setdefault(int(midi), []).append(file)
    dice, good = np.random.default_rng(1), {}
    for name, notes in groups.items():
        files = [file for each in notes.values() for file in each]
        if len(notes) >= 12 and len(files) >= 30 and is_in_tune(dice.choice(files, 12, False)):
            good[name] = notes
    return good


def sampled_note(dice, instrument, midi):
    near = [note for note in instrument if abs(note - midi) <= 4]
    if not near:
        return None
    note = min(near, key=lambda note: abs(note - midi) + dice.uniform(0, 2))
    sound, rate = read(instrument[note][dice.integers(len(instrument[note]))])
    first = int(np.argmax(np.abs(sound) > 0.04 * np.abs(sound).max()))
    return resampled(sound[max(0, first - 16) :], rate, 2 ** ((midi - note) / 12))[0]


def lesson(dice, instruments, is_synthetic=False):
    """Somebody practises: loose notes, touches, muted strings and strings that ring on."""
    sound, notes = np.zeros((SECONDS + 6) * RATE), []
    names = [name for name in instruments if "synthetic" not in name or dice.random() < 0.2]
    instrument = instruments[names[dice.integers(len(names))]] if names else {}
    is_synthetic = is_synthetic or not instrument
    like, tuning = string(dice), dice.uniform(-0.3, 0.3)
    lowest = 28 if dice.random() < 0.8 else LOWEST + 2
    lowest = lowest if is_synthetic else max(min(instrument), lowest) - 1
    base = midi = int(dice.integers(lowest, lowest + 14))
    usual_gap, melody = 10 ** dice.uniform(-0.8, 0.3), dice.integers(4)
    at = dice.uniform(0.2, 0.8)
    while at < SECONDS - 0.1:
        midi = [
            midi,
            base + int(dice.integers(0, 13)),
            base + int(dice.integers(0, 30)),
            midi if dice.random() < 0.6 else base + int(dice.integers(0, 20)),
        ][melody]
        gap = max(0.11, usual_gap * dice.choice([0.5, 1, 1, 1, 1.5]))
        if is_synthetic:
            note = synthetic_note(dice, midi + tuning, min(gap + 1, 3), like)
        else:
            note = sampled_note(dice, instrument, midi + tuning)
        if note is None:
            midi, base = base, min(max(base, min(instrument)), max(instrument))
            at += 0.05
            continue
        level = dice.uniform(0.3, 1)
        note = note / (np.abs(note[: RATE // 2]).max() + 1e-9) * level
        # Muted by the next one, muted before, or left ringing.
        how = dice.random()
        lasts = gap if how < 0.5 else gap * dice.uniform(0.4, 1)
        lasts = lasts if how < 0.75 else gap + dice.uniform(0, 1.5)
        note = note[: int(lasts * RATE)].copy()
        fade = min(len(note), int(10 ** dice.uniform(-2.4, -1.1) * RATE))
        note[-fade:] *= np.linspace(1, 0, fade)
        add(sound, at, note)
        notes.append((at, midi + tuning))
        if dice.random() < 0.3:
            add(sound, at - dice.uniform(0.03, 0.2), knock(dice) * dice.uniform(0.03, 0.35) * level)
        if dice.random() < 0.15:
            add(sound, at + lasts, knock(dice) * dice.uniform(0.03, 0.3) * level)
        if dice.random() < 0.1 and gap > 0.4:
            muted = at + gap * dice.uniform(0.5, 0.8)
            add(sound, muted, knock(dice) * dice.uniform(0.2, 0.7))
            notes.append((muted, None))
        at += gap * dice.normal(1, 0.03)
    if dice.random() < 0.3:
        # Another string rings along with every note.
        hz = hz_of(base + dice.choice([-5, 5, 7, 10, 12]) + tuning)
        t = np.arange(len(sound)) / RATE
        loudness = signal.lfilter([1 / 9600], [1, 1 / 9600 - 1], np.abs(sound))
        wave = sum(np.sin(2 * np.pi * hz * k * t + k) / k for k in (1, 2, 3))
        sound += dice.uniform(0.05, 0.4) * loudness * wave
    notes = sorted(notes, key=lambda note: note[0])
    return sound[: SECONDS * RATE], [note for note in notes if note[0] < SECONDS - 0.02]


# What the sound goes through ----------------------------------------------------------


def peak(sound, hz, db, q):
    amount, turn = 10 ** (db / 40), 2 * np.pi * hz / RATE
    alpha = np.sin(turn) / 2 / q
    b = np.array([1 + alpha * amount, -2 * np.cos(turn), 1 - alpha * amount])
    a = np.array([1 + alpha / amount, -2 * np.cos(turn), 1 - alpha / amount])
    return signal.lfilter(b / a[0], a / a[0], sound)


def room(dice, sound, seconds, level):
    length = int(seconds * RATE)
    echo = dice.standard_normal(length) * np.exp(-np.arange(length) / (length / 6.9))
    echo = filtered(echo, 1, [80, 3000], "bandpass")
    wet = signal.fftconvolve(sound, echo)[: len(sound)]
    return sound + wet * level * sound.std() / (wet.std() + 1e-9)


def leveled(sound, amount):
    """The automatic gain of a phone."""
    keep = np.exp(-1 / (0.08 * RATE))
    level = np.sqrt(signal.lfilter([1 - keep], [1, -keep], sound**2) + 1e-4)
    return sound / level**amount


def through_equipment(dice, sound):
    def driven(sound, by):
        return np.tanh(by * sound) / np.tanh(by)

    sound = sound / (np.abs(sound).max() + 1e-9)
    if dice.random() < 0.35:
        sound = driven(sound + dice.uniform(0, 0.15), 10 ** dice.uniform(0, 1.1))
    for _ in range(dice.integers(0, 4)):
        hz, db, q = 10 ** dice.uniform(1.6, 3), dice.uniform(-14, 12), dice.uniform(0.5, 5)
        sound = peak(sound, hz, db, q)
    if dice.random() < 0.5:
        sound = room(dice, sound, dice.uniform(0.05, 0.5), dice.uniform(0.03, 0.6))
    if dice.random() < 0.75:
        sound = filtered(sound, int(dice.integers(1, 9)), 10 ** dice.uniform(1.6, 2.3), "highpass")
    if dice.random() < 0.4:
        sound = filtered(sound, int(dice.integers(1, 4)), 10 ** dice.uniform(2.5, 3.8), "lowpass")
    sound = sound / (np.percentile(np.abs(sound), 99.7) + 1e-9)
    if dice.random() < 0.5:
        sound = driven(sound, 10 ** dice.uniform(-0.3, 0.6))
    if dice.random() < 0.3:
        sound = leveled(sound, dice.uniform(0.2, 0.7))
        sound = sound / np.abs(sound).max()
    noise, kind = dice.standard_normal(len(sound)), dice.random()
    if kind < 0.4:
        band = [dice.uniform(40, 120), dice.uniform(250, 900)]
        noise = filtered(noise, 2, band, "bandpass")
    elif kind < 0.6:
        noise = signal.lfilter([1], [1, -0.98], noise)
    if dice.random() < 0.25:
        mains = 2 * np.pi * dice.choice([50, 60]) * np.arange(len(sound)) / RATE
        hum = sum(dice.uniform(0.2, 1.5) * np.sin(k * mains) for k in (1, 2, 3))
        noise = noise / noise.std() + hum
    sound = sound + noise / noise.std() * sound.std() * 10 ** (-dice.uniform(14, 55) / 20)
    if dice.random() < 0.45:
        sound = with_beeps(dice, sound, dice.uniform(0.03, 1))
    if dice.random() < 0.15:
        for _ in range(dice.integers(1, 6)):
            lost = dice.integers(0, len(sound) - 9000)
            sound[lost : lost + int(dice.integers(1, 20)) * 128] = 0
    return sound * dice.uniform(0.3, 0.95) / np.abs(sound).max()


def with_beeps(dice, sound, level):
    """The microphone hears the speaker of the app."""
    hz, length = dice.choice([1109, 1319, 1568, 2093, 3136, 8000]), dice.uniform(0.02, 0.08)
    t = np.arange(int(length * RATE)) / RATE
    beep = level * np.sin(np.pi * t / length) * np.sin(2 * np.pi * hz * t)
    if dice.random() < 0.5:
        beep = np.clip(2 * beep, -level, level)
    sound = sound.copy()
    for at in np.arange(dice.uniform(0, 0.5), len(sound) / RATE - 0.2, dice.uniform(0.3, 1.5)):
        add(sound, at + dice.uniform(0, 0.05), beep)
    return sound


# -------------------------------------------------------------------------------------


def make(job):
    number, seed, out, found, instruments = job
    dice = np.random.default_rng([seed, number])
    kind = dice.random()
    if kind < REAL:
        sound, notes = played(dice, found)
    else:
        sound, notes = lesson(dice, instruments, kind < REAL + SYNTHETIC)
    sound = through_equipment(dice, sound)
    # What sounded before a pluck matters, also for the first one.
    quiet = 1e-4 * dice.standard_normal(RATE // 10)
    name = f"{out}/{number:05}"
    soundfile.write(f"{name}.wav", np.concatenate([quiet, sound]), RATE, subtype="PCM_16")
    labels = [[at + 0.1, None if midi is None else float(midi)] for at, midi in notes]
    json.dump(labels, open(f"{name}.json", "w"))


def train(data, out, count, seed):
    os.makedirs(out, exist_ok=True)
    found, instruments = recordings(data), nsynth(data)
    jobs = ((number, seed, out, found, instruments) for number in range(count))
    with multiprocessing.Pool() as pool:
        for done, _ in enumerate(pool.imap_unordered(make, jobs, 8), 1):
            if done % 500 == 0:
                print(done, flush=True)


def phone(data, out):
    """Notes under the fifth fret, through what a phone does to them."""
    rate, tuning = 16_000, [28, 33, 38, 43]
    for number, name in enumerate(["bass_electronic", "bass_acoustic"]):
        dice = np.random.default_rng(number)
        found = {key: notes for key, notes in nsynth(data).items() if key.startswith(name)}
        instrument = found[sorted(found)[0]]
        sound, notes, at = np.zeros(33 * RATE), [], 0.5
        while at < 30:
            where = int(dice.integers(4)), int(dice.integers(6))
            note = sampled_note(dice, instrument, tuning[where[0]] + where[1])
            gap = dice.choice([0.5, 0.75, 1.0])
            note = note[: int(gap * RATE)] / np.abs(note).max() * dice.uniform(0.5, 1)
            note[-960:] *= np.linspace(1, 0, 960)
            add(sound, at, note)
            if dice.random() < 0.3:
                add(sound, at - dice.uniform(0.05, 0.15), 0.1 * knock(dice))
            notes.append({"string": where[0], "fret": where[1], "attack": round(at, 4)})
            at += gap
        sound = np.tanh(1.5 * room(dice, sound, 0.3, 0.3))
        sound = leveled(filtered(sound, 8, 85, "highpass"), 0.4)
        noise = filtered(dice.standard_normal(len(sound)), 1, [100, 2000], "bandpass")
        sound = sound + noise / noise.std() * sound.std() * 10 ** (-28 / 20)
        beeps = with_beeps(dice, np.zeros(len(sound)), 0.7 * np.abs(sound).max())
        sound = (sound + beeps)[: 32 * RATE]
        sound = signal.resample_poly(sound, 1, RATE // rate)
        sound = 0.7 * sound / np.abs(sound).max()
        soundfile.write(f"{out}/phone-{number + 1}.wav", sound, rate, subtype="PCM_16")
        label = {
            "schema": 1,
            "input": "phone",
            "tuning": ["E1", "A1", "D2", "G2"],
            "a4Hz": 440,
            "frets": 20,
            "gate": 0.05,
            "notes": notes,
        }
        json.dump(label, open(f"{out}/phone-{number + 1}.json", "w", newline="\n"))


if __name__ == "__main__":
    command, data, out, *rest = sys.argv[1:]
    if command == "phone":
        phone(data, out)
    else:
        train(data, out, *map(int, rest))
