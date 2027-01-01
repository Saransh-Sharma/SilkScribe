#!/usr/bin/env python3
"""Offline paired meeting scorecard. Reads one local JSON manifest. Emits aggregate numbers only."""
import argparse
import json
import math
import random
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

RATE = 16000
ROLES = ("reference", "baseline", "candidate")
REVIEW = "[Translation unclear. Check audio.]"


def require(ok):
    if not ok:
        raise ValueError("Invalid paired meeting data")


def label(value):
    require(isinstance(value, str) and value.strip())
    return value


def rows(value):
    require(isinstance(value, list) and all(isinstance(row, dict) for row in value))
    return value


def frames(seconds):
    require(type(seconds) in (int, float) and math.isfinite(seconds) and seconds >= 0)
    return round(seconds * RATE)


def words(text):
    """Preserve Unicode marks, negation, apostrophes and numeric punctuation."""
    require(isinstance(text, str))
    text = unicodedata.normalize("NFC", text).casefold().replace("’", "'").replace("−", "-")
    out = []
    for i, char in enumerate(text):
        left = text[i - 1] if i else ""
        right = text[i + 1:i + 2]
        keep = (unicodedata.category(char)[0] in "LMN"
                or char == "'" and left.isalpha() and right.isalpha()
                or char in ".,:/" and left.isdecimal() and right.isdecimal()
                or char in "-+" and right.isdecimal()
                or char == "%" and left.isdecimal()
                or unicodedata.category(char) == "Sc")
        out.append(char if keep else " ")
    return "".join(out).split()


def edits(ref, hyp):
    """Exact word Levenshtein distance using a bit-vector row for long segments."""
    if len(ref) > len(hyp):
        return edits(hyp, ref)
    if not ref:
        return len(hyp)
    positions = {}
    for index, token in enumerate(ref):
        positions[token] = positions.get(token, 0) | (1 << index)
    score = len(ref)
    top = 1 << (score - 1)
    positive, negative = -1, 0
    for token in hyp:
        equal = positions.get(token, 0)
        vertical = equal | negative
        horizontal = (((equal & positive) + positive) ^ positive) | equal
        inc = negative | ~(horizontal | positive)
        dec = positive & horizontal
        score += bool(inc & top) - bool(dec & top)
        inc = (inc << 1) | 1
        negative = inc & vertical
        positive = (dec << 1) | ~(inc | vertical)
    return score


def assignment(weight):
    """Maximum duration one-to-one mapping, square padded with zero-duration speakers."""
    n = len(weight)
    # Hungarian algorithm, minimizing negative overlap. Unobserved pairs remain unmapped.
    u, v, p, way = ([0] * (n + 1) for _ in range(4))
    for i in range(1, n + 1):
        p[0] = i
        j = 0
        minimum = [math.inf] * (n + 1)
        used = set()
        while p[j]:
            used.add(j)
            row = p[j]
            delta = math.inf
            for k in range(1, n + 1):
                if k in used:
                    continue
                cost = -weight[row - 1][k - 1] - u[row] - v[k]
                if cost < minimum[k]:
                    minimum[k], way[k] = cost, j
                if minimum[k] < delta:
                    delta, next_j = minimum[k], k
            for k in range(n + 1):
                if k in used:
                    u[p[k]] += delta
                    v[k] -= delta
                else:
                    minimum[k] -= delta
            j = next_j
        while j:
            p[j] = p[way[j]]
            j = way[j]
    return [(p[j] - 1, j - 1) for j in range(1, n + 1) if weight[p[j] - 1][j - 1] > 0]


def diarization(ref, hyp):
    """Zero collar, including overlap. Durations count multiple simultaneous voices."""
    events = []
    labels = [{}, {}]
    for side, turns in enumerate((ref, hyp)):
        last = {}
        for start, end, speaker in sorted(turns):
            require(start >= last.get(speaker, 0))
            last[speaker] = end
            index = labels[side].setdefault(speaker, len(labels[side]))
            events.extend(((start, 1, side, index), (end, -1, side, index)))
    n = max(map(len, labels))
    require(n <= 128)
    weight = [[0] * n for _ in range(n)]
    active = [set(), set()]
    counts = Counter()
    prev = 0
    for t, change, side, index in sorted(events):
        dt = t - prev
        if dt:
            r, h = map(len, active)
            counts["ref_speaker_frames"] += r * dt
            counts["missed_frames"] += max(0, r - h) * dt
            counts["false_alarm_frames"] += max(0, h - r) * dt
            counts["confused_frames"] += min(r, h) * dt
            for i in active[0]:
                for j in active[1]:
                    weight[i][j] += dt
        (active[side].add if change > 0 else active[side].remove)(index)
        prev = t
    people, clusters = map(list, labels)
    mapping = {}
    for i, j in assignment(weight):
        mapping[clusters[j]] = people[i]
        counts["confused_frames"] -= weight[i][j]
    counts["der_frames"] = counts["missed_frames"] + counts["false_alarm_frames"] + counts["confused_frames"]
    return mapping, counts


