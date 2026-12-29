#!/usr/bin/env python3
"""Offline paired ten-minute synthetic meeting qualification for packaged macOS workers."""

import argparse
import hashlib
import json
import os
import platform
import re
import signal
import subprocess
import tempfile
import time
import wave
from pathlib import Path

from evaluate import sha256

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / ".build/qualification"
RATE = 16000
SLOT = 15
VOICES = ("Lekha", "Rishi")


def save(name, data, folder=OUT):
    (folder / name).write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def read(path):
    return json.loads(path.read_text())


def synthesize():
    source = Path(__file__).with_name("qualification-fixture.tsv").read_text()
    pairs = [row.split("\t") for row in source.splitlines()]
    if len(pairs) != 20 or any(len(p) != 2 for p in pairs):
        raise ValueError("Expected twenty matched bilingual and English utterances")
    turns = []
    with (
        tempfile.TemporaryDirectory(dir=OUT) as tmp,
        wave.open(str(OUT / "meeting.wav"), "wb") as meeting,
    ):
        meeting.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        for half in range(2):
            for index, pair in enumerate(pairs):
                voice = VOICES[index % 2]
                raw = Path(tmp) / f"{len(turns)}.wav"
                subprocess.run(
                    [
                        "say",
                        "-v",
                        voice,
                        "-r",
                        "145",
                        "-o",
                        str(raw),
                        "--file-format=WAVE",
                        "--data-format=LEI16@16000",
                        pair[half],
                    ],
                    check=True,
                )
                with wave.open(str(raw), "rb") as f:
                    seconds = f.getnframes() / f.getframerate()
                if not 5 <= seconds <= 26:
                    raise ValueError(f"Check voice {voice}, duration {seconds:.2f} s")

                # Match the speaking time of each pair. Keep synthesis silent,
                # trim outer quiet, then use pitch-preserving time adjustment.
                def convert(filters, raw=raw):
                    return subprocess.check_output(
                        [
                            "ffmpeg",
                            "-nostdin",
                            "-loglevel",
                            "error",
                            "-i",
                            str(raw),
                            "-af",
                            filters,
                            "-ar",
                            str(RATE),
                            "-ac",
                            "1",
                            "-f",
                            "s16le",
                            "-",
                        ]
                    )

                trim = "silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.05"
                clean = trim + ",areverse," + trim + ",areverse"
                speed = len(convert(clean)) / (2 * RATE * 13.6)
                pcm = convert(f"{clean},atempo={max(0.65, speed):.6f}")
                length = len(pcm) // 2
                if not 6 * RATE <= length <= 14.7 * RATE:
                    raise ValueError(f"Invalid speaking duration in turn {index}: {length / RATE}")
                lead = (SLOT * RATE - length) // 2
                start = len(turns) * SLOT + lead / RATE
                meeting.writeframes(
                    bytes(lead * 2) + pcm + bytes((SLOT * RATE - lead - length) * 2)
                )
                turns.append(
                    {
                        "start": start,
                        "end": start + length / RATE,
                        "speaker": voice,
                        "text": pair[half],
                        "english": pair[1],
                        "part": ("mixed", "english")[half],
                    }
                )
                print("Synthetic turn", len(turns), voice, round(length / RATE, 2), flush=True)
    save("reference.json", turns)


def clips_for(turns):
    """Mirror workspace/hinglish.rs::plan using the shared 15 s Flex limit."""
    changes = []
    for turn in turns:
        start, end, who = turn["start"], turn["end"], turn["speaker"]
        if not (0 <= start < end <= 600.02 and who):
            raise ValueError("Invalid diarization interval")
        if start < 600:
            # Match Rust's positive .round(), including half-sample ties.
            first = int(start * RATE + 0.5)
            last = int(min(end, 600) * RATE + 0.5)
            if last > first:
                changes.extend([(first, 1, who), (last, -1, who)])
    active, clips, cursor = {}, [], 0
    for at, change, who in sorted(changes):
        while active and cursor < at:
            end = min(cursor + SLOT * RATE, at)
            clips.append(
                {
                    "start": cursor / RATE,
                    "end": end / RATE,
                    "speaker": next(iter(active)) if len(active) == 1 else "",
                }
            )
            cursor = end
        cursor = at
        active[who] = active.get(who, 0) + change
        if not active[who]:
            del active[who]
    if not clips:
        raise ValueError("No speech detected")
    return clips


