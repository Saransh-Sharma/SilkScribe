#!/bin/bash
# Replays only invented Mac speech and deterministic controls. Does not use
# microphone access or download a model. Optional local ASR prints fixture text.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -f "$work"/*.wav; rmdir "$work"' EXIT
say -o "$work/speech.wav" --file-format=WAVE --data-format=LEI16@16000 \
    'Send the Silk Scribe build on Tuesday. No, the budget was not approved.'
say -o "$work/short.wav" --file-format=WAVE --data-format=LEI16@16000 'No.'
say -o "$work/paused.wav" --file-format=WAVE --data-format=LEI16@16000 \
    'The sample is due on Friday. [[slnc 600]] No. [[slnc 700]] Please wait for approval.'
say -v Samantha -o "$work/yes.wav" --file-format=WAVE --data-format=LEI16@16000 'Yes.'
say -v Daniel -o "$work/amount.wav" --file-format=WAVE --data-format=LEI16@16000 \
    'The revised total is fifty dollars. [[slnc 1200]] Do not pay it yet.'
for voice in Samantha Whisper; do
    say -v "$voice" -o "$work/$voice.wav" --file-format=WAVE --data-format=LEI16@16000 \
        'Please send the meeting notes to Robin today.'
done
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

# Low-frequency fan, slow change of level, and the same fan under speech.
rng = random.Random(1337)
with wave.open(str(Path(sys.argv[1]) / 'Samantha.wav')) as src:
    data = struct.unpack("<%dh" % src.getnframes(), src.readframes(src.getnframes()))
audio = [0] * 12800 + list(data) + [0] * 3200
x, fan = 0, []
for i in range(len(audio)):
    t = i / 16000
    x = 0.95 * x + rng.uniform(-1, 1)
    fan.append(700 * math.sin(2 * math.pi * 120 * t) + 420 * math.sin(2 * math.pi * 60 * t)
               + 85 * x + 45 * rng.uniform(-1, 1))
for name, values in (
    ("fan", fan),
    ("drift", [0.4 * x * (1 + 0.75 * math.sin(i/4120)) for i, x in enumerate(fan)]),
    ("over-fan", [y + 4 * x for x, y in zip(fan, audio)]),
):
    with wave.open(str(Path(sys.argv[1]) / (name + ".wav")), "wb") as output:
        output.setparams((1, 2, 16000, 0, "NONE", ""))
        pcm = [int(min(max(-32767, x), 32767)) for x in values]
        output.writeframes(struct.pack("<%dh" % len(pcm), *pcm))
PY
cd "$root/src-tauri"
export CMAKE_POLICY_VERSION_MINIMUM=3.5
export TAURI_CONFIG='{"bundle":{"resources":[]}}'
# Build once. Calling Cargo again per sample can rebuild the native bridges.
test_bin=$(cargo test --locked --offline --lib --no-run --message-format=json | python3 -c '
import json, sys
for line in sys.stdin:
    row = json.loads(line)
    if row.get("executable") and row["target"]["name"] == "silkscribe_app_lib":
        print(row["executable"])
')
test -x "$test_bin"
for sample in short yes speech paused amount Samantha Whisper over-fan keys noise tone fan drift; do
    echo "$sample"
    unset SILKSCRIBE_EXPECT_SILENCE
    case "$sample" in
        keys|noise|tone|fan|drift) export SILKSCRIBE_EXPECT_SILENCE=1 ;;
    esac
    SILKSCRIBE_TEST_WAV="$work/$sample.wav" "$test_bin" compare_quiet_speech --ignored --nocapture
done
