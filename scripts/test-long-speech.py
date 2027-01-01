#!/usr/bin/env python3
"""Local Mac replays. No microphone, uploads, real notes or network requests.

Use a Python environment with numpy, scipy and soundfile. Optionally supply
a directory of mono 16 kHz room recordings with --rooms. Only aggregate
scores leave the temporary directory. See docs/product/transcription-quality.md.
"""

import argparse
import csv
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, fftconvolve, lfilter, sosfilt

RATE = 16_000
PROJECT = Path(__file__).resolve().parent.parent
LINES = [
    "Here are the meeting notes for the garden project. The north gate will open on Friday morning.",
    "Robin has the keys to the blue shed. There are extra gloves beside the kitchen door.",
    "Please check the water tanks after lunch. Do not move the yellow ladder until the floor is dry.",
    "We still need cushions for the wooden benches. The small ones are under the table in the office.",
    "The delivery is now scheduled for Monday afternoon. A driver will call before leaving the warehouse.",
    "Put the empty boxes by the green fence. The paper labels can go in the recycling bin.",
    "The budget is still under review. Do not pay the invoice before the final inspection.",
    "On Tuesday the students will plant tomatoes near the wall. We should bring fresh soil and clean tools.",
    "Could you ask Maya to make a map of the garden and mark the path to the fountain?",
    "After the last visitor leaves, turn off the lights and close the windows. Remember to lock the side door.",
    "Please send the final report to Robin on Wednesday. Include a short paragraph about the new trees.",
    "That is the end of the update. I will see everyone at the station next week.",
]

BULLETIN = (
    "This is the evening bulletin for the coastal region. Cloudy skies will "
    "continue across the valley with light rain over the hills. The ferry "
    "service will operate all weekend. Our next guest will discuss the summer "
    "festival in the city center. Stay with us for more on the local elections "
    "and a look at the football scores."
)


def scale(x, db):
    return x * 10 ** (db / 20) / max(np.sqrt(np.mean(x * x)), 1e-10)


def speech(path, text, voice):
    subprocess.run(
        [
            "say",
            "-v",
            voice,
            "-r",
            "162",
            "--file-format=WAVE",
            "--data-format=LEI16@16000",
            "-o",
            str(path),
            text,
        ],
        check=True,
    )
    return sf.read(path)[0]


def fan(count):
    rng = np.random.default_rng(773)
    t = np.arange(count) / RATE
    air = lfilter([0.15], [1, -0.85], rng.normal(size=count))
    tone = np.sin(t * 2 * np.pi * 117) + 0.4 * np.sin(t * 2 * np.pi * 234)
    return (1 + 0.24 * np.sin(2 * np.pi * 0.15 * t)) * (
        tone + 2 * air + 0.13 * rng.normal(size=count)
    )


def tv(x, room):
    rng = np.random.default_rng(71)
    ir = rng.standard_normal(6500) * np.exp(-np.arange(6500) / 900) * 0.027
    ir[0] = 1
    ir[138] += 0.46
    ir[313] -= 0.27
    band = butter(2, [155, 5350], fs=RATE, btype="bandpass", output="sos")
    sound = fftconvolve(sosfilt(band, x), ir)[: len(x)]
    return scale(sound, 0) + scale(room[: len(x)], -12)