def check_pack(name, download=False):
    pack = next(p for p in read(ROOT / "src-tauri/resources/local-models.json") if p["id"] == name)
    root = OUT / "models" / name
    for artifact in pack["artifacts"]:
        target = root / artifact["path"]
        if not target.resolve().is_relative_to(root.resolve()):
            raise ValueError("Unsafe pack path")

        def verified(path, artifact=artifact):
            return (
                path.is_file()
                and path.stat().st_size == artifact["bytes"]
                and sha256(path) == artifact["sha256"]
            )

        if verified(target):
            continue
        if not download:
            raise ValueError(f"Missing or unverified pack artifact: {target}")
        target.parent.mkdir(parents=True, exist_ok=True)
        url = artifact["url"]
        if (
            not url.startswith("https://huggingface.co/")
            or f"/resolve/{pack['revision']}/" not in url
        ):
            raise ValueError("Expected pinned Hugging Face URL")
        temp = target.with_suffix(target.suffix + ".part")
        if temp.is_symlink():
            raise ValueError("Unsafe temporary download path")
        if temp.exists() and temp.stat().st_size >= artifact["bytes"]:
            temp.unlink()
        subprocess.run(
            [
                "curl",
                "--proto",
                "=https",
                "--retry",
                "3",
                "--max-time",
                "1500",
                "-fsSL",
                "--continue-at",
                "-",
                "-o",
                str(temp),
                url,
            ],
            check=True,
        )
        if not verified(temp):
            temp.unlink(missing_ok=True)
            raise ValueError(f"Bad download: {temp}")
        temp.replace(target)
    if download:
        (root / "installed.json").write_text(json.dumps(pack))
    if read(root / "installed.json") != pack:
        raise ValueError(f"Review model manifest for {name}")
    return pack["revision"]


def memory():
    """System measurements include all apps. Per-process peaks come from Darwin time -l."""
    vm = subprocess.check_output(["vm_stat"], text=True)
    page = int(re.search(r"page size of (\d+)", vm).group(1))
    counters = {k: int(n) * page for k, n in re.findall(r"^([^:\n]+):\s+(\d+)\.", vm, re.MULTILINE)}
    return {
        "free_bytes": counters["Pages free"],
        "inactive_bytes": counters["Pages inactive"],
        "wired_bytes": counters["Pages wired down"],
        "pressure": int(
            subprocess.check_output(["sysctl", "-n", "kern.memorystatus_vm_pressure_level"])
        ),
    }


def measured(stage, cmd, request, folder):
    # Run just one packaged worker at a time. No Python model imports in the harness.
    profile = "(version 1)(allow default)(deny network*)"
    args = ["/usr/bin/time", "-l", "/usr/bin/sandbox-exec", "-p", profile, str(cmd)]
    with (
        (folder / f"{stage}.stderr").open("w") as log,
        (folder / f"{stage}.stdout").open("w") as raw,
    ):
        before = memory()
        if before["pressure"] >= 4:
            raise RuntimeError("Critical memory pressure. Wait and use --resume.")
        print("Starting", stage, before, flush=True)
        started = time.monotonic()
        samples = []
        env = dict(
            os.environ, HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1"
        )
        env.pop("SILKSCRIBE_KEEP_WARM", None)
        with subprocess.Popen(
            args,
            stdin=subprocess.PIPE,
            stdout=raw,
            stderr=log,
            env=env,
            text=True,
            start_new_session=True,
        ) as proc:
            try:
                proc.stdin.write(json.dumps(request) + "\n")
                proc.stdin.close()
                while proc.poll() is None:
                    try:
                        proc.wait(timeout=3)
                    except subprocess.TimeoutExpired:
                        samples.append(memory())
                        if samples[-1]["pressure"] >= 4 or time.monotonic() - started > 3600:
                            raise RuntimeError("Critical pressure or timeout. Retry with --resume.")
            except BaseException:
                if proc.poll() is None:
                    os.killpg(proc.pid, signal.SIGKILL)
                raise
        elapsed = time.monotonic() - started
    stderr = (folder / f"{stage}.stderr").read_text(errors="replace")
    time_fields = {
        k: int(v)
        for v, k in re.findall(r"(\d+)\s+(maximum resident set size|peak memory footprint)", stderr)
    }
    time.sleep(1)
    metrics = {
        "elapsed_seconds": round(elapsed, 3),
        "peak_rss_bytes": time_fields.get("maximum resident set size"),
        "peak_footprint_bytes": time_fields.get("peak memory footprint"),
        "before": before,
        "during": samples,
        "after": memory(),
        "exit_code": proc.returncode,
    }
    save(stage + ".metrics.json", metrics, folder)
    print(stage, metrics["elapsed_seconds"], "s, peak RSS", metrics["peak_rss_bytes"], flush=True)
    if proc.returncode:
        raise RuntimeError(f"{stage} failed, inspect {stage}.stdout and {stage}.stderr")
    response = read(folder / f"{stage}.stdout")
    if response.get("protocol") != 1 or "result" not in response:
        raise ValueError(response.get("error", f"Invalid worker response: {stage}"))
    return response


PACKS = {
    "nemotron": ("nemotron-3", "MeetingCore"),
    "flex": ("indic-flex", "MeetingCore"),
    "maya": ("maya", "hinglish-worker"),
    "trelis": ("trelis", "hinglish-worker"),
    "translate": ("indic-mt", "translation-worker"),
    "notes": ("qwen3.5-2b", "notes-worker"),
}


