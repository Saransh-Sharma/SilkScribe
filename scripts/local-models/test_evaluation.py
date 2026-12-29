import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from evaluate import evaluate, numeric_errors, score, sha256
from note_review import review_template


class EvaluationTests(unittest.TestCase):
    def test_word_errors_and_timing_use_only_real_matched_word_boundaries(self):
        result = score(
            {
                "text": "hello brave world",
                "words": [
                    {"text": "hello", "start": 0, "end": 1},
                    {"text": "brave", "start": 1, "end": 2},
                    {"text": "world", "start": 2, "end": 3},
                ],
            },
            {
                "result": {
                    "segments": [
                        {"text": "hello", "start": 0.1, "end": 1.1},
                        {"text": "world", "start": 2.1, "end": 3.1},
                    ]
                }
            },
            4,
        )
        self.assertAlmostEqual(result["transcription"]["wer"], 1 / 3)
        self.assertEqual(result["timing"]["matched_words"], 2)
        self.assertAlmostEqual(result["timing"]["boundary_mae_seconds"], 0.1)

    def test_diarization_maps_speakers_globally_and_scores_overlap(self):
        reference = {
            "turns": [
                {"start": 0, "end": 3, "speaker": "Alice"},
                {"start": 1, "end": 2, "speaker": "Bob"},
            ]
        }
        perfect = {
            "result": {
                "turns": [
                    {"start": 0, "end": 3, "speaker": "speaker-9"},
                    {"start": 1, "end": 2, "speaker": "speaker-2"},
                ]
            }
        }
        self.assertEqual(score(reference, perfect, 3)["diarization"]["diarization error rate"], 0)
        missing_overlap = {"result": {"turns": perfect["result"]["turns"][:1]}}
        self.assertAlmostEqual(
            score(reference, missing_overlap, 3)["diarization"]["diarization error rate"], 0.25
        )

    def test_phrase_timestamps_are_not_expanded_to_words(self):
        result = score(
            {"words": [{"text": "hello", "start": 0, "end": 1}]},
            {"segments": [{"text": "hello world", "start": 0, "end": 2}]},
            2,
        )
        self.assertFalse(result["timing"]["available"])

    def test_citations_are_not_treated_as_proof_of_factuality(self):
        reference = {"segments": [{"id": "s0", "text": "A meeting happened."}]}
        prediction = {
            "notes": {
                "summary": [{"text": "Invented claim", "sources": ["s0"]}],
                "decisions": [],
                "actions": [],
            }
        }
        result = score(reference, prediction, 0)
        self.assertEqual(result["notes"]["invalid_source_references"], 0)
        self.assertIsNone(result["notes"]["human_supported_fraction"])
        review = review_template(reference, prediction["notes"])
        review["claims"][0]["judgments"]["text"] = "unsupported"
        reviewed = score(reference, prediction, 0, review)
        self.assertEqual(reviewed["notes"]["human_supported_fraction"], 0)
        with self.assertRaises(ValueError):
            score(reference, prediction, 0, [])

    def test_failed_and_fallback_outputs_are_not_scored(self):
        with self.assertRaises(ValueError):
            score({}, {"error": "worker crashed"}, 1)
        with self.assertRaises(ValueError):
            score({}, {"result": {"fallback": "large"}}, 1)

    def test_empty_reviews_stale_refs_and_missing_owner_are_not_measured(self):
        reference = {
            "segments": [{"id": "s0", "text": "Rishi will send slides."}],
            "facts": [{"id": "slides", "text": "Rishi sends slides Thursday", "critical": True}],
        }
        prediction = {
            "notes": {
                "actions": [
                    {"text": "Send slides", "owner": "Rishi", "due": "Thursday", "sources": ["s0"]}
                ]
            }
        }
        review = review_template(reference, prediction["notes"])
        claim = review["claims"][0]
        claim["judgments"]["text"] = "supported"
        review["facts"][0].update(status="covered", claim_ids=[claim["id"]])
        with self.assertRaisesRegex(ValueError, "owner"):
            score(reference, prediction, 0, review)
        claim["judgments"].update(owner="supported", due="supported")
        self.assertTrue(score(reference, prediction, 0, review)["notes"]["review_checks_passed"])
        review["facts"][0].update(status="omitted", claim_ids=[])
        output = score(reference, prediction, 0, review)["notes"]
        self.assertEqual(output["critical_omissions"], 1)
        self.assertFalse(output["review_checks_passed"])
        review["facts"].clear()
        with self.assertRaisesRegex(ValueError, "every"):
            score(reference, prediction, 0, review)
        prediction["notes"]["actions"][0]["owner"] = "Someone else"
        with self.assertRaisesRegex(ValueError, "Stale"):
            score(reference, prediction, 0, review)
        with self.assertRaisesRegex(ValueError, "nonempty"):
            score(reference, {"summary": []}, 0, review_template(reference, {"summary": []}))

    def test_template_sections_user_origin_and_script_are_counted(self):
        prediction = {
            "notes": {
                "summary": [{"origin": "user", "text": "Fake private note"}],
                "sections": [{"id": "outcomes", "items": [{"text": "मंजूर", "sources": ["private"]}]}],
            }
        }
        reference = {"segments": [{"id": "private", "private": True}], "private_notes": ["मंजूर"]}
        notes = score(reference, prediction, 0)["notes"]
        self.assertEqual(notes["items"], 2)
        self.assertEqual(notes["invalid_source_references"], 1)
        self.assertEqual(notes["unverified_user_items"], 1)
        self.assertEqual(notes["devanagari_items"], 1)
        self.assertEqual(notes["possible_private_reuse"], 1)
        with self.assertRaises(ValueError):
            score(reference, prediction, 0, [])

    def test_recording_wide_mapping_catches_wrong_speaker_despite_correct_words(self):
        turns = [{"speaker": "a", "start": 0, "end": 1}, {"speaker": "b", "start": 1, "end": 2}]
        words = [dict(turn, text=text) for turn, text in zip(turns, ["yes", "no"])]
        reference = {"turns": turns, "speaker_words": words, "text": "yes no"}
        prediction = {
            "turns": turns,
            "segments": [dict(words[0], speaker="b"), dict(words[1], speaker="a")],
        }
        result = score(reference, prediction, 2)
        self.assertEqual(result["speaker_attributed"]["wer"], 1)
        self.assertEqual(result["transcription"]["wer"], 0)
        prediction["segments"][0]["speaker"] = None
        self.assertEqual(score(reference, prediction, 2)["speaker_attributed"]["unmapped_words"], 1)

    def test_reject_bad_durations_duplicate_turns_and_missing_outputs(self):
        row = {"text": "word", "start": 0, "end": 1, "speaker": "a"}
        for invalid in (None, "", 0, " "):
            with self.assertRaises(ValueError):
                score({"turns": [row]}, {"turns": [dict(row, speaker=invalid)]}, 1)
        with self.assertRaises(ValueError):
            score({"turns": [row, row]}, {"turns": [row]}, 1)
        for invalid in [float("nan"), False, -1, 2]:
            with self.assertRaises(ValueError):
                score({"words": [row]}, {"segments": [dict(row, end=invalid)]}, 1)
        with self.assertRaises(ValueError):
            score({"text": "word"}, {"metrics": {"elapsed_seconds": 0}}, 1)

    def test_numeric_sequence_detects_changes_to_dates_money_and_units(self):
        for original, changed in [
            ("₹-5.50", "₹5.50"),
            ("4.2 kg", "4.2 g"),
            ("5/12", "5:12"),
            ("5%", "5"),
            ("10 20", "20 10"),
            ("3:30 pm", "3:30 am"),
        ]:
            with self.subTest(original=original):
                self.assertFalse(numeric_errors(original, changed)["sequence_matches"])
        self.assertTrue(numeric_errors("₹ 100, 50 kg", "₹100, 50kg")["sequence_matches"])

    def test_annotated_benchmark_requires_artifact_roles_and_hashes(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            case = {
                "id": "test",
                "model_revision": "sha",
                "duration_seconds": 1,
                "scenario": "rapid-switch",
                "annotation_method": "manual",
                "consent": "synthetic",
                "acceleration": "cpu",
                "artifacts": [],
            }
            for key, content in (
                ("reference", {"text": "yes"}),
                ("prediction", {"segments": [{"text": "yes"}]}),
            ):
                (root / key).write_text(json.dumps(content))
                case[key] = key
                case[key + "_sha256"] = sha256(root / key)
            manifest = {
                "kind": "annotated-benchmark",
                "hardware": {"machine": "test", "memory_bytes": 1000},
                "cases": [case],
            }
            path = root / "manifest.json"
            path.write_text(json.dumps(manifest))
            with self.assertRaisesRegex(ValueError, "roles"):
                evaluate(path)
            for role in ("audio", "runtime", "configuration", "model"):
                (root / role).write_text(role)
                case["artifacts"].append({"path": role, "role": role, "sha256": sha256(root / role)})
            path.write_text(json.dumps(manifest))
            self.assertTrue(evaluate(path)["cases"][0]["artifacts_verified"])
            (root / "prediction").write_text("{}")
            with self.assertRaisesRegex(ValueError, "stale"):
                evaluate(path)


if __name__ == "__main__":
    unittest.main()
