import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import type { TFunction } from "i18next";

export type ScreenOptions = {
  enabled: boolean;
  speakers: boolean;
  presentations: boolean;
  snapshots: boolean;
  token?: string | null;
};
export type ScreenEvidence = {
  epoch?: number;
  start: number;
  end: number;
  kind: "active" | "visible" | "slide" | "visual";
  platform: string;
  text: string;
};
export type Selection = { token: string; label: string };
export type SavedSlide = {
  id: number;
  start: number;
  platform: string;
  bytes: number;
};
export type ScreenSignal = {
  enabled: boolean;
  paused?: boolean;
  consent?: boolean;
  share?: boolean;
  platform?: string;
  target?: string;
  issue?: string;
};
export type ScreenStatus = ScreenSignal &
  Partial<ScreenOptions> & {
    authorized?: boolean;
    shareNotice?: string;
    visionSeconds?: number;
    vision?: string;
    evidence?: ScreenEvidence[];
    matches?: Record<string, string>;
    defaults?: Record<string, string>;
    automaticNames?: Record<string, string>;
    confirmed?: Record<string, string>;
    dismissed?: Record<string, string>;
    support?: Record<
      string,
      {
        episodes: number;
        seconds: number;
        platform: string;
        cues?: { start: number; end: number }[];
      }
    >;
    windows?: Selection[];
    slideToken?: string | null;
    slides?: SavedSlide[];
  };
type ScreenRequest =
  | { action: "prefs" | "request" }
  | ({ action: "enable" } & ScreenOptions)
  | ({ action: "config"; id: string } & ScreenOptions)
  | { action: "signal" | "status" | "resume" | "stop"; id: string }
  | { action: "windows"; id?: string; share?: boolean; bundle?: string }
  | { action: "switch"; id: string; share: boolean; token?: string }
  | { action: "saveSlide"; id: string; slideToken: string }
  | { action: "deleteSlide"; id: string; slideId: number }
  | { action: "clear"; id: string; revision: number }
  | {
      action: "speaker";
      id: string;
      revision: number;
      speaker: string;
      decision: "accept" | "dismiss" | "restore";
    };
export async function screen(request: ScreenRequest): Promise<ScreenStatus> {
  return JSON.parse(
    await invoke<string>("workspace_screen", {
      request: JSON.stringify(request),
    }),
  );
}
export async function readSlide(id: string, slideId: number): Promise<string> {
  const { image } = JSON.parse(
    await invoke<string>("workspace_screen", {
      request: JSON.stringify({ action: "readSlide", id, slideId }),
    }),
  );
  if (typeof image !== "string" || !image.startsWith("data:image/jpeg;base64,"))
    throw new Error("Slide unavailable");
  return image;
}

// Keep transient window bindings out of settings, logs and meeting metadata.
export function screenOptions(state?: Partial<ScreenOptions>): ScreenOptions {
  const speakers = state?.speakers ?? true;
  const presentations = state?.presentations ?? true;
  return {
    enabled: !!state?.enabled && (speakers || presentations),
    speakers,
    presentations,
    snapshots: presentations && !!state?.snapshots,
    ...(state?.enabled && state.token ? { token: state.token } : {}),
  };
}

export function screenLabel(s: ScreenSignal, t: TFunction) {
  if (s.issue) return s.issue;
  if (!s.enabled) return t("meetingScreen.off");
  if (s.paused) return t("meetingScreen.paused");
  if (s.share) return t("meetingScreen.both");
  return s.platform
    ? t("meetingScreen.reading", { platform: s.platform })
    : t("meetingScreen.finding");
}

// The orb gets only the signal. A visible notebook also refreshes the latest
// cues. Invalidate late replies on a source switch, pause or document change.
export function useScreenStatus(
  id: string | null,
  live: boolean,
  revision?: number,
  signalOnly = false,
) {
  const [snapshot, setSnapshot] = useState<{
    id: string;
    live: boolean;
    revision?: number;
    value: ScreenStatus;
  }>();
  const [offline, setOffline] = useState(false);
  const sequence = useRef(0);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!id) return;
    let mounted = true;
    let pending = false;
    let queued = false;
    let unlisten: (() => void) | undefined;
    let timer: number | undefined;
    const poll = async () => {
      if (!mounted || (live && document.hidden)) return;
      if (pending) {
        queued = true;
        return;
      }
      pending = true;
      const ticket = ++sequence.current;
      try {
        const value = await screen({
          action: signalOnly ? "signal" : "status",
          id,
        });
        if (mounted && ticket === sequence.current) {
          setSnapshot({ id, live, revision, value });
          setOffline(false);
        }
      } catch {
        if (mounted && ticket === sequence.current) setOffline(isTauri());
      } finally {
        pending = false;
        if (queued) {
          queued = false;
          void poll();
        }
      }
    };
    const sync = () => {
      window.clearInterval(timer);
      if (live && document.hidden) return;
      void poll();
      if (live)
        timer = window.setInterval(() => void poll(), signalOnly ? 8000 : 1800);
    };
    if (live) {
      document.addEventListener("visibilitychange", sync);
      if (isTauri())
        void listen<{ id: string }>("meeting-screen-changed", ({ payload }) => {
          if (payload.id === id) {
            sequence.current++;
            void poll();
          }
        })
          .then((off) => {
            if (mounted) unlisten = off;
            else off();
          })
          .catch(() => {});
    }
    sync();
    return () => {
      mounted = false;
      sequence.current++;
      unlisten?.();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [id, live, revision, signalOnly, refresh]);
  const state =
    snapshot?.id === id &&
    snapshot.live === live &&
    snapshot.revision === revision
      ? snapshot.value
      : undefined;
  return {
    state,
    offline,
    update: (value: ScreenStatus) => {
      sequence.current++;
      if (id) setSnapshot({ id, live, revision, value });
      setOffline(false);
    },
    reload: () => setRefresh((n) => n + 1),
  };
}
