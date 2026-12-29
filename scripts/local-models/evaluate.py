#!/usr/bin/env python3
"""Score locally saved worker outputs against an annotated evaluation manifest.
Run with the speech development venv plus requirements-evaluation.txt.
No downloads, inference, or model-based factuality judgments occur here.
"""

import argparse
import hashlib
import json
import math
import pathlib
import re
import statistics
from collections import Counter
from importlib.metadata import version

from note_review import keyed, required_string, review_template, score_notes


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def finite(value):
    if type(value) not in (float, int):
        raise ValueError("Expected a numeric measurement")
    value = float(value)
    if not math.isfinite(value):
        raise ValueError("Non-finite annotation or measurement")
    return value


# Lexical WER can hide changes to signs, decimal points, units or dates.
# This is an exact surface-form alarm, never a semantic currency conversion.
NUMERIC = re.compile(
    r"(?<!\w)(?:[₹$€£]\s*)?[+−-]?(?:[₹$€£]\s*)?\d+(?:[.,:/–-]\d+)*"
    r"(?:\s*(?:%|[a-zA-Zµ°]+(?:/[a-zA-Z]+)?\b))?"
)
UNITS = frozenset(
    [
        "am",
        "pm",
        "usd",
        "eur",
        "gbp",
        "inr",
        "rs",
        "km",
        "m",
        "cm",
        "mm",
        "kg",
        "g",
        "mg",
        "l",
        "ml",
        "s",
        "sec",
        "ms",
        "h",
        "hz",
        "khz",
        "mhz",
        "mb",
        "gb",
        "tb",
        "kb",
        "mbps",
        "gb/s",
        "°c",
        "°f",
        "crore",
        "lakh",
        "million",
        "billion",
        "thousand",
        "k",
        "b",
    ]
)


def numbers(text):
    def normalize(match):
        token = match.group().strip().casefold().replace("−", "-")
        suffix = re.search(r"\s+([a-zµ°/]+)$", token)
        if suffix and suffix[1] not in UNITS:
            token = token[: suffix.start()]
        return "".join(token.split())

    return [normalize(m) for m in NUMERIC.finditer(text)]


def numeric_errors(expected, actual):
    refs, hyps = numbers(expected), numbers(actual)
    return {
        "reference": len(refs),
        "hypothesis": len(hyps),
        "missing": sum((Counter(refs) - Counter(hyps)).values()),
        "added": sum((Counter(hyps) - Counter(refs)).values()),
        "sequence_matches": refs == hyps,
    }


def validate_intervals(rows, duration, speaker=False):
    if not isinstance(rows, list) or duration <= 0:
        raise ValueError("Expected timed rows and a positive duration")
    last = {}
    for row in rows:
        if not isinstance(row, dict):
            raise TypeError("Expected interval object")
        start, end = finite(row.get("start")), finite(row.get("end"))
        if not (0 <= start < end <= duration):
            raise ValueError("Invalid interval outside recording")
        if speaker:
            who = required_string(row.get("speaker"))
            if start < last.get(who, 0):
                raise ValueError("Duplicate, overlapping or unsorted same-speaker intervals")
            last[who] = end


def annotation(turns):
    from pyannote.core import Annotation, Segment

    result = Annotation()
    for index, turn in enumerate(turns):
        result[Segment(turn["start"], turn["end"]), index] = turn["speaker"]
    return result


def attributed_words(reference, hypothesis, mapping):
    """Concatenate within speaker under the DER mapping. Unmapped words are insertions."""
    from collections import defaultdict

    import jiwer

    refs, hyps = defaultdict(list), defaultdict(list)
    for row in reference:
        refs[required_string(row.get("speaker"))].extend(row["text"].split())
    for row in hypothesis:
        hyps[mapping.get(row.get("speaker"))].extend(row["text"].split())
    denominator = sum(map(len, refs.values()))
    errors = Counter()
    for who in refs.keys() | hyps.keys():
        match = jiwer.process_words(" ".join(refs[who]), " ".join(hyps[who]))
        for name in ("substitutions", "deletions", "insertions", "hits"):
            errors[name] += getattr(match, name)
    return {
        **errors,
        "ref_words": denominator,
        "unmapped_words": len(hyps[None]),
        "wer": (errors["substitutions"] + errors["deletions"] + errors["insertions"]) / denominator
        if denominator
        else None,
    }


