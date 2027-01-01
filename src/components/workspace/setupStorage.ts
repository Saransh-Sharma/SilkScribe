import type { JobOptions } from "./api";

const defaults: JobOptions = {
  model: "qwen3-asr",
  language: "auto",
  speakers: false,
  notes_model: null,
};
export function readSetup<T>(key: string, fallback: T): T {
  try {
    return (
      JSON.parse(localStorage.getItem(`workspace-${key}`) || "null") ?? fallback
    );
  } catch {
    return fallback;
  }
}
export function writeSetup(key: string, value: unknown) {
  try {
    localStorage.setItem(`workspace-${key}`, JSON.stringify(value));
  } catch {
    /* Setup remains usable if browser storage is unavailable. */
  }
}
export function readWorkflowOptions(): Record<
  "meeting" | "import",
  JobOptions
> {
  const legacy = readSetup("options", defaults);
  const stored = readSetup("workflow-options", {
    meeting: legacy,
    import: legacy,
  });
  const validate = (value: JobOptions): JobOptions => ({
    model: typeof value?.model === "string" ? value.model : defaults.model,
    language:
      typeof value?.language === "string" ? value.language : defaults.language,
    speakers: value?.speakers === true,
    ...(value?.speaker_model === "nemotron-3-offline" ||
    value?.speaker_model === "nemotron-3"
      ? { speaker_model: value.speaker_model }
      : {}),
    notes_model:
      typeof value?.notes_model === "string" ? value.notes_model : null,
    notes_template:
      typeof value?.notes_template === "string" ? value.notes_template : null,
  });
  return { meeting: validate(stored.meeting), import: validate(stored.import) };
}

export function chatModel(): string | null {
  return readSetup<string>("chat-model", "") || null;
}

export const compactNotes = {
  value: "qwen3.5-2b",
  label: "Qwen3.5 · 2B",
};
