"""Synthetic harness invariants. Uses only the evaluation dependencies."""

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import score_qualification
from qualification import RATE, STAGES, clips_for, save, select_turns, note_segments, read, reviewed_lines
from score_qualification import by_half, distance, words


class PairedFixtureTests(unittest.TestCase):
    def test_evidence_matches_rust_and_withheld_lines_count_as_misses(self):
        cases = read(Path(__file__).with_name("evidence-fixture.json"))
        clips = [dict(c, speaker="a") for c in cases]
        lines = [c["text"] for c in cases]
        eligible = [f"turn-{i}" for i, c in enumerate(cases) if c["eligible"]]
        self.assertEqual([s["id"] for s in note_segments(clips, lines)], eligible)
        self.assertEqual(reviewed_lines(clips, {"lines": lines}), [lines[0]] + [""] * 7)
        for flag in ("unclear_indices", "truncated_indices"):
            self.assertFalse(any(reviewed_lines(clips, {"lines": lines}, {flag: [0]})))
            with self.assertRaises(ValueError):
                reviewed_lines(clips, {"lines": lines, flag: [-1]})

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

    def test_signed_quantities_and_time_separators_are_preserved(self):
        self.assertGreater(distance("-300", "300")["wer"], 0)
        self.assertGreater(distance("5/12", "5:12")["wer"], 0)

    def test_clip_boundaries_trim_diagnostic_and_language_windows_before_asr(self):
        clips = [{"start": 299.8, "end": 300.2, "speaker": "a"}]
        self.assertEqual(
            select_turns(clips, False), [dict(clips[0], end=300), dict(clips[0], start=300)]
        )
        with self.assertRaisesRegex(ValueError, "before inference"):
            by_half([], clips, ["hello"], False)
        self.assertEqual(select_turns([{"start": 89, "end": 91}], True), [{"start": 90, "end": 91}])

    def test_silence_bridge_checks_partial_blocks_interruption_and_cap(self):
        import wave

        turns = [{"start": 0, "end": 1, "speaker": "a"}, {"start": 1.45, "end": 2, "speaker": "a"}]
        with TemporaryDirectory() as temp:
            path = Path(temp) / "audio.wav"

            def write(final):
                with wave.open(str(path), "wb") as f:
                    f.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
                    f.writeframes(bytes(2 * (int(1.45 * RATE) - 1)) + final)

            write(b"\0\0")
            self.assertEqual(len(clips_for(turns, path)), 1)
            self.assertEqual(len(clips_for(turns, path, gap_ms=449)), 2)
            self.assertEqual(len(clips_for([turns[0], dict(turns[1], end=15.1)], path)), 2)
            interrupt = {"start": 1.21, "end": 1.22, "speaker": "b"}
            self.assertEqual(len(clips_for([turns[0], interrupt, turns[1]], path)), 3)
            write(b"\xff\x7f")
            self.assertEqual(len(clips_for(turns, path)), 2)

    def test_rust_plan_requires_exact_audio_turns_and_disjoint_samples(self):
        from qualification_plan import validate_export

        plan = {
            "audio_sha256": "a",
            "turns_sha256": "t",
            "clips": [{"start": 0, "end": 15, "speaker": ""}],
        }
        self.assertEqual(validate_export(plan, "a", "t"), plan["clips"])
        for audio, turns in [("z", "t"), ("a", "z")]:
            with self.assertRaises(ValueError):
                validate_export(plan, audio, turns)
        for start, end in [(14, 15), (15, 31), (15.000001, 16)]:
            with self.assertRaises(ValueError):
                validate_export(
                    dict(plan, clips=[*plan["clips"], {"start": start, "end": end, "speaker": "a"}]),
                    "a",
                    "t",
                )


