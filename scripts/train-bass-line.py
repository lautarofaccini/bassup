"""Trains the networks that hear a recorded bass (ADR 0042).

Needs PyTorch with a graphics card, and before: scripts/bass-examples.mjs
python scripts/train-bass-line.py <examples> [packages/content/src/bass-hearing.json]
"""

import base64
import json
import sys

import numpy as np
import torch
import torch.nn.functional as F
from torch import nn

EXAMPLES = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else "packages/content/src/bass-hearing.json"
DEVICE = "cuda"
# As in packages/core/src/bass-line.ts
LOOKS, LOOKED, LOWEST_LOOK = 12, 96, 17
LOWEST_LINE, HEARD, UNDER, REACH = 22, 49, 20, 61
# One network for each: its seed and its steps.
NETWORKS = [(1, 12_000), (2, 24_000)]
RISES, BATCH = 40, 16
SHARES = {"guitar": 0.27, "song": 0.25, "phrase": 0.33, "drawn": 0.15}
# A rise this close to a note is that note, in seconds. A bit farther it teaches nothing.
SAME, NEAR = 0.06, 0.09


def load():
    looks = np.memmap(f"{EXAMPLES}.f32", dtype=np.float32, mode="r").reshape(-1, LOOKS, LOOKED)
    pieces = []
    for piece in json.load(open(f"{EXAMPLES}.json")):
        rises = np.array(piece["rises"], np.float32)
        count = len(rises)
        if count < 4:
            continue
        there = np.zeros((count, HEARD), np.float32)
        counts = np.ones((count, HEARD), np.float32)
        for at, midi in piece["notes"]:
            away = np.abs(rises - at)
            note = round(midi) - LOWEST_LINE
            if note < 0 or note >= HEARD:
                continue
            for other in (note - 1, note, note + 1):
                if 0 <= other < HEARD and (other == note or abs(midi - LOWEST_LINE - other) < 0.8):
                    counts[away < NEAR, other] = 0
            closest = int(away.argmin())
            if away[closest] < SAME:
                there[closest, note] = 1
        counts[there > 0] = 1
        rows = np.array(looks[piece["row"] : piece["row"] + count])
        pieces.append({**piece, "rises": rises, "looks": rows, "there": there, "counts": counts})
    return pieces


def cut(piece, length, start):
    end = min(len(piece["rises"]), start + length)
    looks = np.zeros((length, LOOKS, LOOKED), np.float32)
    there = np.zeros((length, HEARD), np.float32)
    counts = np.zeros((length, HEARD), np.float32)
    waits = np.ones(length + 1, np.float32)
    looks[: end - start] = piece["looks"][start:end]
    there[: end - start] = piece["there"][start:end]
    counts[: end - start] = piece["counts"][start:end]
    waits[1 : end - start] = np.minimum(np.diff(piece["rises"][start:end]), 1)
    return looks, there, counts, waits


HZ = 440 * 2 ** ((torch.arange(LOOKED, device=DEVICE) + LOWEST_LOOK - 69) / 12.0)


def through_equipment(x):
    """Microphones and speakers take away the lowest part, and the room adds noise."""
    count = x.shape[0]

    def chance(*shape):
        return torch.rand(*shape, device=DEVICE)

    q = (HZ / (35 * 2 ** (2.2 * chance(count, 1)))) ** 2
    low = (q / torch.sqrt(1 + q * q)) ** (1 + 3.5 * chance(count, 1))
    gain = torch.where(chance(count, 1) < 0.8, low, torch.ones_like(low))
    q = (HZ / (700 * 2 ** (3 * chance(count, 1)))) ** 2
    high = (1 / torch.sqrt(1 + q * q)) ** (1 + chance(count, 1))
    gain = gain * torch.where(chance(count, 1) < 0.35, high, torch.ones_like(high))
    gain = gain * 10 ** ((12 * chance(count, 1) - 6) / 20 * torch.log2(HZ / 300))
    knots = torch.randn(count, 1, 20, device=DEVICE) * 4.5 * chance(count, 1, 1)
    gain = gain * 10 ** (F.interpolate(knots, size=LOOKED, mode="linear")[:, 0] / 20)
    x = x * gain[:, None, None, :]
    uneven = torch.randn(count, x.shape[1], LOOKS, 1, device=DEVICE) * 0.25
    uneven = uneven * chance(count, 1, 1, 1) * (chance(count, 1, 1, 1) < 0.5)
    x = x * 10 ** (uneven / 2)
    loudest = x.amax((1, 2, 3), keepdim=True) + 1e-9
    noise = loudest * 10 ** (2.4 * chance(count, 1, 1, 1) - 4.2)
    return torch.sqrt(x * x + (noise * (0.4 + chance(*x.shape))) ** 2)