STAGES = ("nemotron", "flex", "flex-mt", "recap", "maya", "maya-mt", "trelis", "trelis-mt")


def select_turns(items, diagnostic):
    # A short budget-negation probe, from two matching slots per language.
    if not diagnostic:
        return items
    return [
        item for item in items if int((item["start"] + item["end"]) / (2 * SLOT)) % 20 in (6, 18)
    ]


def run_all(resume, diagnostic):
    folder = OUT / "diagnostic" if diagnostic else OUT
    folder.mkdir(parents=True, exist_ok=True)

    # A stopped or failed attempt must not leave a previous success marker.
    save("errors.json", {"run": "incomplete"}, folder)
    (folder / "report.json").unlink(missing_ok=True)
    runtime = ROOT / "src-tauri/resources/local-runtime"
    audio = OUT / "meeting.wav"
    with wave.open(str(audio)) as wav:
        if (wav.getnframes(), wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (
            600 * RATE,
            RATE,
            1,
            2,
        ):
            raise ValueError("Expected exactly 10 minutes of 16 kHz mono PCM16")
    identity = {
        "audio": sha256(audio),
        "reference": sha256(OUT / "reference.json"),
        "os": platform.mac_ver()[0],
        "cpu": subprocess.check_output(
            ["sysctl", "-n", "machdep.cpu.brand_string"], text=True
        ).strip(),
        "ram_bytes": int(subprocess.check_output(["sysctl", "-n", "hw.memsize"])),
    }
    revisions = {}
    binaries = {}

    def stage(label, task, **data):
        model, binary = PACKS[task]
        command = runtime / binary / binary
        if model not in revisions:
            print("Verifying", model, flush=True)
            revisions[model] = check_pack(model)
        if binary not in binaries:
            subprocess.run(["codesign", "--verify", "--strict", str(command)], check=True)
            manifest = command.parent / "runtime-manifest.json"
            binaries[binary] = {
                "sha256": sha256(command),
                "manifest": sha256(manifest) if manifest.exists() else None,
            }
        request = dict(protocol=1, task=task, model_path=str(OUT / "models" / model), **data)
        fingerprint = hashlib.sha256(
            json.dumps(
                [request, identity, revisions[model], binaries[binary]], sort_keys=True
            ).encode()
        ).hexdigest()
        save(
            "provenance.json",
            {"identity": identity, "revisions": revisions, "binaries": binaries},
            folder,
        )
        output = folder / f"{label}.json"
        if resume and output.is_file() and (folder / f"{label}.metrics.json").is_file():
            cached = read(output)
            if cached.get("fingerprint") == fingerprint:
                return cached["response"]["result"]
        output.unlink(missing_ok=True)
        response = measured(label, command, request, folder)
        save(output.name, {"fingerprint": fingerprint, "response": response}, folder)
        return response["result"]

    turns = stage("nemotron", "nemotron", audio_path=str(audio))["turns"]
    clips = select_turns(clips_for(turns), diagnostic)
    save("clips.json", clips, folder)
    print(len(turns), "diarization turns,", len(clips), "shared clips", flush=True)
    errors = {}
    for model in ("flex", "maya", "trelis"):
        try:
            lines = stage(model, model, audio_path=str(audio), clips=clips)["lines"]
            if len(lines) != len(clips):
                raise ValueError("Incomplete transcription")
            texts = stage(model + "-mt", "translate", lines=lines)["lines"]
            if len(texts) != len(lines):
                raise ValueError("Incomplete translation")
            if model == "flex":
                segments = [
                    {"id": f"turn-{i}", "text": text, "speaker": clips[i]["speaker"]}
                    for i, text in enumerate(texts)
                    if text.strip()
                ]
                stage("recap", "notes", segments=segments, section="summary")
        except (ValueError, RuntimeError) as exc:
            if "pressure" in str(exc).lower():
                raise
            errors[model] = str(exc)
            print("Stage error", model, exc, flush=True)
    if not errors:
        save(
            "completed.json", {label: sha256(folder / f"{label}.json") for label in STAGES}, folder
        )
    save("errors.json", errors, folder)
    if errors:
        raise RuntimeError("Some stages failed. Check errors.json.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--download",
        action="store_true",
        help="Download and verify model files before offline inference",
    )
    parser.add_argument(
        "--resume", action="store_true", help="Reuse matching verified stage outputs"
    )
    parser.add_argument(
        "--synthesize", action="store_true", help="Create the synthetic recording before inference"
    )
    parser.add_argument(
        "--diagnostic",
        action="store_true",
        help="Transcribe only the four budget turns after full diarization",
    )
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    if args.download:
        for name, _ in PACKS.values():
            check_pack(name, download=True)
    if args.synthesize:
        synthesize()
    run_all(args.resume, args.diagnostic)
