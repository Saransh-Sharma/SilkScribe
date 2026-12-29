#!/usr/bin/env python3
"""Measure the synthetic paired run. No weights, recordings or remote services required."""

import argparse
import re
import unicodedata
from importlib.metadata import version

from evaluate import score, sha256
from qualification import OUT, STAGES, clips_for, read, save, select_turns


def words(text):
    """Retain Devanagari vowel marks. Preserve script, numbers and negations."""
    text = unicodedata.normalize("NFC", text).casefold().replace("’", "'")
    return " ".join(
        "".join(
            " " if unicodedata.category(c).startswith("P") and c != "'" else c for c in text
        ).split()
    )


def distance(expected, actual):
    import jiwer

    ref, hyp = words(expected), words(actual)
    m = jiwer.process_words(ref, hyp)
    return {
        "ref_words": len(ref.split()),
        "hypothesis_words": len(hyp.split()),
        "wer": m.wer,
        "hits": m.hits,
        "deletions": m.deletions,
        "substitutions": m.substitutions,
        "insertions": m.insertions,
        "devanagari_words": sum(bool(re.search("[\u0900-\u097f]", w)) for w in hyp.split()),
    }


def by_half(reference, clips, lines, english):
    if len(lines) != len(clips):
        raise ValueError("Refusing to score a partial hypothesis")
    result = {}
    for part, lo in (("mixed", 0), ("english", 300)):
        expected = " ".join(
            r["english" if english else "text"] for r in reference if r["part"] == part
        )
        actual = " ".join(
            line
            for clip, line in zip(clips, lines)
            if lo <= (clip["start"] + clip["end"]) / 2 < lo + 300
        )
        result[part] = distance(expected, actual)
    return result


def report(diagnostic):
    folder = OUT / "diagnostic" if diagnostic else OUT
    if read(folder / "errors.json"):
        raise ValueError("Qualification did not finish. Inspect errors.json and use --resume.")
    completed = read(folder / "completed.json")
    if completed != {label: sha256(folder / f"{label}.json") for label in STAGES}:
        raise ValueError("Worker outputs changed since this run")
    provenance = read(folder / "provenance.json")
    if sha256(OUT / "reference.json") != provenance["identity"]["reference"]:
        raise ValueError("The reference changed after inference")
    refs = read(OUT / "reference.json")
    clips = read(folder / "clips.json")
    turns = read(folder / "nemotron.json")["response"]["result"]["turns"]
    if clips != select_turns(clips_for(turns), diagnostic):
        raise ValueError("Diarization and clips no longer match")
    result = {
        "provenance": provenance,
        "scope": "4 budget slots only" if diagnostic else "10 minutes",
        "clips": len(clips),
        "clip_hash": sha256(folder / "clips.json"),
        "speakers": len({t["speaker"] for t in turns}),
        "speech_seconds": sum(c["end"] - c["start"] for c in clips),
        "scorer_versions": {k: version(k) for k in ("jiwer", "pyannote.metrics")},
        "diarization": score({"turns": refs}, {"turns": turns}, 600)["diarization"],
        "stages": {},
        "scores": {},
        "release_approval": False,
    }
    for stage in STAGES:
        output = folder / f"{stage}.json"
        response = read(output)["response"]
        runtime = read(folder / f"{stage}.metrics.json")
        resource = {k: v for k, v in runtime.items() if k != "during"}
        resource["peak_pressure"] = max(
            s["pressure"] for s in [runtime["before"], *runtime["during"], runtime["after"]]
        )
        resource["sha256"] = sha256(output)
        if "peak_device_bytes" in response.get("metrics", {}):
            resource["peak_device_bytes"] = response["metrics"]["peak_device_bytes"]
        result["stages"][stage] = resource
        if stage == "recap":
            ids = [
                {"id": f"turn-{i}"}
                for i, line in enumerate(
                    read(folder / "flex-mt.json")["response"]["result"]["lines"]
                )
                if line.strip()
            ]
            result["recap"] = score({"segments": ids}, response, 600)["notes"]
        elif stage != "nemotron":
            result["scores"][stage] = by_half(
                select_turns(refs, diagnostic),
                clips,
                response["result"]["lines"],
                stage.endswith("-mt"),
            )
    save("report.json", result, folder)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--diagnostic", action="store_true", help="Score the partial budget diagnostic"
    )
    results = report(parser.parse_args().diagnostic)
    print("ASR scope", results["scope"])
    print("Diarization", results["diarization"])
    for stage, measures in results["scores"].items():
        print(stage, {k: round(v["wer"] * 100, 2) for k, v in measures.items()})
    print("Recap", results.get("recap"))
