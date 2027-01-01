// Fictional metadata only. No permission requests, recording or actual images.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { Document } from "@/bindings";
import {
  screenOptions,
  type ScreenOptions,
  type ScreenStatus,
} from "@/components/workspace/meetingScreen";

export function mockMeetingScreen(
  mode: string,
  documents: () => Document[],
  paused: () => boolean,
) {
  const calls: string[] = [];
  const defaults = screenOptions({ enabled: mode === "enabled" });
  let live: ScreenOptions = { ...defaults };
  let saved = false;
  let cleared = false;
  let decision = "automatic";
  const slide = { id: 5, start: 11, platform: "Meet", bytes: 220 };
  const name = "Sam";
  const cues = [
    { start: 9, end: 12 },
    { start: 43, end: 47 },
    { start: 107, end: 113 },
  ];
  const call = { token: "call-1", label: "Meet · Design review" };
  const status = (id: string): ScreenStatus => {
    if (id === "one") {
      if (cleared) return { enabled: false };
      const current = documents()
        .find((d) => d.id === id)
        ?.speakers.find((s) => s.id === "p2")?.name;
      return {
        enabled: false,
        defaults: { p2: "Speaker 2" },
        matches: { p2: name },
        automaticNames:
          decision === "automatic" && current === name ? { p2: name } : {},
        confirmed:
          decision === "accept" && current === name ? { p2: name } : {},
        dismissed: decision === "dismiss" ? { p2: name } : {},
        support: {
          p2: {
            episodes: 3,
            seconds: 13,
            platform: "Meet",
            cues,
          },
        },
        evidence: [
          ...cues.map((cue) => ({
            ...cue,
            kind: "active" as const,
            platform: "Meet",
            text: name,
          })),
          {
            start: 11,
            end: 18,
            kind: "slide",
            platform: "Meet",
            text: "Launch review",
          },
        ],
      };
    }
    return {
      ...live,
      paused: paused(),
      consent: true,
      platform: live.enabled ? "Meet" : undefined,
      target: call.label,
      slideToken:
        live.enabled && live.snapshots && !paused() && !saved
          ? "stable-1"
          : null,
      slides: saved ? [slide] : [],
    };
  };
  Object.assign(window, { meetingScreenCalls: calls });
  mockWindows("main");
  mockIPC(
    (command, args) => {
      if (command !== "workspace_screen") return null;
      const request = JSON.parse((args as { request: string }).request);
      const { action, id } = request;
      calls.push(action);
      switch (action) {
        case "prefs":
          if (mode === "failed") throw Error("Unavailable");
          if (mode === "slow") return new Promise(() => {});
          return JSON.stringify({ ...defaults, authorized: true });
        case "request":
          return JSON.stringify({ authorized: mode !== "denied" });
        case "windows":
          return JSON.stringify({ windows: [call] });
        case "config":
          live = screenOptions(request);
          break;
        case "stop":
          live.enabled = false;
          break;
        case "resume":
          live.enabled = true;
          break;
        case "saveSlide":
          if (
            !live.enabled ||
            !live.snapshots ||
            paused() ||
            request.slideToken !== "stable-1"
          )
            throw Error("Slide changed");
          saved = true;
          break;
        case "readSlide": {
          const canvas = document.createElement("canvas");
          canvas.width = 320;
          canvas.height = 180;
          const context = canvas.getContext("2d")!;
          context.fillStyle = "#fff9ed";
          context.fillRect(0, 0, 320, 180);
          context.fillStyle = "#3c392c";
          context.font = "24px serif";
          context.fillText("Design review", 36, 90);
          return JSON.stringify({ image: canvas.toDataURL("image/jpeg") });
        }
        case "deleteSlide":
          saved = false;
          break;
        case "clear":
        case "speaker": {
          const doc = documents().find((d) => d.id === id)!;
          if (doc.revision !== request.revision)
            throw Error("Revision changed");
          if (action === "clear") cleared = true;
          else {
            decision =
              request.decision === "restore" ? "automatic" : request.decision;
            doc.speakers.find((s) => s.id === request.speaker)!.name =
              decision === "dismiss" ? "Speaker 2" : name;
          }
          doc.revision++;
          break;
        }
      }
      return JSON.stringify(status(id));
    },
    { shouldMockEvents: true },
  );
  return (scope?: ScreenOptions | null) => {
    live = screenOptions(scope ?? defaults);
  };
}
