import type { JobOptions } from "./api";

export const speechEngines = [
  { value: "trelis", label: "Trelis Whisper Hinglish" },
  { value: "maya", label: "Maya Transcribe" },
  { value: "indic-flex", label: "Indic-Transcribe Flex" },
];
export const speakerEngines = [
  { value: "nemotron-3", label: "Nemotron 3 · Fast128" },
  { value: "nemotron-3-offline", label: "Nemotron 3 · Offline" },
] as const;
export const englishEngines = [
  { value: "parakeet-tdt-0.6b-v3", label: "Parakeet v3" },
  { value: "qwen3-asr", label: "Qwen3 ASR + Aligner" },
];
export const parakeet = englishEngines[0].value;
export const mixed = (model: string) =>
  speechEngines.some((item) => item.value === model);
export function speakerModel(value: string) {
  return value === "nemotron-3-offline" ? value : "nemotron-3";
}
export function selectEngine(options: JobOptions, model: string): JobOptions {
  return {
    ...options,
    model,
    ...(mixed(model)
      ? { language: "hi", speakers: true }
      : mixed(options.model)
        ? { language: "auto", speakers: false }
        : {}),
  };
}

export function modelLabel(id: string) {
  return (
    [...speechEngines, ...englishEngines, ...speakerEngines].find(
      (engine) => engine.value === id,
    )?.label ?? id
  );
}
