import { test, expect } from "bun:test";
import {
  installPlan,
  notesChoice,
  hasFlex,
  localPreset,
  combineTransfer,
} from "../../src/components/workspace/setupPlan";
import type { ModelPack } from "../../src/bindings";
const pack = (id: string, installed = false) =>
  ({
    id,
    installed,
    artifacts: [{ bytes: 100 }],
    staged_bytes: 10,
  }) as ModelPack;
test("Flex includes caching once and still works with an older installation", () => {
  const flex = pack("indic-flex"),
    cache = pack("indic-flex-kv");
  expect(installPlan(flex, [flex, cache])).toEqual([flex, cache]);
  expect(installPlan(flex, [flex, pack(cache.id, true)])).toEqual([flex]);
  expect(hasFlex([flex.id, "nemotron-3", "indic-mt"])).toBe(true);
  expect(hasFlex([flex.id, cache.id])).toBe(false);
});
test("model progress includes the runtime total and staged decoder", () => {
  const result = combineTransfer([pack("indic-flex"), pack("indic-flex-kv")], {
    id: "indic-flex",
    total: 130,
    downloaded: 80,
    phase: "engine",
  });
  expect(result.total).toBe(230);
  expect(result.downloaded).toBe(90);
});
test("notes favor installed models and respect explicit overrides", () => {
  expect(notesChoice(["qwen3.5-2b"])).toBe("qwen3.5-2b");
  expect(notesChoice(["qwen3.5-9b"])).toBe("qwen3.5-9b");
  expect(notesChoice(["qwen3.5-2b"], "qwen3.5-9b")).toBe("qwen3.5-9b");
});

test("fresh Mac recommendations use installed bilingual paths before setup", () => {
  const previous = {
    model: "qwen3-asr",
    language: "auto",
    speakers: false,
    notes_model: null,
  };
  const mac = { bilingualDictation: true, offersFlex: true };
  expect(localPreset(previous, [], mac).model).toBe("native");
  expect(
    localPreset(previous, ["indic-flex", "indic-mt", "nemotron-3"], mac),
  ).toMatchObject({
    model: "indic-flex",
    speakers: true,
    language: "hi",
  });
  expect(
    localPreset(previous, [], { ...mac, bilingualDictation: false }).model,
  ).toBe("indic-flex");
  expect(
    localPreset(previous, [], { bilingualDictation: false, offersFlex: false }),
  ).toBe(previous);
  expect(localPreset(previous, [])).toBe(previous);
});

import {
  availableModels,
  readyBackups,
  mixedPacks,
} from "../../src/components/workspace/setupPlan";
import { parakeet } from "../../src/components/workspace/meetingModels";
const base = {
  model: "qwen3-asr",
  language: "auto",
  speakers: false,
  notes_model: null,
};
const mac = { bilingualDictation: false, offersFlex: true, offersTrelis: true };
test("Mac selects complete installed mixed routes before recommendations", () => {
  const packs = [
    "trelis",
    "maya",
    "indic-flex",
    "indic-mt",
    "nemotron-3-offline",
    parakeet,
  ];
  expect(localPreset(base, packs, mac)).toMatchObject({
    model: "trelis",
    language: "hi",
    speakers: true,
    speaker_model: "nemotron-3-offline",
  });
  expect(localPreset(base, packs.slice(1), mac).model).toBe("maya");
  expect(localPreset(base, packs.slice(2), mac).model).toBe("indic-flex");
  expect(localPreset(base, ["trelis", "indic-mt", parakeet], mac).model).toBe(
    parakeet,
  );
  expect(localPreset(base, [], mac).model).toBe("trelis");
  expect(availableModels(["trelis", "nemotron-3"], "mixed").models).toEqual([]);
  expect(mixedPacks("indic-flex", "nemotron-3-offline")).toEqual([
    "indic-flex",
    "indic-flex-kv",
    "nemotron-3-offline",
    "indic-mt",
  ]);
});
test("English backup requires the aligner and never changes a different language", () => {
  const ids = [parakeet, "qwen3-asr"];
  const primary = localPreset(base, ids, mac);
  expect(primary).toMatchObject({ language: "en", model: parakeet });
  expect(readyBackups(primary, ids)).toEqual([]);
  expect(readyBackups(primary, [...ids, "qwen3-aligner"])).toEqual([
    { ...primary, model: "qwen3-asr" },
  ]);
  expect(
    readyBackups({ ...primary, language: "fr" }, [...ids, "qwen3-aligner"]),
  ).toEqual([]);
});
test("ready alternative retains the workflow, speaker requirements and notes", () => {
  const ids = [
    "trelis",
    "maya",
    "indic-flex",
    "indic-mt",
    "nemotron-3",
    "qwen3.5-2b",
  ];
  const primary = { ...localPreset(base, ids, mac), notes_model: "qwen3.5-9b" };
  expect(
    readyBackups(primary, ids).map((o) => [o.model, o.notes_model, o.speakers]),
  ).toEqual([
    ["trelis", "qwen3.5-2b", true],
    ["maya", "qwen3.5-2b", true],
    ["indic-flex", "qwen3.5-2b", true],
  ]);
  expect(
    readyBackups(
      primary,
      ids.filter((id) => id !== "nemotron-3"),
    ),
  ).toEqual([]);
  expect(
    readyBackups(
      primary,
      ids.filter((id) => id !== "qwen3.5-2b"),
    ),
  ).toEqual([]);
});
