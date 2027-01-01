#!/usr/bin/env python3
"""Pair real whispers with identical background-only controls. No microphone or network.

Use the unpacked public corpus from SilkScribe's 1.5.10 paired noise study.
The source directory contains corpus/{transcripts.tsv,*.wav} and news.wav.
Hey Lemon streaming-dictation-asr, English whispers (CC BY 4.0), one speaker.
DEMAND 16 kHz PCAFETER, PRESTO and OOFFICE ch08, DLIVING ch03 (CC BY-SA 3.0).
The television proxy adds the study's fictional spoken bulletin to DLIVING.

    # Prepare once with NumPy. Use absolute paths and a fresh output directory.
    python3 scripts/test-cafe-whispers.py prepare SOURCE NEW_DIR
    # Run on each revision. Use the same Parakeet v3 INT8 model and fixtures.
    export SILKSCRIBE_TEST_PARAKEET=MODEL_DIR SILKSCRIBE_REPLAY_DIR=NEW_DIR
    export SILKSCRIBE_REPLAY_OUTPUT=baseline.jsonl  # then candidate.jsonl
    cargo test --manifest-path src-tauri/Cargo.toml --offline --locked --lib \
        replay_long_recordings -- --ignored
    python3 scripts/test-cafe-whispers.py compare NEW_DIR baseline.jsonl candidate.jsonl

Eligible means the file replay did not flag review or retry. This measures the
audio and recognition decision only. It cannot verify a paste or microphone.
"""

import argparse
import csv
import json
import struct
import wave
from dataclasses import dataclass
from pathlib import Path

from replay_score import errors, tokens

RATE = 16000
GROUPS = [[40, 41, 43], [42, 46, 55, 58, 63], [71, 70, 73], [72], [75, 108, 115, 118]]
ROOMS = {"cafe": "PCAFETER", "restaurant": "PRESTO", "office": "OOFFICE", "tv": "DLIVING"}


def prepare(args):
    import numpy as np

    def read(path):
        with wave.open(str(path)) as wav:
            if wav.getparams()[:3] != (1, 2, RATE):
                raise ValueError(f"Expected mono 16 kHz PCM16 in {path}")
            return np.frombuffer(wav.readframes(wav.getnframes()), "<i2").astype("f") / 32768.0

    def normalize(audio, db):
        return audio * (10 ** (db / 20) / np.sqrt(np.mean(audio * audio)))

    def emit(name, audio, reference):
        # Both the replay and the standalone Whisper worker need the original
        # float precision. Apply the identical optional gain to each control.
        if args.worker_gain_db is not None:
            audio = audio * (10 ** (args.worker_gain_db / 20))
        if not np.max(np.abs(audio)) < 1:
            raise ValueError(f"Clipping or invalid sample in {name}")
        data = audio.astype("<f4", copy=False).tobytes()
        if args.worker_gain_db is None:
            header = struct.pack("<4sI8sIHHIIHH4sI", b"RIFF", 36 + len(data), b"WAVEfmt ",
                                 16, 3, 1, RATE, RATE * 4, 4, 32, b"data", len(data))
            (args.out / f"{name}.wav").write_bytes(header + data)
        else:
            (args.out / f"{name}.raw").write_bytes(data)
            (args.out / f"{name}.txt").write_text(reference)
        manifest[name] = {"samples": len(audio), "reference": reference}

    src = args.source / "corpus"
    with (src / "transcripts.tsv").open() as f:
        rows = {int(row["file"][:3]): row for row in csv.DictReader(f, delimiter="\t")}
    args.out.mkdir()
    manifest = {}
    tracks = {}
    for room in args.rooms:
        if room == "clean":
            continue
        bed = read(src / (ROOMS[room] + ".wav"))
        if room == "tv":
            news = read(args.source / "news.wav")
            bed = normalize(bed[:len(news)], -36) + normalize(news, -30)
        tracks[room] = bed
    for group in args.groups:
        entries = [rows[i] for i in GROUPS[group]]
        voice = np.concatenate([read(src / row["file"]) for row in entries])
        reference = " ".join(row["reference"] for row in entries)
        for room in args.rooms:
            for db in args.levels:
                speech = normalize(voice, db)
                name = f"{group}_{room}_{db}"
                if room == "clean":
                    emit(name, speech, reference)
                    continue
                # Non-overlapping room segments for development and validation.
                start = (0 if group < 2 else 145) * RATE
                track = tracks[room][start:start + len(voice)]
                if len(track) != len(voice):
                    raise ValueError(f"Insufficient {room} audio for {group}")
                for snr in args.snr:
                    noise = normalize(track, db - snr)
                    emit(f"{name}_{snr}_mix", speech + noise, reference)
                    emit(f"{name}_{snr}_control", noise, "")
    (args.out / "manifest.json").write_text(json.dumps(manifest, indent=2))


