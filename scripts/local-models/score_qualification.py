#!/usr/bin/env python3
"""Score a verified synthetic paired run. Never loads model weights."""

import argparse
import re
import unicodedata
from importlib.metadata import version
from pathlib import Path

from evaluate import attributed_words, numeric_errors, score, sha256
from note_review import review_template, score_notes
from qualification import (
    OUT,
    REVIEW,
    clips_for,
    completion,
    note_segments,
    reviewed_lines,
    read,
    run_folder,
    save,
    select_turns,
    stages,
    validate_export,
    validate_measurements,
    verified_stage,
)
from qualification_plan import RATE, samples


def words(text):
    """Keep Indic marks, apostrophes and significant numeric punctuation."""
    text = unicodedata.normalize("NFC", text).casefold().replace("’", "'")

    def keep(i, c):
        if not unicodedata.category(c).startswith("P") or c == "'":
            return True
        before, after = text[i - 1 : i] if i else "", text[i + 1 : i + 2]
        return (
            (c in "-+" and after.isdecimal())
            or (c in ".,:/–" and before.isdecimal() and after.isdecimal())
            or (c == "%" and before.isdecimal())
        )

    return " ".join("".join(c if keep(i, c) else " " for i, c in enumerate(text)).split())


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
        "numbers": numeric_errors(expected, actual),
    }


def by_half(reference, clips, lines, english, mapping=None):
    if len(lines) != len(clips):
        raise ValueError("Refusing to score a partial hypothesis")
    if any(samples(c["start"]) < 300 * RATE < samples(c["end"]) for c in clips):
        raise ValueError("Split clips before inference at the language boundary")
    result = {}
    for part, lo in (("mixed", 0), ("english", 300)):
        refs = [
            dict(r, text=r["english" if english else "text"]) for r in reference
            if r["part"] == part and not r.get("redacted")
        ]
        hyps = [dict(c, text=line) for c, line in zip(clips, lines) if lo <= c["start"] < lo + 300]
        result[part] = distance(" ".join(r["text"] for r in refs), " ".join(h["text"] for h in hyps))
        if mapping is not None:
            result[part]["speaker_attributed"] = attributed_words(
                [dict(r, text=words(r["text"])) for r in refs],
                [dict(h, text=words(h["text"])) for h in hyps],
                mapping,
            )
    return result


def gold_facts(reference, diagnostic):
    # Slot numbers are zero-based. Repeated English paraphrases do not double recall.
    facts = [
        ("budget", "Budget is not approved.", [6, 18]),
        ("demo", "Friday is for the internal demo only.", [18] if diagnostic else [8, 18]),
        (
            "pilot",
            "Monday's pilot is conditional on security approval.",
            [18] if diagnostic else [8, 18],
        ),
        ("estimate", f"{reference[6]['speaker']} will send Finance a new estimate this afternoon.", [6]),
    ]
    if not diagnostic:
        facts.extend(
            [
                (
                    "screens",
                    f"{reference[5]['speaker']} will send revised screens by Thursday.",
                    [5, 19],
                ),
                ("ticket", f"{reference[15]['speaker']} will create a ticket today.", [15, 19]),
                ("mobile", f"{reference[15]['speaker']} will test mobile tomorrow.", [15, 19]),
            ]
        )
    return [
        {"id": key, "text": text, "critical": True, "slots": slots + [s + 20 for s in slots]}
        for key, text, slots in facts
    ]


def verify_run(folder, diagnostic):
    if read(folder / "errors.json"):
        raise ValueError("Qualification did not finish. Inspect errors.json and use --resume.")
    completed = read(folder / "completed.json")
    if "provenance.json" not in completed or completed["provenance.json"] != sha256(
        folder / "provenance.json"
    ):
        raise ValueError("Worker outputs changed or this run uses the legacy format")
    provenance = read(folder / "provenance.json")
    if provenance["schema"] != 2 or provenance["diagnostic"] != diagnostic:
        raise ValueError("Wrong run schema or scope")
    labels = stages(provenance["models"])
    plan = provenance["plan"]
    exported = plan["kind"] == "exported"
    if completed != completion(folder, labels, exported):
        raise ValueError("Worker outputs changed since this run")
    for key, path in (("audio", "meeting.wav"), ("reference", "reference.json")):
        if sha256(folder / path) != provenance["identity"][key]:
            raise ValueError(f"Changed {key} since inference")
    for label in labels:
        verified_stage(folder, label)
        parent = None
        if label != "nemotron":
            dep = (
                label.removesuffix("-notes") + "-mt"
                if label.endswith("-notes")
                else (label.removesuffix("-mt") if label.endswith("-mt") else "nemotron")
            )
            parent = completed[f"{dep}.stage.json"]
        if read(folder / (label + ".stage.json"))["parent"] != parent:
            raise ValueError("Stale dependency")
    turns = read(folder / "nemotron.json")["response"]["result"]["turns"]
    if exported:
        planned = validate_export(
            read(folder / "production-plan.json"),
            provenance["identity"]["audio"],
            sha256(folder / "nemotron.json"),
        )
    else:
        planned = clips_for(turns, folder / "meeting.wav", plan["gap_ms"], plan["silence_db"])
    clips = read(folder / "clips.json")
    if clips != select_turns(planned, diagnostic):
        raise ValueError("Diarization and clips no longer match")
    return provenance, labels, clips, turns


