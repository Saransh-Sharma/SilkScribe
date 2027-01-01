"""Fictional, offline tests. No audio, private exports or model access."""
import contextlib
import copy
import io
import itertools
import json
import random
import unittest
from pathlib import Path
from unittest.mock import patch

import meeting_scorecard as scorecard


def example():
    return json.loads(Path(__file__).with_name("example.json").read_text())


class ScorecardTests(unittest.TestCase):
    def test_example_includes_failures_and_aligns_split_spans(self):
        report = scorecard.score(example(), 200)
        baseline, candidate = report["baseline"], report["candidate"]
        self.assertEqual(report["paired_meetings"], 2)
        self.assertEqual(baseline["counts"]["failed_meetings"], 1)
        self.assertEqual(baseline["metrics"]["aligned_wer"], 4 / 10)
        self.assertEqual(baseline["counts"]["missed_seconds"], 2)
        self.assertEqual(baseline["counts"]["confused_seconds"], 3)
        self.assertEqual(baseline["counts"]["false_alarm_seconds"], 2)
        self.assertEqual(baseline["metrics"]["der"], 7 / 8)
        self.assertEqual(baseline["metrics"]["action_f1"], 2 / 3)
        self.assertEqual(baseline["metrics"]["owner_f1"], 0)
        self.assertEqual(baseline["metrics"]["critical_omission_rate"], 0.5)
        self.assertEqual(baseline["counts"]["contradictions"], 1)
        self.assertEqual(candidate["metrics"]["aligned_wer"], 0.1)
        self.assertEqual(candidate["metrics"]["speaker_attributed_wer"], 0.1)
        self.assertEqual(candidate["metrics"]["der"], 0)
        self.assertEqual(candidate["metrics"]["owner_f1"], 1)
        delta = report["candidate_minus_baseline"]["aligned_wer"]
        self.assertAlmostEqual(delta["difference"], -0.3)
        self.assertEqual(delta["valid_draws"], 200)
        self.assertAlmostEqual(delta["paired_ci95"][0], -2 / 3)
        self.assertAlmostEqual(delta["paired_ci95"][1], -1 / 7)
        self.assertEqual(report, scorecard.score(example(), 200))

    def test_timing_gaps_are_not_erased_by_identical_words(self):
        data = example()
        del data["meetings"][0]
        arm = data["meetings"][0]["candidate"]
        arm["segments"][0].update(start=0, end=1, text="Check again tomorrow.")
        result = scorecard.score(data)
        self.assertEqual(result["candidate"]["metrics"]["aligned_wer"], 2)
        self.assertEqual(result["candidate"]["counts"]["omitted_segments"], 1)
        self.assertEqual(result["candidate"]["counts"]["extra_blocks"], 1)
        self.assertIsNone(result["candidate_minus_baseline"]["der"]["paired_ci95"])
        arm["segments"][0].update(start=1, end=3, text=scorecard.REVIEW)
        report = scorecard.score(data)
        self.assertEqual(report["candidate"]["metrics"]["aligned_wer"], 1)
        self.assertEqual(report["candidate"]["counts"]["omitted_segments"], 1)

    def test_wording_and_assigned_speaker_mistakes_are_separate(self):
        data = example()
        data["meetings"].pop()
        arm = data["meetings"][0]["candidate"]
        arm["segments"][0]["speaker"] = None
        result = scorecard.score(data)["candidate"]
        self.assertEqual(result["metrics"]["aligned_wer"], 0)
        self.assertEqual(result["metrics"]["der"], 0)
        self.assertEqual(result["metrics"]["speaker_attributed_wer"], 2 / 7)
        self.assertEqual(result["counts"]["unassigned_words"], 1)

    def test_overlap_zero_collar_and_recording_wide_permutation(self):
        ref = [(0, 10, "a"), (5, 15, "b")]
        hyp = [(0, 10, "y"), (5, 15, "x")]
        mapping, counts = scorecard.diarization(ref, hyp)
        self.assertEqual(mapping, {"y": "a", "x": "b"})
        self.assertEqual(counts["ref_speaker_frames"], 20)
        self.assertEqual(counts["der_frames"], 0)
        _, counts = scorecard.diarization(ref, [(0, 8, "x"), (11, 18, "x")])
        self.assertEqual(counts["missed_frames"], 8)
        self.assertEqual(counts["confused_frames"], 4)
        self.assertEqual(counts["false_alarm_frames"], 3)

    def test_duplicate_actions_and_invented_owner_are_false_positives(self):
        data = example()
        data["meetings"].pop()
        arm = data["meetings"][0]["candidate"]
        arm["review"]["actions"].extend([{"id": "a", "owner": "one"}, {"id": None, "owner": "other"}])
        metrics = scorecard.score(data)["candidate"]["metrics"]
        self.assertEqual(metrics["action_f1"], 0.5)
        self.assertEqual(metrics["owner_f1"], 0.5)

    def test_missing_denominators_do_not_become_perfect_scores(self):
        empty = {"segments": [], "turns": []}
        data = {"schema": 1, "meetings": [
            {"id": "one", "duration": 1, "reference": empty, "baseline": empty, "candidate": empty}]}
        report = scorecard.score(data)
        self.assertTrue(all(value is None for value in report["candidate"]["metrics"].values()))

    def test_strict_pairing_and_complete_independent_reviews(self):
        for change in (
            lambda row: row.pop("candidate"),
            lambda row: row["candidate"].update(meeting_id="wrong"),
            lambda row: row["candidate"].update(duration=2),
            lambda row: row["candidate"].update(timing="unavailable"),
            lambda row: row["candidate"]["segments"][0].update(start=float("nan")),
            lambda row: row["candidate"]["segments"][0].update(private=True),
            lambda row: row["candidate"]["segments"][0].update(text="[Redacted]"),
            lambda row: row["candidate"]["review"].pop("actions"),
            lambda row: row["candidate"].update(notes={"actions": []}),
            lambda row: row["candidate"]["review"].update(facts=[]),
            lambda row: row["reference"]["turns"].append(row["reference"]["turns"][0]),
        ):
            data = example()
            change(data["meetings"][0])
            with self.assertRaises((KeyError, ValueError)):
                scorecard.score(data, 100)
        data = example()
        data["meetings"].append(copy.deepcopy(data["meetings"][0]))
        with self.assertRaises(ValueError):
            scorecard.score(data, 100)

    def test_report_and_failure_never_echo_source_values(self):
        data = example()
        secret = "DoNotEchoThis"
        for row in data["meetings"]:
            row["id"] += secret
            row["candidate"]["title"] = "https://example.org/" + secret
            row["candidate"]["segments"][0].update(speaker=secret, text=secret)
            row["candidate"]["review"]["actions"][0]["owner"] = secret
        for expected in (0, 2):
            stdout, stderr = io.StringIO(), io.StringIO()
            with patch("sys.stdin", io.StringIO(json.dumps(data))), contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                self.assertEqual(scorecard.main(["-", "--draws", "100"]), expected)
            for value in (secret, "example.org", "estimate", "fictional"):
                self.assertNotIn(value, stdout.getvalue() + stderr.getvalue())
            data["meetings"][0]["candidate"]["review"]["facts"][0]["id"] = secret

    def test_hungarian_and_edits_against_small_exhaustive_oracles(self):
        rng = random.Random(47)
        for n in range(1, 7):
            for _ in range(12):
                matrix = [[rng.randrange(8) for _ in range(n)] for _ in range(n)]
                optimum = max(sum(matrix[i][j] for i, j in enumerate(p)) for p in itertools.permutations(range(n)))
                self.assertEqual(sum(matrix[i][j] for i, j in scorecard.assignment(matrix)), optimum)
                left, right = ([rng.randrange(6) for _ in range(rng.randrange(20))] for _ in range(2))
                previous = list(range(len(left) + 1))
                for j, y in enumerate(right):
                    row = [j + 1]
                    for i, x in enumerate(left):
                        row.append(min(previous[i] + (x != y), previous[i + 1] + 1, row[-1] + 1))
                    previous = row
                self.assertEqual(previous[-1], scorecard.edits(left, right))

    def test_english_and_hinglish_normalization_preserves_amounts(self):
        self.assertEqual(scorecard.words("DON’T, कल 12:30 ₹1,200.50 at −3%."), ["don't", "कल", "12:30", "₹1,200.50", "at", "-3%"])


if __name__ == "__main__":
    unittest.main()
