import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
// Exercise the shipping missing-key and interpolation policy in this fixture.
import "@/i18n";
import { CalendarFlow } from "@/components/workspace/CalendarFlow";
import { useSettingsStore } from "@/stores/settingsStore";
import "@/theme.css";

useSettingsStore.setState({ isLoading: false });
const ready = {
  id: "mac",
  label: "Fixture account",
  provider: "mac",
  paused: false,
  last_sync: 0,
  calendars: [
    {
      id: "a",
      name: "Work",
      selected: true,
      primary: true,
      shared: false,
      muted: false,
      color: "#1e7d6c",
    },
    {
      id: "b",
      name: "Community",
      selected: false,
      primary: false,
      shared: true,
      muted: false,
      color: "#a46037",
    },
  ],
};
let confirmed = false;
let release: () => void = () => {};
const cancelled = new Set<string>();
const start = Date.now() / 1000 + 600;
mockWindows("main");
mockIPC(
  async (cmd, args) => {
    if (cmd === "calendar_notifications") {
      if ((args as { action: string }).action === "request")
        document.body.dataset.notified = "yes";
      return document.body.dataset.notified ? "granted" : "ask";
    }
    if (cmd === "upcoming_meetings")
      return confirmed
        ? [
            {
              id: "meeting",
              title: "Design check-in",
              start,
              end: start + 900,
              calendar: "Work",
            },
          ]
        : [];
    if (cmd === "plugin:dialog|open") return "/tmp/launch-review.ics";
    if (cmd !== "calendar_manage") return;
    const req = (
      args as {
        request: {
          action: string;
          attempt: string;
          provider: string;
          selected?: string[];
        };
      }
    ).request;
    if (req.action === "discover" && req.provider === "google")
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    if (req.action === "cancel") {
      cancelled.add(req.attempt);
      release();
    }
    if (req.action === "confirm") {
      if (cancelled.has(req.attempt) || req.selected?.join(",") !== "a")
        throw Error("Unexpected calendar selection");
      confirmed = true;
    }
    const snapshot = req.action === "discover" && req.provider === "file";
    const multiple = new URLSearchParams(location.search).has("multiple");
    return {
      accounts: confirmed ? [ready] : [],
      access: "not_determined",
      google: true,
      microsoft: false,
      feeds: true,
      muted_series: [],
      show_titles: false,
      include_solo: false,
      syncing: [],
      preview: snapshot
        ? { ...ready, provider: "file", label: "launch-review.ics" }
        : req.action === "discover"
          ? ready
          : null,
      stats: snapshot
        ? {
            count: multiple ? 2 : 1,
            skipped: 0,
            duplicates: 0,
            first: start,
            last: multiple ? start + 86400 : start,
          }
        : null,
    };
  },
  { shouldMockEvents: true },
);
createRoot(document.getElementById("root")!).render(
  <CalendarFlow
    onFinish={async (id) => {
      document.body.dataset.open = id ?? "home";
    }}
  />,
);