def endurance(folder, rooms, corpus):
    """One uninterrupted changing-room take and four long negative controls."""

    def read(path):
        samples, rate = sf.read(path)
        if rate != RATE or samples.ndim != 1 or not np.isfinite(samples).all():
            raise ValueError(f"Expected finite 16 kHz mono samples in {path.name}")
        return samples

    def save(name, samples):
        sf.write(folder / (name + ".wav"), samples, RATE, subtype="FLOAT")

    room = read(rooms / "DLIVING.wav")
    program = read(rooms / "broadcast.wav")[: 290 * RATE]
    if min(len(room), len(program)) < 290 * RATE:
        raise ValueError("Provide 290 seconds of room and speech-only broadcast")
    backgrounds = {
        "office": read(rooms / "OOFFICE.wav"),
        "cafe": read(rooms / "PCAFETER.wav"),
        "lunch": read(rooms / "PRESTO.wav"),
        "tv": tv(program, room),
    }
    for name, audio in backgrounds.items():
        if name != "tv" and len(audio) < 300 * RATE:
            raise ValueError(f"Provide the full five minutes for {name}")
        save("only_" + name, scale(audio, -56))

    with (corpus / "metadata.csv").open(encoding="utf-8-sig") as source:
        rows = {Path(row["file_name"]).stem[:3]: row for row in csv.DictReader(source)}
    # Location, human clip, foreground dBFS, foreground advantage, room offset.
    route = [
        ("office", "040", -68, 6, 27),
        ("cafe", "031", -59, 10, 71),
        ("lunch", "042", -61, 6, 214),
        ("tv", "051", -55, 9, 153),
        ("office", "070", -71, 4, 250),
        ("lunch", "022", -63, 9, 53),
        ("cafe", "073", -69, 7, 183),
        ("tv", "119", -58, 10, 64),
    ]
    parts, scripts = [], []
    for name, clip, level, snr, offset in route:
        row = rows[clip]
        path = (corpus / row["file_name"]).resolve()
        if not path.is_relative_to(corpus.resolve()) or path.suffix != ".wav":
            raise ValueError("Expected a WAV inside the speech corpus")
        voice = np.pad(read(path), (2 * RATE, 3 * RATE))
        start = offset * RATE
        bed = backgrounds[name][start : start + len(voice)]
        if len(bed) != len(voice) or not row["script"].strip():
            raise ValueError(f"Missing room audio or reference for {clip}")
        mixed = scale(voice, level) + scale(bed, level - snr)
        ramp = np.linspace(0, 1, RATE // 10)
        mixed[: len(ramp)] *= ramp
        mixed[-len(ramp) :] *= ramp[::-1]
        parts.append(mixed)
        scripts.append(row["script"])
    save("route", np.concatenate(parts))
    return " ".join(scripts)


def generate(folder, rooms):
    utterance = folder.parent / "line.wav"
    voice = [
        [speech(utterance, text, v) for text in LINES] for v in ("Samantha", "Whisper")
    ]

    def save(name, samples):
        sf.write(folder / (name + ".wav"), samples, RATE, subtype="FLOAT")

    tracks = {}
    for mode, level, noise in [
        ("voice", -54, -55),
        ("whisper", -44, -50),
        ("mixed", None, -54),
    ]:
        parts = [np.zeros(RATE)]
        for i in range(len(LINES)):
            whispered = mode == "whisper" or (mode == "mixed" and i in (2, 3, 7, 8))
            db = (
                level or [-41, -50, -44, -47, -54, -56, -39, -42, -48, -53, -49, -41][i]
            )
            parts += [
                scale(voice[int(whispered)][i], db),
                np.zeros(int((2.4 if i in (2, 6, 9) else 0.64) * RATE)),
            ]
        x = tracks[mode] = np.concatenate(parts)
        save(mode, x + scale(fan(len(x)), noise))
    z = scale(fan(72 * RATE), -48)
    rng = np.random.default_rng(66)
    for i in range(22 * RATE, 48 * RATE, 2913):
        z[i : i + 320] += (
            rng.standard_normal(320) * 0.016 * np.exp(-np.arange(320) / 84.0)
        )
    save("only_fan_keys", z)

    if rooms:

        def read(name):
            audio, rate = sf.read(rooms / (name + ".wav"))
            if rate != RATE or audio.ndim != 1 or len(audio) < 120 * RATE:
                raise ValueError(
                    f"Expected two minutes of mono 16 kHz audio for {name}"
                )
            return audio

        bulletin = speech(utterance, BULLETIN, "Daniel")
        for name, bg in [
            ("cafe", read("PCAFETER")),
            ("office", read("OOFFICE")),
            ("crowd", read("PRESTO")),
            ("tv", tv(np.resize(bulletin, 120 * RATE), read("DLIVING"))),
        ]:
            save("only_" + name, scale(bg[: 75 * RATE], -46))
            for kind in ("voice", "whisper"):
                x = tracks[kind]
                segment = bg[10 * RATE : 10 * RATE + len(x)]
                if len(segment) != len(x):
                    raise ValueError("Room audio too short for this voice")
                save(name + "_" + kind, scale(x, -70) + scale(segment, -78))


def tokens(text):
    return re.findall("[a-z0-9]+", text.lower().replace("’", "").replace("'", ""))


def errors(a, b):
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        new = [i]
        for j, y in enumerate(b):
            new.append(min(row[j] + (x != y), new[-1] + 1, row[j + 1] + 1))
        row = new
    return row[-1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rooms", type=Path)
    parser.add_argument(
        "--endurance",
        type=Path,
        help="Run the extended suite with a local Hey Lemon data directory and --rooms",
    )
    parser.add_argument(
        "--model", type=Path, help="Local English Parakeet v3 INT8 directory"
    )
    args = parser.parse_args()
    if args.endurance and not args.rooms:
        parser.error("--endurance requires --rooms")
    with tempfile.TemporaryDirectory() as temp:
        folder = Path(temp) / "audio"
        folder.mkdir()
        output = folder.parent / "results.jsonl"
        if args.endurance:
            reference = endurance(folder, args.rooms, args.endurance)
        else:
            generate(folder, args.rooms)
            reference = " ".join(LINES)
        env = dict(
            os.environ,
            SILKSCRIBE_REPLAY_DIR=str(folder),
            SILKSCRIBE_REPLAY_OUTPUT=str(output),
            CMAKE_POLICY_VERSION_MINIMUM="3.5",
            TAURI_CONFIG='{"bundle":{"resources":[]}}',
        )
        if args.model:
            env["SILKSCRIBE_TEST_PARAKEET"] = str(args.model.resolve())
        subprocess.run(
            [
                "cargo",
                "test",
                "--offline",
                "--locked",
                "--lib",
                "replay_long_recordings",
                "--",
                "--ignored",
            ],
            check=True,
            cwd=PROJECT / "src-tauri",
            env=env,
        )
        decoding = bool(env.get("SILKSCRIBE_TEST_PARAKEET"))
        target = tokens(reference)
        failures = []
        rows = [json.loads(line) for line in output.read_text().splitlines()]
        if len(rows) != len(list(folder.glob("*.wav"))):
            raise SystemExit("Incomplete replay")
        for row in rows:
            name, kept, total = row["name"], row["kept"], row["samples"]
            scores = f"{name} {total / RATE:.1f}s retained {kept / total:.1%}"
            noise = name.startswith("only_")
            if decoding:
                words = tokens(row["text"])
                scores += (
                    f" words {len(words)} review {row['review']} retry {row['retry']}"
                )
                if not noise:
                    scores += f" script error {errors(target, words) / len(target):.1%}"
                held = row["review"] or row["retry"]
                if (noise and row["text"].strip() and not held) or (
                    not noise and (not words or held)
                ):
                    failures.append(name)
            if not noise and not kept:
                failures.append(name)
            print(scores)
        if failures:
            raise SystemExit(
                "Unexpected speech decision in " + ", ".join(sorted(set(failures)))
            )


if __name__ == "__main__":
    main()