class Line(nn.Module):
    def __init__(self, filters=64, hidden=48, memory=24, others=8):
        super().__init__()
        self.others = others
        self.c = nn.Conv1d(LOOKS, filters, REACH)
        self.p = nn.Linear(filters + 3, hidden)
        self.q = nn.Linear(hidden, others)
        self.g = nn.GRU(hidden + others + 2, memory, batch_first=True, bidirectional=True)
        self.o = nn.Linear(hidden + 2 * memory, 1)
        self.register_buffer("pitch", torch.arange(HEARD).float() / 24 - 1, persistent=False)

    def forward(self, x, waits):
        count, rises = x.shape[:2]
        both = count * rises
        loudest = x[:, :, 5:10].amax((2, 3))
        usual = torch.quantile(loudest, 0.8, dim=1, keepdim=True) + 1e-9
        levels = torch.log10(x / (loudest[:, :, None, None] + 1e-9) + 1e-3) / 1.5 + 1
        room = (UNDER - (LOWEST_LINE - LOWEST_LOOK), REACH)
        levels = F.pad(levels.reshape(both, LOOKS, LOOKED), room, value=-1.0)
        levels = levels[:, :, : HEARD + REACH - 1]
        heard = F.leaky_relu(self.c(levels), 0.01).transpose(1, 2)
        level = torch.log10(loudest / usual + 1e-3).reshape(-1, 1).expand(both, HEARD)
        about = torch.stack([self.pitch.expand(both, HEARD), level, level * self.pitch], -1)
        heard = F.leaky_relu(self.p(torch.cat([heard, about], -1)), 0.01)
        others = self.q(heard).amax(1, keepdim=True).expand(both, HEARD, self.others)
        near = torch.stack([waits[:, :-1], waits[:, 1:]], -1).reshape(both, 1, 2)
        near = torch.log10(near + 0.02).expand(both, HEARD, 2)
        line = torch.cat([heard, others, near], -1).reshape(count, rises, HEARD, -1)
        line = line.transpose(1, 2).reshape(count * HEARD, rises, -1)
        memory, _ = self.g(line)
        memory = memory.reshape(count, HEARD, rises, -1).transpose(1, 2).reshape(both, HEARD, -1)
        return self.o(torch.cat([heard, memory], -1))[..., 0].reshape(count, rises, HEARD)


def on_device(cuts):
    return [torch.from_numpy(np.stack(each)).to(DEVICE) for each in zip(*cuts)]


def check(net, pieces):
    """Of what there is, how much it finds, and of what it says, how much is right."""
    found = {}
    net.eval()
    with torch.no_grad():
        for piece in pieces:
            x, there, counts, waits = on_device([cut(piece, len(piece["rises"]), 0)])
            says = (net(x, waits) > 0) & (counts > 0)
            all_ = found.setdefault(piece["kind"], [0, 0, 0])
            all_[0] += float((says & (there > 0)).sum())
            all_[1] += float(there.sum())
            all_[2] += float(says.sum())
    net.train()
    return " ".join(
        f"{kind}: {100 * right / max(1, there):.1f} % found, {100 * right / max(1, said):.1f} % right"
        for kind, (right, there, said) in found.items()
    )


def train(pieces, seed, steps):
    torch.manual_seed(seed)
    dice = np.random.default_rng(seed)
    kinds = {kind: [p for p in pieces if p["kind"] == kind] for kind in SHARES}
    net = Line().to(DEVICE)
    optimizer = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=1e-3)
    rate = torch.optim.lr_scheduler.OneCycleLR(optimizer, 2.5e-3, steps, pct_start=0.1)
    for _ in range(steps):
        cuts = []
        for kind in dice.choice(list(SHARES), BATCH, p=list(SHARES.values())):
            piece = kinds[kind][dice.integers(len(kinds[kind]))]
            last = max(1, len(piece["rises"]) - RISES + 1)
            cuts.append(cut(piece, RISES, int(dice.integers(last))))
        x, there, counts, waits = on_device(cuts)
        answer = net(through_equipment(x), waits)
        wrong = F.binary_cross_entropy_with_logits(
            answer, there * 0.98 + 0.005, weight=counts, reduction="sum"
        )
        optimizer.zero_grad()
        (wrong / (there.sum() + 1)).backward()
        nn.utils.clip_grad_norm_(net.parameters(), 2.0)
        optimizer.step()
        rate.step()
    return net


def pack(values):
    """A byte for each weight, with a scale for each row."""
    rows = values.reshape(values.shape[0], -1)
    scales = [float(f"{max(1e-9, float(np.abs(row).max())) / 127:.5g}") for row in rows]
    data = np.stack([np.clip(np.round(row / s), -127, 127) for row, s in zip(rows, scales)])
    text = base64.b64encode(data.astype(np.int8).tobytes()).decode()
    return {"shape": list(values.shape), "scales": scales, "bytes": text}


pieces = load()
known = [piece for piece in pieces if not piece["isUnseen"]]
unseen = [piece for piece in pieces if piece["isUnseen"]]
models = []
for seed, steps in NETWORKS:
    net = train(known, seed, steps)
    print(f"Network {seed}, with what it never heard. {check(net, unseen)}", flush=True)
    state = net.state_dict().items()
    models.append({name: pack(value.cpu().float().numpy()) for name, value in state})
with open(OUT, "w", newline="\n") as file:
    json.dump(models, file, separators=(",", ":"))
    file.write("\n")