@dataclass
class Score:
    edits: int = 0
    effective_edits: int = 0
    words: int = 0
    eligible: int = 0
    takes: int = 0
    noise_words: int = 0
    leaks: int = 0
    retained: int = 0
    samples: int = 0


def compare(args):
    manifest = json.loads((args.out / "manifest.json").read_text())

    def load(path):
        rows = [json.loads(line) for line in path.read_text().splitlines()]
        by_name = {row["name"]: row for row in rows}
        if len(rows) != len(manifest) or by_name.keys() != manifest.keys():
            raise ValueError(f"Incomplete, duplicate or unmatched takes in {path}")
        if not any(row["text"].strip() for row in rows):
            raise ValueError(f"No model output in {path}. Check SILKSCRIBE_TEST_PARAKEET.")
        return by_name

    results = [load(args.baseline), load(args.candidate)]
    failures = []
    labels = ("baseline", "candidate")
    totals = [Score() for _ in results]
    for name, fixture in sorted(manifest.items()):
        reference = tokens(fixture["reference"])
        scores = []
        for label, run, total in zip(labels, results, totals):
            row = run[name]
            if row["samples"] != fixture["samples"]:
                raise ValueError(f"Length mismatch for {name}")
            words = tokens(row["text"])
            eligible = bool(row["text"].strip()) and not (row["review"] or row["retry"])
            edits = errors(reference, words)
            if reference:
                total.edits += edits
                total.words += len(reference)
                total.eligible += int(eligible)
                total.takes += 1
                total.effective_edits += edits if eligible else len(reference)
                total.retained += row["kept"]
                total.samples += row["samples"]
                metric = f"{edits}/{len(reference)} edits"
            else:
                total.noise_words += len(words)
                total.leaks += int(eligible)
                metric = f"{len(words)} words"
            scores.append((eligible, len(words)))
            print(f"{name:31} {label:9} {metric:15} kept {row['kept']/row['samples']:6.1%} "
                  f"eligible {int(eligible)} detector {row['detector_ms']} ms "
                  f"decode {row['decode_ms']} ms")
        (was, before), (now, after) = scores
        if (reference and was and not now) or (not reference and (now or after > before)):
            failures.append(name)
    for label, s in zip(labels, totals):
        print(f"{label} WER {s.edits / s.words:.2%} ({s.edits}/{s.words}), "
              f"WER counting held takes as omitted {s.effective_edits / s.words:.2%}, "
              f"retained {s.retained / s.samples:.2%}, eligible {s.eligible}/{s.takes}, "
              f"background {s.noise_words} raw words, {s.leaks}/{len(manifest) - s.takes} eligible")
    if totals[1].edits > totals[0].edits:
        failures.append("aggregate word error")
    if totals[1].effective_edits > totals[0].effective_edits:
        failures.append("word error counting held takes as omitted")
    if failures:
        raise SystemExit("Review failed checks for " + ", ".join(failures))


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    modes = cli.add_subparsers(required=True)
    create = modes.add_parser("prepare")
    create.add_argument("source", type=Path)
    create.add_argument("out", type=Path)
    create.add_argument("--rooms", choices=[*ROOMS, "clean"], nargs="+", default=[*ROOMS, "clean"])
    create.add_argument("--groups", type=int, choices=range(len(GROUPS)), nargs="+", default=[0, 3])
    create.add_argument("--levels", type=int, nargs="+", default=[-60, -76])
    create.add_argument("--snr", type=int, nargs="+", default=[6])
    create.add_argument(
        "--worker-gain-db", type=float,
        help="Export Whisper float32le and references instead of WAV. Use 0 for raw input.",
    )
    create.set_defaults(run=prepare)
    check = modes.add_parser("compare")
    check.add_argument("out", type=Path)
    check.add_argument("baseline", type=Path)
    check.add_argument("candidate", type=Path)
    check.set_defaults(run=compare)
    args = cli.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
