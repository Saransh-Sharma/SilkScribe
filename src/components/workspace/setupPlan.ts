import type { ModelPack } from "@/bindings";
import type { JobOptions } from "./api";
import {
  mixed,
  englishEngines,
  parakeet,
  selectEngine,
  speechEngines,
  speakerEngines,
} from "./meetingModels";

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
type MacProfile = {
  bilingualDictation: boolean;
  offersFlex: boolean;
  offersTrelis?: boolean;
};

export function mixedPacks(model: string, speaker = "nemotron-3") {
  return model === "indic-flex"
    ? flexible.map((id) => (id === "nemotron-3" ? speaker : id))
    : [model, speaker, "indic-mt"];
}

export function availableModels(
  installed: string[],
  family: "mixed" | "english",
) {
  const ids = new Set(installed);
  const speaker = speakerEngines.find((engine) => ids.has(engine.value))?.value;
  const mixedReady = !!speaker && ids.has("indic-mt");
  const models = (family === "mixed" ? speechEngines : englishEngines).filter(
    ({ value }) =>
      ids.has(value) &&
      (family === "mixed"
        ? mixedReady
        : value !== "qwen3-asr" || ids.has("qwen3-aligner")),
  );
  return { speaker, models };
}

// Only propose complete installed routes. The caller still asks native
// readiness about RAM, worker binaries, language and pack verification.
export function readyBackups(options: JobOptions, installed: string[]) {
  const family = mixed(options.model) ? "mixed" : "english";
  if (
    family === "english" &&
    !(
      ["en", "English"].includes(options.language) &&
      englishEngines.some((engine) => engine.value === options.model)
    )
  )
    return [];
  const { models, speaker } = availableModels(installed, family);
  const needsSpeaker = family === "mixed" || options.speakers;
  if (needsSpeaker && !speaker) return [];
  const note = options.notes_model;
  const readyNotes = note
    ? installed.includes(note)
      ? note
      : notesOrder.slice(0, 2).find((id) => installed.includes(id))
    : null;
  if (note && !readyNotes) return [];
  const speakerId = options.speaker_model ?? "nemotron-3";
  const selectedSpeaker =
    needsSpeaker && !installed.includes(speakerId)
      ? speaker
      : options.speaker_model;
  const candidates: JobOptions[] = [];
  for (const { value: model } of models) {
    const next = {
      ...options,
      model,
      speaker_model: selectedSpeaker,
      notes_model: readyNotes ?? null,
    };
    if (
      model !== options.model ||
      selectedSpeaker !== options.speaker_model ||
      readyNotes !== note
    )
      candidates.push(next);
    if (readyNotes === "qwen3.5-9b" && installed.includes(notesOrder[0]))
      candidates.push({ ...next, notes_model: notesOrder[0] });
  }
  return candidates;
}

export function localPreset(
  previous: JobOptions,
  installed: string[],
  mac?: MacProfile,
): JobOptions {
  const { models, speaker } = availableModels(installed, "mixed");
  if (models.length)
    return {
      ...selectEngine(previous, models[0].value),
      speaker_model: speaker,
    };
  if (!mac) return previous;
  const english = availableModels(installed, "english").models[0];
  if (english)
    return {
      ...previous,
      model: english.value,
      language: "en",
      speakers: !!speaker,
      speaker_model: speaker,
    };
  if (mac.bilingualDictation) return selectEngine(previous, "native");
  // This is only a recommendation. Installing any missing pack still requires
  // a deliberate click on the download button after reviewing the size.
  if (mac.offersTrelis) return selectEngine(previous, "trelis");
  if (mac.offersFlex) return selectEngine(previous, "indic-flex");
  return previous;
}

export function fastEnglish(installed: string[], fallback = "native") {
  return installed.includes(parakeet)
    ? parakeet
    : installed.includes("qwen3-asr") && installed.includes("qwen3-aligner")
      ? "qwen3-asr"
      : fallback;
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