def score(reference, prediction, duration, reviews=None):
    import jiwer
    from pyannote.core import Segment, Timeline
    from pyannote.metrics.diarization import DiarizationErrorRate

    result = prediction.get("result", prediction)
    if (
        "error" in prediction
        or "error" in result
        or result.get("fallback", False) is not False
        or prediction.get("protocol", 1) != 1
    ):
        raise ValueError("Inference did not produce a scoreable result")
    duration = finite(duration)
    if duration < 0:
        raise ValueError("Negative duration")
    output = {}
    if ("text" in reference or "words" in reference) and "segments" not in result:
        raise ValueError("Missing transcript result")
    if "turns" in reference and "turns" not in result:
        raise ValueError("Missing diarization result")
    if "speaker_words" in reference and "turns" not in reference:
        raise ValueError("Speaker-attributed scoring requires reference turns")
    if "segments" in result:
        rows = result["segments"]
        if not isinstance(rows, list):
            raise ValueError("Expected transcript segments")
        for row in rows:
            required_string(row.get("text"))
        if "words" in reference or any("start" in r or "end" in r for r in rows):
            validate_intervals(rows, duration)

    if "text" in reference and "segments" in result:
        # Only whitespace is normalized. No case/punctuation stripping or
        # language-dependent tokenization is silently introduced.
        expected = " ".join(reference["text"].split())
        actual = " ".join(s["text"] for s in result["segments"])
        words = jiwer.process_words(expected, actual)
        output["transcription"] = {
            "numbers": numeric_errors(expected, actual),
            "wer": words.wer,
            "cer": jiwer.cer(expected, actual),
            "hits": words.hits,
            "substitutions": words.substitutions,
            "deletions": words.deletions,
            "insertions": words.insertions,
            "normalization": "whitespace only; case and punctuation retained",
        }
    if "turns" in reference and "turns" in result:
        if duration <= 0:
            raise ValueError("Diarization scoring requires the evaluated duration")
        for rows in (reference["turns"], result["turns"]):
            validate_intervals(rows, duration, speaker=True)
        metric = DiarizationErrorRate(collar=0, skip_overlap=False)
        output["diarization"] = {
            key: float(value)
            for key, value in metric(
                annotation(reference["turns"]),
                annotation(result["turns"]),
                uem=Timeline([Segment(0, duration)]),
                detailed=True,
            ).items()
        }
        mapping = metric.optimal_mapping(annotation(reference["turns"]), annotation(result["turns"]))
        output["speaker_mapping"] = mapping
        if "speaker_words" in reference:
            if "segments" not in result:
                raise ValueError("Missing speaker-attributed hypothesis")
            source = reference["speaker_words"]
            validate_intervals(source, duration, speaker=True)
            known = {t["speaker"] for t in reference["turns"]}
            if any(
                row["speaker"] not in known or len(required_string(row.get("text")).split()) != 1
                for row in source
            ):
                raise ValueError("Each reference speaker word must have a known speaker and one token")
            validate_intervals(result["segments"], duration)
            output["speaker_attributed"] = attributed_words(source, result["segments"], mapping)
        output["diarization_policy"] = {
            "collar_seconds": 0,
            "score_overlap": True,
            "mapping": "recording-wide optimal",
        }
    if "words" in reference and "segments" in result:
        refs = reference["words"]
        validate_intervals(refs, duration)
        if any(len(required_string(item.get("text")).split()) != 1 for item in refs):
            raise ValueError("Reference words must have one timed word each")
        hyps = result["segments"]
        if any(len(item["text"].split()) != 1 for item in refs + hyps):
            output["timing"] = {
                "available": False,
                "reason": "Word-level timing is unavailable; segment boundaries are not expanded into invented word timestamps.",
            }
        else:
            alignment = jiwer.process_words(
                " ".join(w["text"] for w in refs), " ".join(w["text"] for w in hyps)
            )
            errors = []
            for chunk in alignment.alignments[0]:
                if chunk.type != "equal":
                    continue
                for ri, hi in zip(
                    range(chunk.ref_start_idx, chunk.ref_end_idx),
                    range(chunk.hyp_start_idx, chunk.hyp_end_idx),
                ):
                    for boundary in ("start", "end"):
                        errors.append(abs(finite(refs[ri][boundary]) - finite(hyps[hi][boundary])))
            output["timing"] = {
                "available": bool(errors),
                "matched_words": len(errors) // 2,
                "reference_words": len(refs),
                "boundary_mae_seconds": statistics.mean(errors) if errors else None,
                "boundary_p95_seconds": sorted(errors)[math.ceil(0.95 * len(errors)) - 1]
                if errors
                else None,
                "scope": "boundaries of lexically matched words only",
            }
    notes = result.get("notes", result if "summary" in result else None)
    if notes is not None:
        output["notes"] = score_notes(reference, notes, reviews)
    elif "facts" in reference or reviews is not None:
        raise ValueError("Missing notes result")
    if not output:
        raise ValueError("No matching reference and result tasks")
    metrics = prediction.get("metrics", {})
    output["runtime"] = {
        key: finite(metrics[key])
        for key in ("elapsed_seconds", "peak_rss_bytes", "peak_device_bytes")
        if key in metrics
    }
    if (
        any(value < 0 for value in output["runtime"].values())
        or output["runtime"].get("elapsed_seconds") == 0
    ):
        raise ValueError("Invalid resource metric")
    if "elapsed_seconds" in output["runtime"] and duration > 0:
        output["runtime"]["real_time_factor"] = output["runtime"]["elapsed_seconds"] / duration
    return output


