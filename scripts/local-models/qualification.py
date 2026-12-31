#!/usr/bin/env python3
"""Offline paired ten-minute synthetic meeting qualification for packaged macOS workers."""

import argparse
import json
import os
import platform
import re
import shutil
import signal
import subprocess
import tempfile
import time
import uuid
import wave
from pathlib import Path

from evaluate import finite, sha256
from note_review import digest
from qualification_plan import RATE, SLOT, clips_for, select_turns, validate_export

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / ".build/qualification"
VOICES = ("Lekha", "Rishi")


def save(name, data, folder=OUT):
    temporary = folder / ("." + name + "." + uuid.uuid4().hex)
    try:
        temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n")
        temporary.replace(folder / name)
    finally:
        temporary.unlink(missing_ok=True)


def read(path):
    return json.loads(path.read_text())


def synthesize(folder, swap_voices=False):
    source = Path(__file__).with_name("qualification-fixture.tsv").read_text()
    pairs = [row.split("\t") for row in source.splitlines()]
    if len(pairs) != 20 or any(len(p) != 2 for p in pairs):
        raise ValueError("Expected twenty matched bilingual and English utterances")
    turns = []
    with (
        tempfile.TemporaryDirectory(dir=folder) as tmp,
        wave.open(str(folder / "meeting.wav"), "wb") as meeting,
    ):
        meeting.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        for half in range(2):
            for index, pair in enumerate(pairs):
                voice = VOICES[(index + int(swap_voices)) % 2]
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
                start = (len(turns) * SLOT * RATE + lead) / RATE
                meeting.writeframes(bytes(lead * 2) + pcm + bytes((SLOT * RATE - lead - length) * 2))
                turns.append(
                    {
                        "start": start,
                        "end": (len(turns) * SLOT * RATE + lead + length) / RATE,
                        "speaker": voice,
                        "text": pair[half],
                        "english": pair[1],
                        "part": ("mixed", "english")[half],
                    }
                )
                print("Synthetic turn", len(turns), voice, round(length / RATE, 2), flush=True)
    save("reference.json", turns, folder)


def check_pack(name, download=False):
    packs = read(ROOT / "src-tauri/resources/local-models.json")
    pack = next((p for p in packs if p["id"] == name), None)
    if pack is None:
        raise ValueError(f"No pinned model manifest for {name}")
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
        if not url.startswith("https://huggingface.co/") or f"/resolve/{pack['revision']}/" not in url:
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


MODELS = ("flex", "maya", "trelis")


def stages(models):
    if not models or len(models) != len(set(models)) or set(models) - set(MODELS):
        raise ValueError("Choose each target engine once")
    return ["nemotron", *[m + suffix for m in models for suffix in ("", "-mt", "-notes")]]


STAGES = tuple(stages(MODELS))


def run_folder(root, diagnostic, run_id):
    if run_id:
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", run_id):
            raise ValueError("Invalid run id")
        root = root / "runs" / run_id
    return root / "diagnostic" if diagnostic else root


def validate_measurements(runtime):
    if runtime["exit_code"] != 0 or finite(runtime["elapsed_seconds"]) <= 0:
        raise ValueError("Invalid stage timing")
    for key in ("peak_rss_bytes", "peak_footprint_bytes"):
        if runtime.get(key) is not None and finite(runtime[key]) <= 0:
            raise ValueError("Invalid memory metric")
    levels = [sample["pressure"] for sample in [runtime["before"], *runtime["during"], runtime["after"]]]
    if any(type(level) is not int or level not in (1, 2, 4) for level in levels):
        raise ValueError("Unknown memory pressure")
    return max(levels)


def verified_stage(folder, label, fingerprint=None):
    record = read(folder / f"{label}.stage.json")
    if (
        record["label"] != label
        or not record["run"]
        or (fingerprint and record["fingerprint"] != fingerprint)
    ):
        raise ValueError("Stale stage")
    for suffix, key in [(".json", "output"), (".metrics.json", "metrics")]:
        if sha256(folder / (label + suffix)) != record[key]:
            raise ValueError("Stage artifact changed")
    cached = read(folder / f"{label}.json")
    response = cached["response"]
    if (
        cached["fingerprint"] != record["fingerprint"]
        or response.get("protocol") != 1
        or "error" in response
        or response["result"].get("fallback", False) is not False
    ):
        raise ValueError("Invalid stage response")
    validate_measurements(read(folder / f"{label}.metrics.json"))
    return response["result"]


