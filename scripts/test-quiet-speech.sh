#!/bin/bash
# Replays only invented Mac speech and deterministic controls. Does not use
# microphone access or download a model. Optional local ASR prints fixture text.
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -f "$work"/{speech,short,paused,keys,noise,tone}.wav; rmdir "$work"' EXIT
say -o "$work/speech.wav" --file-format=WAVE --data-format=LEI16@16000 \
    'Send the Silk Scribe build on Tuesday. No, the budget was not approved.'
say -o "$work/short.wav" --file-format=WAVE --data-format=LEI16@16000 'No.'
say -o "$work/paused.wav" --file-format=WAVE --data-format=LEI16@16000 \
    'The sample is due on Friday. [[slnc 600]] No. [[slnc 700]] Please wait for approval.'
python3 - "$work" <<'PY'
import math
from pathlib import Path
import random
import struct
import sys
import wave

rng = random.Random(815)
for name in ("noise", "tone", "keys"):
    samples = []
    for i in range(16000):
        t = i / 16000
        if name == "tone":
            value = math.sin(2 * math.pi * 220 * t) * (0.08 + 0.06 * math.sin(2 * math.pi * 4 * t))
        elif name == "noise":
            value = rng.uniform(-0.15, 0.15)
        else:
            value = rng.uniform(-1, 1) * (0.5 if i % 1920 < 64 else 0.0002)
        samples.append(int(value * 32767))
    with wave.open(str(Path(sys.argv[1]) / (name + ".wav")), "wb") as output:
        output.setparams((1, 2, 16000, 0, "NONE", ""))
        output.writeframes(struct.pack("<16000h", *samples))
PY
cd "$root/src-tauri"
export CMAKE_POLICY_VERSION_MINIMUM=3.5
export TAURI_CONFIG='{"bundle":{"resources":[]}}'
for sample in short speech paused keys noise tone; do
    echo "$sample"
    SILKSCRIBE_TEST_WAV="$work/$sample.wav" cargo test --locked --offline --lib \
        compare_quiet_speech -- --ignored --nocapture
done