def evaluate(manifest_path, review_directory=None):
    manifest_path = manifest_path.resolve(strict=True)
    manifest = json.loads(manifest_path.read_text())
    if manifest.get("kind") not in ("scorer-test", "smoke", "annotated-benchmark"):
        raise ValueError("Declare kind: scorer-test, smoke, or annotated-benchmark")
    base = manifest_path.parent
    cases = []
    benchmark = manifest["kind"] == "annotated-benchmark"
    if not manifest.get("cases"):
        raise ValueError("No evaluation cases")
    if benchmark:
        hardware = manifest.get("hardware", {})
        required_string(hardware.get("machine"))
        if finite(hardware.get("memory_bytes")) <= 0:
            raise ValueError("Invalid hardware memory")
    for case in keyed(manifest["cases"], "id").values():
        if benchmark:
            for key in ("model_revision", "acceleration", "scenario", "annotation_method", "consent"):
                required_string(case.get(key))
            if finite(case.get("duration_seconds")) <= 0:
                raise ValueError("Expected a positive duration")

        prediction_path = (base / case["prediction"]).resolve(strict=True)
        reference_path = (base / case["reference"]).resolve(strict=True)
        reference = json.loads(reference_path.read_text())
        prediction = json.loads(prediction_path.read_text())
        artifacts = []
        roles = set()
        paths = set()
        for artifact in case.get("artifacts", []):
            path = (base / artifact["path"]).resolve(strict=True)
            role = artifact.get("role")
            if path in paths or benchmark and role not in ("model", "runtime", "audio", "configuration"):
                raise ValueError("Duplicate artifact or unknown role")
            if benchmark and role in ("audio", "configuration") and role in roles:
                raise ValueError("Duplicate audio or configuration role")
            paths.add(path)
            roles.add(role)
            digest = sha256(path)
            if digest != artifact["sha256"]:
                raise ValueError(f"Artifact checksum mismatch: {path.name}")
            artifacts.append({"role": role, "name": path.name, "sha256": digest})
        if benchmark and roles != {"audio", "model", "runtime", "configuration"}:
            raise ValueError("Missing benchmark artifact roles")
        reviews = None
        review_sha = None
        if case.get("human_review"):
            review_path = (base / case["human_review"]).resolve(strict=True)
            reviews = json.loads(review_path.read_text())
            review_sha = sha256(review_path)
        if benchmark:
            for key, path in [("reference", reference_path), ("prediction", prediction_path)]:
                if case.get(key + "_sha256") != sha256(path):
                    raise ValueError("Missing or stale " + key + " checksum")
            if case.get("human_review_sha256") != review_sha:
                raise ValueError("Missing or stale human review checksum")
        if review_directory:
            result = prediction.get("result", prediction)
            notes = result.get("notes", result if "summary" in result else None)
            if notes is not None:
                if not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", case["id"]):
                    raise ValueError("Unsafe review template ID")
                review_directory.mkdir(parents=True, exist_ok=True)
                target = review_directory / (case["id"] + ".review-template.json")
                target.write_text(json.dumps(review_template(reference, notes), indent=2) + "\n")
        cases.append(
            {
                "scenario": case.get("scenario"),
                "acceleration": case.get("acceleration"),
                "human_review_sha256": review_sha,
                "id": case["id"],
                "model_revision": case.get("model_revision"),
                "reference_sha256": sha256(reference_path),
                "prediction_sha256": sha256(prediction_path),
                "artifacts": artifacts,
                "artifacts_verified": bool(artifacts),
                "measurements": score(
                    reference, prediction, finite(case.get("duration_seconds", 0)), reviews
                ),
            }
        )
    return {
        "schema": "silkscribe.evaluation",
        "version": 2,
        "kind": manifest["kind"],
        "manifest_sha256": sha256(manifest_path),
        "hardware": manifest.get("hardware"),
        "scorers": {name: version(name) for name in ("jiwer", "pyannote.metrics")},
        "cases": cases,
        "release_approval": False,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=pathlib.Path)
    parser.add_argument("--output", required=True, type=pathlib.Path)
    parser.add_argument(
        "--review-templates", type=pathlib.Path, help="Directory for blank review packets"
    )
    args = parser.parse_args()
    report = evaluate(args.manifest, args.review_templates)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n")
    print(
        f"Scored {len(report['cases'])} cases ({report['kind']}). This report is not release approval."
    )