def execute_stage(folder, label, command, request, identity, parent, run, resume):
    fingerprint = digest([label, request, identity, parent])
    marker = folder / f"{label}.stage.json"
    if resume:
        try:
            return verified_stage(folder, label, fingerprint)
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            pass
    marker.unlink(missing_ok=True)
    response = measured(label, command, request, folder)
    result = response["result"]
    if result.get("fallback", False) is not False or "error" in response:
        raise ValueError("Worker failed or fell back")
    if request["task"] == "flex":
        expected = "cached" if request.get("require_cached") else "legacy"
        if result.get("decoder", "legacy") != expected:
            raise ValueError("Unexpected Flex decoder")
    if request["task"] == "nemotron" and (
        result.get("preset", "fast128") != request["preset"]
        or result.get("compute_units", "all") != request["compute_units"]
    ):
        raise ValueError("Unexpected Nemotron configuration")
    if request["task"] in (*MODELS, "translate"):
        lines = result["lines"]
        if (
            not isinstance(lines, list)
            or len(lines) != len(request.get("clips", request.get("lines", [])))
            or not all(isinstance(line, str) for line in lines)
        ):
            raise ValueError("Incomplete transcript")
        for field in ("unclear_indices", "truncated_indices"):
            indices = result.get(field, [])
            if (
                not isinstance(indices, list)
                or any(type(i) is not int or not 0 <= i < len(lines) for i in indices)
                or len(set(indices)) != len(indices)
            ):
                raise ValueError("Invalid worker review flags")
    elif request["task"] == "notes":
        if not all(isinstance(result.get(key), list) for key in ("summary", "decisions", "actions")):
            raise ValueError("Incomplete notes")
    elif request["task"] == "nemotron":
        clips_for(result["turns"])
    metrics = folder / f"{label}.metrics.json"
    validate_measurements(read(metrics))
    save(label + ".json", {"fingerprint": fingerprint, "response": response}, folder)
    save(
        marker.name,
        {
            "label": label,
            "run": run,
            "parent": parent,
            "fingerprint": fingerprint,
            "output": sha256(folder / f"{label}.json"),
            "metrics": sha256(metrics),
        },
        folder,
    )
    return result


def completion(folder, labels, production):
    names = ["clips.json", "provenance.json", *[f"{label}.stage.json" for label in labels]]
    if production:
        names.append("production-plan.json")
    return {name: sha256(folder / name) for name in names}


def packs_for(options):
    packs = dict(PACKS)
    if options.preset == "offline":
        packs["nemotron"] = ("nemotron-3-offline", "MeetingCore")
    if options.cached_flex and "flex" not in options.models:
        raise ValueError("--cached-flex requires Flex")
    return packs


REVIEW = "[Translation unclear. Check audio.]"


def eligible_line(clip, text):
    return (
        not clip.get("disputed")
        and bool(text.strip())
        and text.strip() != "[Redacted]"
        and clip.get("original_text", "").strip() != "[Redacted]"
        and REVIEW not in text
    )


def reviewed_lines(clips, result, *upstream):
    lines = result["lines"]
    if len(lines) != len(clips):
        raise ValueError("Incomplete transcript")
    flagged = {
        i for stage in (result, *upstream)
        for key in ("unclear_indices", "truncated_indices")
        for i in stage.get(key, [])
    }
    if any(type(i) is not int or not 0 <= i < len(lines) for i in flagged):
        raise ValueError("Invalid worker review flags")
    return [s if i not in flagged and eligible_line(clips[i], s) else ""
            for i, s in enumerate(lines)]


def note_segments(clips, texts):
    if len(clips) != len(texts):
        raise ValueError("Incomplete transcript")
    return [
        {"id": f"turn-{i}", "text": text, "speaker": clips[i]["speaker"]}
        for i, text in enumerate(texts)
        if eligible_line(clips[i], text)
    ]


