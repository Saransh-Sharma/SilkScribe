import type { ModelPack } from "@/bindings";
import type { JobOptions } from "./api";
import { selectEngine } from "./meetingModels";

export const flexible = [
  "indic-flex",
  "indic-flex-kv",
  "nemotron-3",
  "indic-mt",
];
export const notesOrder = ["qwen3.5-2b", "qwen3.5-9b", "qwen3.6-27b"];
export function notesChoice(installed: string[], preferred?: string | null) {
  return (
    preferred ||
    notesOrder.find((id) => installed.includes(id)) ||
    notesOrder[0]
  );
}
export function hasFlex(installed: string[]) {
  return flexible.every(
    (id) => id === "indic-flex-kv" || installed.includes(id),
  );
}
export function localPreset(
  previous: JobOptions,
  installed: string[],
  mac?: { bilingualDictation: boolean; offersFlex: boolean },
) {
  if (hasFlex(installed)) return selectEngine(previous, "indic-flex");
  if (mac?.bilingualDictation) return selectEngine(previous, "native");
  // A recommendation only. The existing setup button shows remaining bytes
  // and is the only action that starts a download.
  if (mac?.offersFlex) return selectEngine(previous, "indic-flex");
  return previous;
}
export function installPlan(pack: ModelPack, packs: ModelPack[]) {
  const decoder = packs.find((p) => p.id === "indic-flex-kv");
  return pack.id === "indic-flex" && decoder && !decoder.installed
    ? [pack, decoder]
    : [pack];
}

export type Download = {
  id: string;
  downloaded: number;
  total: number;
  verifying?: boolean;
  phase?: "engine" | "model";
};
export function combineTransfer(
  plan: ModelPack[],
  progress: Download,
  primary?: string,
) {
  if (!plan.some((p) => p.id === progress.id)) return progress;
  let done = 0,
    total = 0;
  for (const pack of plan) {
    const size = pack.artifacts.reduce((n, a) => n + a.bytes, 0);
    if (pack.id === progress.id) {
      total += progress.total;
      done += progress.downloaded;
    } else {
      total += size;
      done += pack.staged_bytes || 0;
    }
  }
  return { ...progress, id: primary || progress.id, downloaded: done, total };
}