def report(diagnostic, run_id=None, reviews=None):
    folder = run_folder(OUT, diagnostic, run_id)
    provenance, labels, clips, turns = verify_run(folder, diagnostic)
    refs = read(folder / "reference.json")
    fixture = Path(__file__).with_name("qualification-fixture.tsv")
    pairs = [row.split("\t") for row in fixture.read_text().splitlines()]
    if (
        sha256(fixture) != provenance["identity"]["fixture"]
        or len(refs) != len(pairs) * 2
        or len(pairs) != 20
    ):
        raise ValueError("Reference does not match the qualification fixture")
    voices = [row["speaker"] for row in refs[:2]]
    if set(voices) != {"Lekha", "Rishi"}:
        raise ValueError("Unrecognized synthetic voices")
    for i, ref in enumerate(refs):
        if (
            ref["speaker"] != voices[i % 2]
            or ref["text"] != pairs[i % 20][i // 20]
            or ref["english"] != pairs[i % 20][1]
            or ref["part"] != ("mixed", "english")[i // 20]
            or not i * 15 <= ref["start"] < ref["end"] <= (i + 1) * 15
        ):
            raise ValueError("Shifted or mislabeled reference slot")
    diarization = score({"turns": refs}, {"turns": turns}, 600)
    selected = select_turns(refs, diagnostic)
    result = {
        "provenance": provenance,
        "scope": "4 budget slots only" if diagnostic else "10 minutes",
        "voices": voices,
        "clips": len(clips),
        "clip_hash": sha256(folder / "clips.json"),
        "speakers": len({t["speaker"] for t in turns}),
        "speech_seconds": sum(c["end"] - c["start"] for c in clips),
        "scorer_versions": {k: version(k) for k in ("jiwer", "pyannote.metrics")},
        "scorer_sha256": {
            name: sha256(Path(__file__).with_name(name))
            for name in (
                "score_qualification.py",
                "evaluate.py",
                "note_review.py",
                "qualification_plan.py",
            )
        },
        "diarization": diarization["diarization"],
        "speaker_mapping": diarization["speaker_mapping"],
        "stages": {},
        "scores": {},
        "notes": {},
        "timing": {},
        "release_approval": False,
    }
    for stage in labels:
        output = folder / f"{stage}.json"
        response = read(output)["response"]
        runtime = read(folder / f"{stage}.metrics.json")
        record = read(folder / f"{stage}.stage.json")
        pressure = validate_measurements(runtime)
        resource = {k: v for k, v in runtime.items() if k != "during"}
        resource.update(
            peak_pressure=pressure,
            sha256=sha256(output),
            metrics_sha256=record["metrics"],
            run=record["run"],
            reused=record["run"] != provenance["run"],
        )
        resource["timing_eligible"] = not diagnostic and pressure == 1 and not resource["reused"]
        if response.get("metrics"):
            resource["worker_metrics"] = response["metrics"]
        observed = response["result"]
        for key in (
            "decoder",
            "preset",
            "compute_units",
            "fallback",
            "unclear_indices",
            "truncated_indices",
        ):
            if key in observed:
                resource[key] = observed[key]
        if "lines" in observed:
            resource["blank_lines"] = sum(not line.strip() for line in observed["lines"])
            resource["review_markers"] = sum(REVIEW in line for line in observed["lines"])
        result["stages"][stage] = resource
        if stage.endswith("-notes"):
            model = stage.removesuffix("-notes")
            lines = reviewed_lines(
                clips, read(folder / f"{model}-mt.json")["response"]["result"],
                read(folder / f"{model}.json")["response"]["result"],
            )
            segments = note_segments(clips, lines)
            for segment in segments:
                segment.update(clips[int(segment["id"].removeprefix("turn-"))])
            reference = {
                "segments": segments,
                "facts": gold_facts(refs, diagnostic),
                "audio_sha256": provenance["identity"]["audio"],
                "reference": selected,
                "speaker_mapping": result["speaker_mapping"],
            }
            notes = response["result"]
            save(f"{model}.evidence.json", reference, folder)
            save(f"{model}.review-template.json", review_template(reference, notes), folder)
            review = read(reviews / f"{model}.review.json") if reviews else None
            result["notes"][model] = score_notes(reference, notes, review)
        elif stage != "nemotron":
            # Abstentions are missing speech. Never score the review placeholder as spoken English.
            upstream = (read(folder / f"{stage.removesuffix('-mt')}.json")["response"]["result"]
                        if stage.endswith("-mt") else {})
            lines = reviewed_lines(clips, observed, upstream)
            resource["withheld_lines"] = lines.count("")
            result["scores"][stage] = by_half(
                selected, clips, lines, stage.endswith("-mt"), result["speaker_mapping"]
            )
    for model in provenance["models"]:
        rows = [result["stages"][s] for s in stages([model])]
        eligible = all(row["timing_eligible"] for row in rows)
        duration = sum(row["elapsed_seconds"] for row in rows) if eligible else None
        result["timing"][model] = {
            "fresh_worker_seconds": duration,
            "real_time_factor": duration / 600 if eligible else None,
            "scope": "sum of isolated worker calls including one diarization, no app overhead",
        }
    save("report.json", result, folder)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--diagnostic", action="store_true", help="Score the partial budget diagnostic")
    parser.add_argument("--run-id")
    parser.add_argument("--reviews", type=Path, help="Directory with MODEL.review.json for every engine")
    args = parser.parse_args()
    results = report(args.diagnostic, args.run_id, args.reviews)
    print("ASR scope", results["scope"])
    print("Diarization", results["diarization"])
    for stage, measures in results["scores"].items():
        print(stage, {k: round(v["wer"] * 100, 2) for k, v in measures.items()})
    print("Notes", results["notes"])
    print("Timings", results["timing"])