class WorkerPipelineTests(unittest.TestCase):
    """Real file I/O, planner, provenance and scorer, with lightweight worker stubs."""

    def setUp(self):
        import wave
        from types import SimpleNamespace

        import qualification as q

        self.q = q
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = self.root = Path(temp.name)
        self.calls = []
        self.pressure = 1
        self.options = SimpleNamespace(
            synthesize=False,
            models=["flex"],
            diagnostic=False,
            run_id=None,
            preset="fast128",
            compute_units="all",
            plan_json=None,
            cached_flex=True,
            gap_ms=450,
            silence_db=-45,
            diarize_only=False,
            resume=False,
        )
        resource = root / "src-tauri/resources"
        for _, binary in q.PACKS.values():
            path = resource / "local-runtime" / binary / binary
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(binary)
        (resource / "local-models.json").write_text("[]")
        pairs = [
            line.split("\t")
            for line in Path(__file__).with_name("qualification-fixture.tsv").read_text().splitlines()
        ]
        self.refs = [
            {
                "start": i * 15 + 1,
                "end": i * 15 + 14,
                "speaker": ("Lekha", "Rishi")[i % 2],
                "text": pairs[i % 20][i // 20],
                "english": pairs[i % 20][1],
                "part": ("mixed", "english")[i // 20],
            }
            for i in range(40)
        ]
        save("reference.json", self.refs, root)
        with wave.open(str(root / "meeting.wav"), "wb") as wav:
            wav.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
            for _ in range(10):
                wav.writeframesraw(bytes(2 * RATE * 60))
        for context in (
            patch.object(q, "ROOT", root),
            patch.object(q, "OUT", root),
            patch.object(score_qualification, "OUT", root),
            patch.object(q, "check_pack", return_value="revision"),
            patch.object(q, "measured", self.measured),
            patch.object(q.subprocess, "run"),
            patch.object(q.subprocess, "check_output", return_value="123"),
            patch.object(q.platform, "mac_ver", return_value=("test", None, None)),
        ):
            context.start()
            self.addCleanup(context.stop)

    def measured(self, label, command, request, folder):
        self.calls.append(label)
        save(
            label + ".metrics.json",
            {
                "exit_code": 0,
                "elapsed_seconds": 2.0,
                "before": {"pressure": 1},
                "during": [{"pressure": self.pressure}],
                "after": {"pressure": 1},
            },
            folder,
        )
        if label == "nemotron":
            result = {
                "turns": [{key: r[key] for key in ("start", "end", "speaker")} for r in self.refs],
                "preset": "fast128",
                "compute_units": "all",
            }
        elif label in self.q.MODELS:
            if label == "flex":
                self.assertTrue(request["require_cached"])
            self.selected = [self.refs[int(c["start"] // 15)] for c in request["clips"]]
            result = {"lines": [r["text"] for r in self.selected]}
            if label == "flex":
                result.update(decoder="cached", fallback=False)
        elif label.endswith("-mt"):
            result = {"lines": [r["english"] for r in self.selected]}
        else:
            self.assertNotIn("section", request)
            result = {
                "summary": [],
                "decisions": [{"text": "Internal demo on Friday", "sources": ["turn-8"]}],
                "actions": [
                    {"text": "Create ticket", "owner": "Rishi", "due": "today", "sources": ["turn-15"]}
                ],
            }
        return {"protocol": 1, "result": result}

    def test_resume_reverifies_outputs_metrics_and_dependencies(self):
        self.q.run_all(self.options)
        results = score_qualification.report(False)
        self.assertEqual(results["timing"]["flex"]["fresh_worker_seconds"], 8)
        self.assertEqual(results["notes"]["flex"]["items"], 2)
        self.assertEqual(results["notes"]["flex"]["gold_facts"], 7)
        self.assertEqual(results["scores"]["flex"]["mixed"]["speaker_attributed"]["wer"], 0)
        self.options.resume = True
        self.calls.clear()
        self.q.run_all(self.options)
        self.assertEqual(self.calls, [])
        self.assertIsNone(score_qualification.report(False)["timing"]["flex"]["fresh_worker_seconds"])
        for file, rerun in [
            ("flex.metrics.json", ["flex", "flex-mt", "flex-notes"]),
            ("flex-mt.json", ["flex-mt", "flex-notes"]),
            ("nemotron.stage.json", ["nemotron", "flex", "flex-mt", "flex-notes"]),
        ]:
            with self.subTest(file=file):
                self.calls.clear()
                save(file, {}, self.root)
                with self.assertRaises(ValueError):
                    score_qualification.report(False)
                self.q.run_all(self.options)
                self.assertEqual(self.calls, rerun)
        self.calls.clear()
        self.options.gap_ms = 0
        self.q.run_all(self.options)
        self.assertEqual(self.calls, ["flex", "flex-mt", "flex-notes"])
        (self.root / "meeting.wav").write_bytes(b"changed")
        with self.assertRaisesRegex(ValueError, "audio"):
            score_qualification.report(False)

    def test_pressure_and_incompatible_worker_exclude_speedups(self):
        self.pressure = 2
        self.q.run_all(self.options)
        self.assertIsNone(score_qualification.report(False)["timing"]["flex"]["fresh_worker_seconds"])
        self.options.compute_units = "cpuAndGPU"
        with self.assertRaisesRegex(ValueError, "configuration"):
            self.q.run_all(self.options)
        with self.assertRaisesRegex(ValueError, "did not finish"):
            score_qualification.report(False)

    def test_diarization_only_export_and_isolated_fixture(self):
        from evaluate import sha256

        self.options.run_id = "rust"
        self.options.diarize_only = True
        self.q.run_all(self.options)
        folder = self.root / "runs/rust"
        self.assertEqual(self.calls, ["nemotron"])
        with self.assertRaisesRegex(ValueError, "did not finish"):
            score_qualification.report(False, "rust")
        turns = self.q.read(folder / "nemotron.json")["response"]["result"]["turns"]
        save(
            "production-clips.json",
            {
                "clips": turns,
                "audio_sha256": sha256(folder / "meeting.wav"),
                "turns_sha256": sha256(folder / "nemotron.json"),
            },
            folder,
        )
        self.options.diarize_only = False
        self.options.resume = True
        self.options.plan_json = folder / "production-clips.json"
        self.q.run_all(self.options)
        (self.root / "reference.json").unlink()
        report = score_qualification.report(False, "rust")
        self.assertEqual(report["provenance"]["plan"]["kind"], "exported")
        self.assertIsNone(report["timing"]["flex"]["fresh_worker_seconds"])
        self.assertEqual(self.calls, ["nemotron", "flex", "flex-mt", "flex-notes"])

    def test_every_engine_has_full_notes_and_four_slot_diagnostic_stays_partial(self):
        self.options.diagnostic = True
        self.options.models = list(self.q.MODELS)
        self.q.run_all(self.options)
        result = score_qualification.report(True)
        self.assertEqual(self.calls, list(self.q.STAGES))
        self.assertEqual(result["clips"], 4)
        for model in self.q.MODELS:
            self.assertEqual(result["notes"][model]["gold_facts"], 4)
            self.assertEqual(result["notes"][model]["items"], 2)
            self.assertIsNone(result["timing"][model]["fresh_worker_seconds"])
            self.assertEqual(result["scores"][model + "-mt"]["english"]["wer"], 0)

    def test_cached_request_rejects_legacy_and_silent_fallback(self):
        for metadata in (
            {},
            {"decoder": "legacy", "fallback": False},
            {"decoder": "cached", "fallback": True},
        ):
            with (
                self.subTest(metadata=metadata),
                patch.object(self.q, "measured", return_value={"protocol": 1, "result": metadata}),
            ):
                with self.assertRaisesRegex(ValueError, "decoder|fell back"):
                    self.q.execute_stage(
                        self.root,
                        "flex",
                        None,
                        {"task": "flex", "require_cached": True},
                        {},
                        None,
                        "trial",
                        False,
                    )
                self.assertFalse((self.root / "flex.stage.json").exists())