def run_all(options):
    folder = run_folder(OUT, options.diagnostic, options.run_id)
    folder.mkdir(parents=True, exist_ok=True)
    run = uuid.uuid4().hex
    save("errors.json", {"run": "incomplete"}, folder)
    for name in ("report.json", "completed.json"):
        (folder / name).unlink(missing_ok=True)
    runtime = ROOT / "src-tauri/resources/local-runtime"
    if options.synthesize:
        synthesize(folder, options.swap_voices)
    elif folder != OUT and not (folder / "reference.json").exists():
        # Preserve both fixture files for independent reruns, including swapped voices.
        for name in ("meeting.wav", "reference.json"):
            shutil.copyfile(OUT / name, folder / name)
    audio = folder / "meeting.wav"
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
        "reference": sha256(folder / "reference.json"),
        "runner": sha256(Path(__file__)),
        "planner": sha256(Path(__file__).with_name("qualification_plan.py")),
        "fixture": sha256(Path(__file__).with_name("qualification-fixture.tsv")),
        "model_manifest": sha256(ROOT / "src-tauri/resources/local-models.json"),
        "os": platform.mac_ver()[0],
        "cpu": subprocess.check_output(["sysctl", "-n", "machdep.cpu.brand_string"], text=True).strip(),
        "ram_bytes": int(subprocess.check_output(["sysctl", "-n", "hw.memsize"])),
    }
    packs = packs_for(options)
    labels = stages(options.models)
    revisions, binaries = {}, {}
    plan_config = (
        {"kind": "exported"}
        if options.plan_json
        else {"kind": "fixed", "gap_ms": options.gap_ms, "silence_db": options.silence_db}
    )
    provenance = {
        "schema": 2,
        "run": run,
        "identity": identity,
        "revisions": revisions,
        "binaries": binaries,
        "models": options.models,
        "plan": plan_config,
        "diagnostic": options.diagnostic,
        "cached_flex": options.cached_flex,
        "preset": options.preset,
        "compute_units": options.compute_units,
    }

    def stage(label, task, parent=None, **data):
        model, binary = packs[task]
        command = runtime / binary / binary
        needed = [model]
        if options.cached_flex and task == "flex":
            needed.append("indic-flex-kv")
            data.update(decoder_path=str(OUT / "models/indic-flex-kv"), require_cached=True)
        for name in needed:
            if name not in revisions:
                print("Verifying", name, flush=True)
                revisions[name] = check_pack(name)
        if binary not in binaries:
            subprocess.run(["codesign", "--verify", "--strict", str(command)], check=True)
            manifest = command.parent / "runtime-manifest.json"
            binaries[binary] = {
                "sha256": sha256(command),
                "manifest": sha256(manifest) if manifest.exists() else None,
            }
        request = dict(protocol=1, task=task, model_path=str(OUT / "models" / model), **data)
        inputs = [identity, {name: revisions[name] for name in needed}, binaries[binary]]
        if task in MODELS:
            inputs.append(plan_config)
        save("provenance.json", provenance, folder)
        dependency = sha256(folder / (parent + ".stage.json")) if parent else None
        return execute_stage(folder, label, command, request, inputs, dependency, run, options.resume)

    turns = stage(
        "nemotron",
        "nemotron",
        audio_path=str(audio),
        preset=options.preset,
        compute_units=options.compute_units,
    )["turns"]
    if options.diarize_only:
        print("Diarization saved. Export the plan, then use --resume --plan-json PATH.")
        return
    if options.plan_json:
        plan = read(options.plan_json)
        clips = validate_export(plan, identity["audio"], sha256(folder / "nemotron.json"))
        save("production-plan.json", plan, folder)
        plan_config["sha256"] = sha256(folder / "production-plan.json")
    else:
        clips = clips_for(turns, audio, options.gap_ms, options.silence_db)
    clips = select_turns(clips, options.diagnostic)
    if not clips:
        raise ValueError("No speech in scope")
    save("clips.json", clips, folder)
    print(len(turns), "diarization turns,", len(clips), "shared clips", flush=True)
    errors = {}
    for model in options.models:
        try:
            decoded = stage(model, model, "nemotron", audio_path=str(audio), clips=clips)
            translated = stage(model + "-mt", "translate", model, lines=decoded["lines"])
            texts = reviewed_lines(clips, translated, decoded)
            segments = note_segments(clips, texts)
            if not segments:
                raise ValueError("No verified speech available for notes")
            stage(model + "-notes", "notes", model + "-mt", segments=segments)
        except (ValueError, RuntimeError) as exc:
            if "pressure" in str(exc).lower():
                raise
            errors[model] = str(exc)
            print("Stage error", model, exc, flush=True)
    if not errors:
        save("completed.json", completion(folder, labels, bool(options.plan_json)), folder)
    save("errors.json", errors, folder)
    if errors:
        raise RuntimeError("Some stages failed. Check errors.json.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--download", action="store_true", help="Download and verify selected packs")
    parser.add_argument("--resume", action="store_true", help="Reuse verified stages")
    parser.add_argument("--synthesize", action="store_true", help="Create synthetic audio")
    parser.add_argument(
        "--swap-voices", action="store_true", help="Reverse paired voice assignment during synthesis"
    )
    parser.add_argument(
        "--diagnostic", action="store_true", help="Four budget slots only after full diarization"
    )
    parser.add_argument("--models", choices=MODELS, nargs="+", default=list(MODELS))
    parser.add_argument("--run-id", help="Isolate outputs under runs/NAME")
    parser.add_argument("--diarize-only", action="store_true", help="Prepare input for Rust plan export")
    parser.add_argument("--plan-json", type=Path, help="Production Rust plan export")
    parser.add_argument("--gap-ms", type=int, default=450)
    parser.add_argument("--silence-db", type=float, default=-45)
    parser.add_argument("--cached-flex", action="store_true", help="Require cached decoding")
    parser.add_argument("--preset", choices=["fast128", "offline"], default="fast128")
    parser.add_argument(
        "--compute-units", choices=["all", "cpuAndNeuralEngine", "cpuAndGPU"], default="all"
    )
    args = parser.parse_args()
    if args.swap_voices and not args.synthesize:
        parser.error("--swap-voices requires --synthesize")
    stages(args.models)
    selected = packs_for(args)
    OUT.mkdir(parents=True, exist_ok=True)
    if args.download:
        for task in (
            ("nemotron",) if args.diarize_only else ("nemotron", *args.models, "translate", "notes")
        ):
            check_pack(selected[task][0], download=True)
        if args.cached_flex and not args.diarize_only:
            check_pack("indic-flex-kv", download=True)
    run_all(args)
