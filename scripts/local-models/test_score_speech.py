import csv
import json
import unittest
from pathlib import Path

from score_speech import score


def take(**changes):
    return dict({
        "arm": "baseline", "workflow": "dictation", "temperature": "warm", "language": "mixed",
        "scenario": "whisper", "outcome": "correct", "case": 5, "speaker": 1, "repeat": 1,
        "duration_ms": 3300, "elapsed_ms": 550, "expected_terms": 2, "matched_terms": 2,
    }, **changes)


class ScorecardTests(unittest.TestCase):
    def test_twelve_distinct_prompts(self):
        with Path(__file__).with_name("speech-fixture.tsv").open() as f:
            cases = list(csv.DictReader(f, delimiter="\t"))
        self.assertEqual({int(r["case"]) for r in cases}, set(range(1, 13)))
        self.assertTrue(all(all(r.values()) for r in cases))

    def test_correct_timing_and_coverage_have_separate_denominators(self):
        result = score([
            take(), take(arm="candidate", elapsed_ms=420),
            take(repeat=2), take(repeat=2, arm="candidate", outcome="missed", matched_terms=0),
            take(repeat=3, arm="candidate", outcome="timeout", matched_terms=0),
            take(repeat=4, arm="candidate", outcome="cancelled"),
            take(repeat=5, arm="candidate", outcome="redacted"),
            take(repeat=6, arm="candidate", outcome="private"),
            take(repeat=7, arm="candidate", elapsed_ms=1000),
        ])
        self.assertFalse(result["release_approval"])
        group = result["groups"][0]
        self.assertEqual(group["paired"], 2)
        self.assertEqual(group["regressions"], 1)
        self.assertEqual(group["speaker_median_delta_ms"], {1: -130})
        candidate = group["candidate"]
        self.assertEqual(candidate["attempts"], 7)
        self.assertEqual(candidate["eligible"], 4)
        self.assertEqual(candidate["on_time_rate"], .25)
        self.assertEqual(candidate["spelling_recall"], .5)
        self.assertEqual(candidate["p95_ms"], 1000)
        self.assertEqual(candidate["median_ms"], 710)

    def test_noise_and_meetings_are_separate(self):
        control = take(scenario="fan", language="none", outcome="false_insertion", duration_ms=3600000)
        rows = [control, take(workflow="stop", outcome="failed"), take(workflow="import", elapsed_ms=59000)]
        groups = {r["workflow"]: r["baseline"] for r in score(rows)["groups"]}
        self.assertEqual(groups["dictation"]["false_insertions_per_hour"], 1)
        self.assertIsNone(groups["stop"]["median_ms"])
        self.assertEqual(groups["stop"]["on_time_rate"], 0)
        self.assertEqual(groups["import"]["trials_ms"], [59000])

    def test_reviewed_facts_are_not_wer(self):
        row = take(outcome="incorrect", expected_facts=5, changed_facts=1,
                   preserved_facts=2, unsupported_claims=1, first_lost=1)
        group = score([row])["groups"][0]["baseline"]
        self.assertEqual(group["omitted_facts"], 2)
        self.assertIsNone(group["wer"])
        self.assertEqual(group["first_lost"], 1)

    def test_no_content_or_non_comparable_repeats(self):
        private = "fictional-private-phrase"
        for rows in [
            [take(text=private)], [take(speaker=private)], [take(scenario=private)],
            [take(), take()], [take(expected_terms=1)], [take(elapsed_ms=-1)],
            [take(), take(arm="candidate", duration_ms=3301)],
        ]:
            with self.assertRaises(ValueError) as error:
                score(rows)
            self.assertNotIn(private, str(error.exception))
        self.assertNotIn(private, json.dumps(score([take()])))