def timeline(doc, duration, reference=False):
    require(isinstance(doc, dict) and doc.get("timing") != "unavailable")
    if "duration" in doc:
        require(frames(doc["duration"]) == duration)
    if doc.get("failed") is True:
        require(not reference and not any(doc.get(k) for k in ("segments", "turns", "overlapping_turns", "notes", "review")))
        return [], []
    require("failed" not in doc or doc["failed"] is False)

    def span(row):
        start, end = frames(row["start"]), frames(row["end"])
        require(start < end <= duration and not row.get("private") and not row.get("redacted"))
        return start, end

    turns = [(*span(turn), label(turn["speaker"])) for turn in rows(doc.get("turns", doc.get("overlapping_turns")))]
    segments = []
    for row in rows(doc["segments"]):
        require("[Redacted]" not in row["text"] and row.get("original_text") != "[Redacted]")
        speaker = row.get("speaker")
        if reference or speaker is not None:
            label(speaker)
        tokens = words(row["text"].replace(REVIEW, " "))
        require(not reference or tokens)
        segments.append((*span(row), speaker, tokens))
    if reference:
        # Unknown reference identities cannot be matched by diarization.
        require({row[2] for row in segments} <= {row[2] for row in turns})
    return segments, turns


def aligned_blocks(segments):
    """Union of overlapping intervals across all arms. No text-based matching or invented word times."""
    ordered = sorted(((span, side) for side, spans in enumerate(segments) for span in spans if span[3]),
                     key=lambda item: item[0][:2])
    end = -1
    block = None
    for span, side in ordered:
        if span[0] >= end:
            if block is not None:
                yield block
            block = [[], [], []]
        block[side].append(span)
        end = max(end, span[1])
    if block is not None:
        yield block


def omitted_segments(reference, hypothesis):
    """Count reference spans with no timed, nonempty hypothesis, including gaps inside merged blocks."""
    intervals = sorted((start, end) for start, end, _, tokens in hypothesis if tokens)
    i = omitted = 0
    for start, end, _, _ in sorted(reference, key=lambda row: row[:2]):
        while i < len(intervals) and intervals[i][1] <= start:
            i += 1
        omitted += i == len(intervals) or intervals[i][0] >= end
    return omitted


def score_block(counts, ref, hyp, mapping):
    expected, actual = defaultdict(list), defaultdict(list)
    for _, _, person, tokens in ref:
        expected[person].extend(tokens)
    for _, _, cluster, tokens in hyp:
        actual[mapping.get(cluster)].extend(tokens)
    flat_ref = [token for row in ref for token in row[3]]
    flat_hyp = [token for row in hyp for token in row[3]]
    counts["ref_words"] += len(flat_ref)
    counts["hyp_words"] += len(flat_hyp)
    counts["word_errors"] += edits(flat_ref, flat_hyp)
    counts["speaker_word_errors"] += sum(edits(expected[key], actual[key]) for key in expected.keys() | actual.keys())
    counts["reference_blocks"] += bool(ref)
    counts["matched_blocks"] += bool(ref and hyp)
    counts["extra_blocks"] += bool(hyp and not ref)
    counts["unassigned_words"] += len(actual.get(None, []))


def reviewed_counts(ref, doc, counts):
    """Use independent action/fact annotations. No lexical guessing of tasks or owners."""
    failed = doc.get("failed") is True
    review = doc.get("review", {})
    require(isinstance(review, dict))
    if "actions" in ref:
        expected = rows(ref["actions"])
        require(len({label(a["id"]) for a in expected}) == len(expected))
        actual = [] if failed else rows(review["actions"])
        if "notes" in doc:
            notes = doc["notes"] or {}
            require(len(actual) == sum(a.get("origin") != "user" for a in rows(notes.get("actions", []))))
        for action in actual + expected:
            if action["id"] is not None:
                label(action["id"])
            if action["owner"] is not None:
                label(action["owner"])
        counts["action_reviewed_meetings"] += 1
        for kind in ("action", "owner"):
            def items(actions):
                if kind == "owner":
                    return Counter((a["id"], a["owner"]) for a in actions if a["owner"] is not None)
                return Counter(a["id"] for a in actions)
            gold, predicted = items(expected), items(actual)
            counts[kind + "_tp"] += sum((gold & predicted).values())
            counts[kind + "_fp"] += sum((predicted - gold).values())
            counts[kind + "_fn"] += sum((gold - predicted).values())
    if "facts" in ref:
        facts = rows(ref["facts"])
        require(len({label(f["id"]) for f in facts}) == len(facts))
        statuses = {} if failed else {label(f["id"]): f["status"] for f in rows(review["facts"])}
        require(failed or len(statuses) == len(review["facts"]) == len(facts))
        counts["fact_reviewed_meetings"] += 1
        for fact in facts:
            require(type(fact["critical"]) is bool)
            status = "omitted" if failed else statuses[fact["id"]]
            require(status in {"preserved", "omitted", "contradicted"})
            counts["facts"] += 1
            counts["omitted_facts"] += status == "omitted"
            counts["contradictions"] += status == "contradicted"
            counts["critical_facts"] += fact["critical"]
            counts["critical_omissions"] += fact["critical"] and status == "omitted"


