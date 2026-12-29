export const speechEngines = [
  {
    value: "indic-flex",
    label: "Indic-Transcribe Flex · Recommended for Hinglish",
  },
  { value: "maya", label: "Maya Transcribe" },
  { value: "trelis", label: "Trelis Whisper Hinglish" },
];
export const mixed = (model: string) =>
  speechEngines.some((item) => item.value === model);

import type { JobOptions } from "./api";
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
