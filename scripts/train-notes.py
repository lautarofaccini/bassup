"""Trains the network that hears the notes of a bass (ADR 0044).

Needs PyTorch with a graphics card, the clips of scripts/bass-clips.py and
`cargo build --release -p bassup-dsp-cli`.

python scripts/train-notes.py <clips> <clips to measure> [crates/dsp/src/notes.bin]
"""

import concurrent.futures
import glob
import json
import os
import subprocess
import sys
import tempfile

import numpy as np
import torch
import torch.nn.functional as F
from torch import nn

LISTENER = os.path.abspath("target/release/bassup-dsp")
OUT = sys.argv[3] if len(sys.argv) > 3 else "crates/dsp/src/notes.bin"
DEVICE = "cuda"
# As in crates/dsp/src/notes.rs
LOWEST, NOTES, FEATURES = 20, 54, 45
HIDDEN, NOTHING_HIDDEN, LEAK = (48, 24), 16, 0.01
NOTHING = NOTES
ONE = 8192
# Moments kept of all that there are: those of the same note look alike.
KEPT = 0.5
EPOCHS, BATCH = 16, 1024


def note_at(notes, attack, since):
    """What started with an attack: a note, nothing, or None when it teaches nothing."""
    near = [note for note in notes if attack - 0.045 < note[0] < attack + 0.03]
    if any(attack + 0.03 <= at < attack + since - 0.012 for at, _ in notes):
        return None
    if not near:
        close = any(attack - 0.12 <= at < attack + 0.05 for at, _ in notes)
        return None if close else NOTHING
    midis = {None if midi is None else round(midi) for _, midi in near}
    if len(midis) > 1:
        return None
    midi = midis.pop()
    if midi is None:
        return NOTHING
    # Between two notes nobody knows which one it is.
    is_known = 0 <= midi - LOWEST < NOTES and abs(near[0][1] - midi) <= 0.42
    return midi - LOWEST if is_known else None


def look(job):
    """What the detector sees after each pluck of some clips, and what it was."""
    number, clips, folder = job
    dice = np.random.default_rng(number)
    out = os.path.join(folder, str(number))
    gate = str(dice.choice([0.03, 0.06, 0.1, 0.15]))
    command = [LISTENER, "features", out, gate, *clips]
    lines = subprocess.run(command, capture_output=True, text=True, check=True).stdout
    answers, moments = [], []
    for line in lines.splitlines():
        heard = json.loads(line)
        notes = json.load(open(heard["file"][:-4] + ".json"))
        starts = np.array([at for at, midi in notes if midi is not None])
        for attack, since in heard["moments"]:
            answer = note_at(notes, attack, since)
            before = starts[starts < attack - 0.03]
            # A clear sound a while after a note may be that same note.
            may_be_note = len(before) > 0 and attack - before.max() < 3
            answers.append(-1 if answer is None else answer)
            moments.append((since, may_be_note))
    looks = np.fromfile(out, "<i2").reshape(len(answers), NOTES, FEATURES)
    os.remove(out)
    answers = np.array(answers, np.int64)
    doubtful = np.array([doubt for _, doubt in moments], bool) & (answers == NOTHING)
    doubtful &= looks[:, 0, -1] > ONE / 2
    keep = (answers >= 0) & ~doubtful & (dice.random(len(answers)) < KEPT)
    return looks[keep], answers[keep], np.array([since for since, _ in moments])[keep]


def load(clips):
    files = sorted(glob.glob(f"{clips}/*.wav"))
    with tempfile.TemporaryDirectory() as folder:
        jobs = [(i, files[i : i + 100], folder) for i in range(0, len(files), 100)]
        with concurrent.futures.ThreadPoolExecutor() as pool:
            parts = list(pool.map(look, jobs))
    return [torch.from_numpy(np.concatenate(each)) for each in zip(*parts)]


class Net(nn.Module):
    def __init__(self):
        super().__init__()
        sizes = [FEATURES, *HIDDEN]
        layers = [
            layer
            for size, following in zip(sizes, sizes[1:])
            for layer in (nn.Linear(size, following), nn.LeakyReLU(LEAK))
        ]
        self.note = nn.Sequential(*layers, nn.Linear(HIDDEN[-1], 1))
        self.nothing = nn.Sequential(
            nn.Linear(FEATURES + 2, NOTHING_HIDDEN), nn.LeakyReLU(LEAK), nn.Linear(NOTHING_HIDDEN, 1)
        )

    def forward(self, looks):
        notes = self.note(looks)[..., 0]
        best, which = notes.topk(2, 1)
        look = looks[torch.arange(len(looks), device=looks.device), which[:, 0]]
        nothing = self.nothing(torch.cat([look, best.detach() / 10], 1))
        return torch.cat([notes, nothing], 1)


def check(net, looks, answers, since):
    with torch.no_grad():
        parts = [net(part.to(DEVICE).float() / ONE).softmax(1).cpu() for part in looks.split(4096)]
    says = torch.cat(parts)
    right, sure, results = says.argmax(1) == answers, says.amax(1) > 0.9, []
    for start, end in ((0.03, 0.06), (0.06, 0.1), (0.1, 0.16), (0.16, 0.6)):
        those = (since >= start) & (since < end) & (answers < NOTES)
        both = those & sure
        results.append(
            f"{1000 * start:.0f} ms: {100 * right[those].float().mean():.1f} % right, "
            f"sure of {100 * both.sum() / those.sum():.0f} % and right in "
            f"{100 * right[both].float().mean():.1f} %"
        )
    return "; ".join(results)


torch.manual_seed(0)
looks, answers, _ = load(sys.argv[1])
unheard = load(sys.argv[2])
print(f"{len(looks)} moments to learn from, {len(unheard[0])} to measure", flush=True)
net = Net().to(DEVICE)
steps = EPOCHS * (len(looks) // BATCH)
optimizer = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=1e-3)
rate = torch.optim.lr_scheduler.OneCycleLR(optimizer, 6e-3, total_steps=steps + 1)
for epoch in range(EPOCHS):
    order = torch.randperm(len(looks))
    for some in order[: len(looks) // BATCH * BATCH].split(BATCH):
        answer = net(looks[some].to(DEVICE).float() / ONE)
        wrong = F.cross_entropy(answer, answers[some].to(DEVICE), label_smoothing=0.01)
        optimizer.zero_grad()
        wrong.backward()
        optimizer.step()
        rate.step()
    print(epoch + 1, check(net, *unheard), flush=True)
with open(OUT, "wb") as file:
    for values in net.parameters():
        file.write(values.detach().cpu().numpy().astype("<f4").tobytes())
