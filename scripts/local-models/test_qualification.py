"""Synthetic harness invariants. Uses only the evaluation dependencies."""

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import score_qualification
from qualification import RATE, STAGES, clips_for, save, select_turns
from score_qualification import by_half, distance, words


class PairedFixtureTests(unittest.TestCase):
    def test_overlapping_and_long_turns_are_never_counted_twice(self):
        clips = clips_for(
            [{"start": 0, "end": 32, "speaker": "a"}, {"start": 31, "end": 40, "speaker": "b"}]
        )
        self.assertEqual([c["speaker"] for c in clips], ["a", "a", "a", "", "b"])
        self.assertEqual(sum(c["end"] - c["start"] for c in clips), 40)
        self.assertTrue(all(0 < c["end"] - c["start"] <= 15 for c in clips))

    def test_half_samples_round_up_and_empty_frames_are_dropped(self):
        clips = clips_for(
            [
                {"start": 0, "end": 0.4 / RATE, "speaker": "x"},
                {"start": 0.5 / RATE, "end": 2.5 / RATE, "speaker": "y"},
            ]
        )
        self.assertEqual(clips, [{"start": 1 / RATE, "end": 3 / RATE, "speaker": "y"}])

    def test_short_probe_does_not_select_or_reorder_other_clips(self):
        clips = [{"start": i * 15, "end": i * 15 + 14} for i in range(40)]
        self.assertEqual(select_turns(clips, True), [clips[i] for i in (6, 18, 26, 38)])
        self.assertEqual(select_turns(clips, False), clips)

    def test_empty_and_invalid_intervals_are_errors(self):
        for turns in [
            [],
            [{"start": -1, "end": 10, "speaker": "a"}],
            [{"start": 4, "end": 620, "speaker": "a"}],
        ]:
            with self.assertRaises(ValueError):
                clips_for(turns)

    def test_stale_or_modified_predictions_cannot_be_scored(self):
        with TemporaryDirectory() as temp, patch.object(score_qualification, "OUT", Path(temp)):
            folder = Path(temp)
            save("errors.json", {"run": "incomplete"}, folder)
            with self.assertRaisesRegex(ValueError, "did not finish"):
                score_qualification.report(False)
            save("errors.json", {}, folder)
            save("completed.json", {label: "incorrect" for label in STAGES}, folder)
            for label in STAGES:
                save(label + ".json", {}, folder)
            with self.assertRaisesRegex(ValueError, "outputs changed"):
                score_qualification.report(False)

    def test_matched_halves_keep_their_own_reference_and_missing_words(self):
        references = [
            {"text": "आज चलो", "english": "go today", "part": "mixed"},
            {"text": "go today", "english": "go today", "part": "english"},
        ]
        clips = [{"start": 10, "end": 14}, {"start": 310, "end": 314}]
        actual = ["go today", "go"]
        translated = by_half(references, clips, actual, True)
        self.assertEqual(translated["mixed"]["wer"], 0)
        self.assertEqual(translated["english"]["wer"], 0.5)
        self.assertEqual(by_half(references, clips, actual, False)["mixed"]["wer"], 1)
        with self.assertRaises(ValueError):
            by_half(references, clips, actual[:1], True)

    def test_normalization_preserves_negation_and_indic_marks(self):
        self.assertEqual(words("नहीं। Monday, FRIDAY!"), "नहीं monday friday")
        self.assertEqual(distance("We haven't decided.", "We have decided.")["substitutions"], 1)
