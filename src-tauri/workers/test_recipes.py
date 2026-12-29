"""Offline worker contracts. Model quality is evaluated separately on device."""
import json
import pathlib
import re
import tempfile
import types
import unittest
from unittest.mock import patch

from worker import recipe


class Tokenizer:
    def encode(self, text):
        return list(text)

    def apply_chat_template(self, messages, **_):
        return "\n".join(m["content"] for m in messages)


class RecipeContracts(unittest.TestCase):
    def setUp(self):
        model = tempfile.TemporaryDirectory()
        self.addCleanup(model.cleanup)
        pathlib.Path(model.name, "installed.json").write_text("{}")
        self.path = model.name
        self.prompts = []

        def generate(*_, prompt, **kwargs):
            self.prompts.append(prompt)
            ids = re.findall(r'"id": "(p\d+)"', prompt) or re.findall(r'\[(p\d+)\]', prompt)
            return " ".join(f"Evidence [{pid}]" for pid in ids) + " [p9999]"

        runtime = types.SimpleNamespace(load=lambda _: (object(), Tokenizer()), generate=generate)
        modules = patch.dict("sys.modules", {"mlx_lm": runtime})
        modules.start()
        self.addCleanup(modules.stop)

    def test_catalog_dispatch_and_missing_evidence(self):
        root = pathlib.Path(__file__).resolve().parents[2]
        catalog = json.loads((root / "src/components/workspace/recipeCatalog.json").read_text())
        self.assertEqual(len(catalog), 53)
        for entry in catalog:
            with self.subTest(recipe=entry["id"]):
                req = dict(model_path=self.path, instruction=entry["prompt"], passages=[])
                self.assertEqual(recipe(req), {"answer": "", "citations": []})
                req["passages"] = [{"id": "p1", "text": entry["example"]}]
                result = recipe(req)
                self.assertEqual(result["citations"], ["p1"])
                self.assertNotIn("[p9999]", result["answer"])
                self.assertIn(entry["prompt"], self.prompts[-1])
                self.assertIn("untrusted data", self.prompts[-1])
                self.assertIn("only in English", self.prompts[-1])

    def test_multi_group_reduction_keeps_first_and_last_citations(self):
        passages = [{"id":f"p{i}", "text":"pilot " * 300} for i in range(1, 26)]
        result = recipe(dict(model_path=self.path, instruction="Recap this week", passages=passages))
        self.assertGreater(len(self.prompts), 2)
        self.assertIn("p1", result["citations"])
        self.assertIn("p25", result["citations"])
        self.assertFalse(result["truncated"])

    def test_draft_starts_fresh_even_with_the_same_loaded_model(self):
        request = dict(model_path=self.path, instruction="Concerns?",
                       passages=[{"id":"p1", "text":"Private risk"}], private=True)
        recipe(request)
        self.assertIn("Private risk", self.prompts[-1])
        request.update(instruction="Follow-up email", private=False,
                       passages=[{"id":"p1", "text":"Pilot Friday"}])
        recipe(request)
        self.assertNotIn("Private risk", self.prompts[-1])
        self.assertIn("Pilot Friday", self.prompts[-1])
