import { commands } from "@/bindings";
import { unwrap } from "./api";

export const reviewApi = {
  meetingDate: (
    id: string,
    revision: number,
    previous: number | null,
    date: number | null,
  ) => unwrap(commands.workspaceSetMeetingDate(id, revision, previous, date)),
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
