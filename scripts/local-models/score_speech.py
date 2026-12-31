#!/usr/bin/env python3
"""Score paired, independently reviewed recordings. No audio, text or model access."""

import argparse
import json
import math
import statistics
from collections import Counter, defaultdict
from pathlib import Path

DEADLINES = {"dictation": 1000, "live": 2000, "stop": 60000, "import": 60000}
CONTROLS = {"silence", "fan", "typing", "muted", "paused", "room_noise"}
OUTCOMES = {
    "correct", "incorrect", "missed", "withheld", "failed", "timeout", "unverified",
    "rejected", "cancelled", "private", "redacted", "quiet", "false_insertion",
}
EXCLUDED = {"cancelled", "private", "redacted"}
CATEGORIES = {
    "arm": {"baseline", "candidate"},
    "workflow": set(DEADLINES),
    "temperature": {"cold", "warm"},
    "language": {"english", "hindi", "mixed", "none"},
    "scenario": {"ordinary", "quiet", "whisper", "distant", "headset", "uneven", "overlap",
                 "minus12db", "minus24db", "snr10db", "snr20db", "meeting"} | CONTROLS,
    "outcome": OUTCOMES,
}
COUNTS = {
    "expected_terms", "matched_terms", "unspoken_terms", "false_replacements",
    "expected_facts", "preserved_facts", "changed_facts", "unsupported_claims",
    "first_lost", "last_lost", "reference_words", "word_errors", "reversals",
}
DIMENSIONS = ("workflow", "temperature", "language", "scenario")
PAIR = ("case", "speaker", "repeat")
REQUIRED = set(CATEGORIES) | set(PAIR) | {"duration_ms"}


def validate(row):
    if (not isinstance(row, dict) or not REQUIRED <= set(row)
            or set(row) - REQUIRED - COUNTS - {"elapsed_ms"}):
        raise ValueError("Unexpected record fields")
    if any(not isinstance(row[k], str) or row[k] not in allowed for k, allowed in CATEGORIES.items()):
        raise ValueError("Unknown category")
    if any(type(row[k]) is not int or not 0 <= row[k] <= 2**32 for k in set(row) - set(CATEGORIES)):
        raise ValueError("Expected nonnegative integer counts and milliseconds")
    outcome = row["outcome"]
    control = row["scenario"] in CONTROLS
    if not row["duration_ms"] or control != (row["language"] == "none"):
        raise ValueError("Invalid duration or control")
    if outcome not in EXCLUDED | {"failed", "timeout"} and control != (outcome in {"quiet", "false_insertion"}):
        raise ValueError("Invalid outcome for this scenario")
    if outcome == "correct" and "elapsed_ms" not in row:
        raise ValueError("A correct result requires verified destination timing")
    if (row.get("matched_terms", 0) > row.get("expected_terms", 0)
            or row.get("false_replacements", 0) > row.get("unspoken_terms", 0)
            or row.get("preserved_facts", 0) + row.get("changed_facts", 0) > row.get("expected_facts", 0)
            or max(row.get("first_lost", 0), row.get("last_lost", 0)) > 1):
        raise ValueError("Invalid counts")
    if outcome == "correct" and any(row.get(k) for k in (
        "changed_facts", "unsupported_claims", "false_replacements", "first_lost", "last_lost",
    )):
        raise ValueError("A consequential error cannot be a correct result")
    if outcome != "incorrect" and (row.get("first_lost") or row.get("last_lost")):
        raise ValueError("Only nonempty incorrect outputs may have edge losses")


def ratio(numerator, denominator):
    return numerator / denominator if denominator else None


def results(rows, workflow, scenario):
    counts = Counter(r["outcome"] for r in rows)
    eligible = [r for r in rows if r["outcome"] not in EXCLUDED]
    summary = {"attempts": len(rows), "eligible": len(eligible), "outcomes": dict(counts)}
    if scenario in CONTROLS:
        hours = sum(r["duration_ms"] for r in eligible if r["outcome"] in {"quiet", "false_insertion"}) / 3600000
        summary.update(observed_hours=hours, false_insertions_per_hour=ratio(counts["false_insertion"], hours))
        return summary
    correct = sorted(r["elapsed_ms"] for r in eligible if r["outcome"] == "correct")
    on_time = sum(t < DEADLINES[workflow] for t in correct)
    summary.update(
        correct=len(correct), on_time=on_time, on_time_rate=ratio(on_time, len(eligible)),
        median_ms=statistics.median(correct) if correct else None,
        p95_ms=correct[math.ceil(.95 * len(correct)) - 1] if correct else None,
        nonempty=counts["correct"] + counts["incorrect"],
    )
    if workflow in {"stop", "import"}:
        summary["trials_ms"] = [r.get("elapsed_ms") for r in rows]
    metrics = {key: sum(r.get(key, 0) for r in eligible) for key in sorted(COUNTS)}
    summary.update(metrics)
    summary.update(
        spelling_recall=ratio(metrics["matched_terms"], metrics["expected_terms"]),
        false_change_rate=ratio(metrics["false_replacements"], metrics["unspoken_terms"]),
        omitted_facts=metrics["expected_facts"] - metrics["preserved_facts"] - metrics["changed_facts"],
        wer=ratio(metrics["word_errors"], metrics["reference_words"]),
    )
    return summary


def score(records):
    groups = defaultdict(lambda: {"baseline": {}, "candidate": {}})
    for row in records:
        validate(row)
        group = groups[tuple(row[k] for k in DIMENSIONS)]
        key = tuple(row[k] for k in PAIR)
        if key in group[row["arm"]]:
            raise ValueError("Duplicate attempt")
        group[row["arm"]][key] = row
    if not groups:
        raise ValueError("Empty run")
    report = []
    for dims, group in sorted(groups.items()):
        workflow, _, _, scenario = dims
        baseline, candidate = group["baseline"], group["candidate"]
        matched = baseline.keys() & candidate.keys()
        latencies = defaultdict(list)
        regressions = improvements = 0
        for key in matched:
            left, right = baseline[key], candidate[key]
            if any(left.get(k, 0) != right.get(k, 0) for k in (
                    "duration_ms", "expected_terms", "unspoken_terms", "expected_facts", "reference_words")):
                raise ValueError("Different inputs in a matched pair")
            if left["outcome"] in EXCLUDED or right["outcome"] in EXCLUDED:
                continue
            if left["outcome"] == right["outcome"] == "correct":
                latencies[left["speaker"]].append(right["elapsed_ms"] - left["elapsed_ms"])
            passed = "quiet" if scenario in CONTROLS else "correct"
            regressions += left["outcome"] == passed and right["outcome"] != passed
            improvements += left["outcome"] != passed and right["outcome"] == passed
        report.append({
            **dict(zip(DIMENSIONS, dims)),
            **{arm: results(list(items.values()), workflow, scenario) for arm, items in group.items()},
            "paired": len(matched), "unmatched": len(baseline.keys() ^ candidate.keys()),
            "regressions": regressions, "improvements": improvements,
            "speaker_median_delta_ms": {
                speaker: statistics.median(times) for speaker, times in sorted(latencies.items())
            },
        })
    # Reviewers decide qualification using complete independent evidence.
    return {"release_approval": False, "groups": report}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("records", type=Path, help="One reviewed JSON object per attempt and line")
    args = parser.parse_args()
    try:
        with args.records.open() as records:
            print(json.dumps(score(json.loads(line) for line in records), indent=2, allow_nan=False))
    except (ValueError, OSError):
        parser.error("Invalid scorecard input. Check required fields, categories and paired recordings.")
