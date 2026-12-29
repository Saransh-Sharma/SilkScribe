import { commands } from "@/bindings";
import { unwrap } from "./api";

export const reviewApi = {
  transcript: (
    id: string,
    action:
      | "read"
      | "start"
      | "resume"
      | "apply"
      | "discard"
      | "undo"
      | "reapply",
    revision: number,
    model: string | null = null,
  ) => unwrap(commands.workspaceTranscriptVersion(id, action, model, revision)),
  notes: (id: string, action: "read" | "undo" | "reapply", revision: number) =>
    unwrap(commands.workspaceNoteReplacement(id, action, revision)),
};
