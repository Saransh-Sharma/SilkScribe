import { test, expect } from "bun:test";
import {
  installPlan,
  notesChoice,
  hasFlex,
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