def meeting(row):
    duration = frames(row["duration"])
    require(duration > 0)
    docs = [row[role] for role in ROLES]
    for doc in docs:
        require(isinstance(doc, dict) and doc.get("meeting_id", row["id"]) == row["id"])
    timelines = [timeline(doc, duration, i == 0) for i, doc in enumerate(docs)]
    segments, turns = zip(*timelines)
    result = []
    for i in (1, 2):
        mapping, counts = diarization(turns[0], turns[i])
        counts["ref_segments"] = len(segments[0])
        counts["omitted_segments"] = omitted_segments(segments[0], segments[i])
        counts["duration_frames"] = duration
        counts["failed_meetings"] = docs[i].get("failed") is True
        reviewed_counts(docs[0], docs[i], counts)
        result.append((mapping, counts))
    for ref, left, right in aligned_blocks(segments):
        for (mapping, counts), hyp in zip(result, (left, right)):
            score_block(counts, ref, hyp, mapping)
    return [counts for _, counts in result]


def ratio(n, d):
    return n / d if d else None


def metrics(c):
    out = {
        "aligned_wer": ratio(c["word_errors"], c["ref_words"]),
        "speaker_attributed_wer": ratio(c["speaker_word_errors"], c["ref_words"]),
        "der": ratio(c["der_frames"], c["ref_speaker_frames"]),
        "segment_omission_rate": ratio(c["omitted_segments"], c["ref_segments"]),
        "fact_omission_rate": ratio(c["omitted_facts"], c["facts"]),
        "critical_omission_rate": ratio(c["critical_omissions"], c["critical_facts"]),
        "contradiction_rate": ratio(c["contradictions"], c["facts"]),
    }
    for kind in ("action", "owner"):
        tp, fp, fn = (c[kind + suffix] for suffix in ("_tp", "_fp", "_fn"))
        out[kind + "_precision"] = ratio(tp, tp + fp)
        out[kind + "_recall"] = ratio(tp, tp + fn)
        out[kind + "_f1"] = ratio(2 * tp, 2 * tp + fp + fn)
    return out


def totals(pairs):
    result = [Counter(), Counter()]
    for pair in pairs:
        for dest, counts in zip(result, pair):
            dest.update(counts)
    return result


def summary(counts):
    numeric = {key.removesuffix("_frames") + "_seconds" if key.endswith("_frames") else key:
               value / RATE if key.endswith("_frames") else value for key, value in sorted(counts.items())}
    return {"counts": numeric, "metrics": metrics(counts)}


def score(manifest, draws=2000):
    require(isinstance(manifest, dict) and type(manifest.get("schema")) is int and manifest["schema"] == 1)
    require(type(draws) is int and 100 <= draws <= 20000)
    meetings = rows(manifest["meetings"])
    require(meetings and len({label(row["id"]) for row in meetings}) == len(meetings))
    pairs = [meeting(row) for row in meetings]
    a, b = totals(pairs)
    left_metrics, right_metrics = metrics(a), metrics(b)
    point = {key: right_metrics[key] - value if value is not None and right_metrics[key] is not None else None
             for key, value in left_metrics.items()}
    samples = defaultdict(list)
    if len(pairs) >= 2:
        randomizer = random.Random(173)
        for _ in range(draws):
            left, right = map(metrics, totals(randomizer.choices(pairs, k=len(pairs))))
            for key in point:
                if left[key] is not None and right[key] is not None:
                    samples[key].append(right[key] - left[key])
    deltas = {}
    for key, delta in point.items():
        values = sorted(samples[key])
        n = len(values)
        interval = None
        if n >= draws * 0.95:
            interval = [values[math.floor(0.025 * n)], values[math.ceil(0.975 * n) - 1]]
        deltas[key] = {"difference": delta, "paired_ci95": interval, "valid_draws": n}
    return {"schema": 1, "paired_meetings": len(pairs), "bootstrap_draws": draws if len(pairs) > 1 else 0,
            "baseline": summary(a), "candidate": summary(b), "candidate_minus_baseline": deltas,
            "release_approval": False}


def unique_object(items):
    result = dict(items)
    require(len(result) == len(items))
    return result


class PrivateParser(argparse.ArgumentParser):
    def error(self, message):
        self.exit(2, "Invalid arguments. Use --help for usage.\n")


def main(argv=None):
    parser = PrivateParser(description=__doc__)
    parser.add_argument("manifest", help="Local JSON file or - to read stdin")
    parser.add_argument("--draws", type=int, default=2000)
    args = parser.parse_args(argv)
    try:
        raw = sys.stdin.read() if args.manifest == "-" else Path(args.manifest).read_text(encoding="utf-8")
        print(json.dumps(score(json.loads(raw, object_pairs_hook=unique_object), args.draws), indent=2, allow_nan=False))
    except (OSError, ValueError, TypeError, KeyError, ArithmeticError, RecursionError, AttributeError):
        print("Invalid input. Check the paired meeting schema, review coverage and timeline.", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
