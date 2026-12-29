import meetingI18n from "i18next";
import { useState, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import { api } from "./api";
import { flushPrivateNotes } from "./UserNotes";
import type { AskAnswer } from "@/bindings";
import type { Job } from "./recipeLibrary";

const errors: Record<string, string> = {
  "ask:busy": "workspace.ask.errors.busy",
  "ask:no-engine": "workspace.ask.errors.noEngine",
  "ask:timeout": "workspace.ask.errors.timeout",
  "recipe:empty": "workspace.recipes.errors.emptyMeeting",
};

export function useGeneration(onSetupEngine: () => void) {
  const { t } = useTranslation();
  const ref = useRef<symbol>();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(-1);
  const [isLive, setLive] = useState(false);
  const [read, setRead] = useState<{ read: number; total: number }>();
  const [error, setError] = useState("");
  const cancel = () => {
    if (ref.current) void api.cancelAsk().catch(() => {});
    ref.current = undefined;
    setBusy(false);
  };
  useEffect(
    () => () => {
      if (ref.current) {
        ref.current = undefined;
        void api.cancelAsk().catch(() => {});
      }
    },
    [],
  );
  const run = async (
    job: Job,
    done: (result: AskAnswer, current: () => boolean) => void | Promise<void>,
    fallback?: (reason: string) => void,
    afterPrivateSave?: () => Promise<void>,
  ) => {
    if (ref.current) return;
    const key = Symbol();
    ref.current = key;
    setLive(job.recipe === "live_question");
    setBusy(true);
    setError("");
    setProgress(-1);
    setRead(undefined);
    const off = listen<
      | { kind: "chat"; progress: number }
      | { kind: "chat-sources"; read: number; total: number }
    >("workspace-progress", (e) => {
      if (ref.current !== key) return;
      const payload = e.payload;
      if (payload.kind === "chat")
        setProgress((old) => Math.max(old, payload.progress));
      else if (payload.kind === "chat-sources") setRead(payload);
    }).catch(() => null);
    try {
      if (job.privateNotes) {
        await flushPrivateNotes(job.ids);
        if (ref.current !== key) return;
        await afterPrivateSave?.();
      }
      if (ref.current !== key) return;
      const result = job.privateNotes
        ? await api.privateQuestion(job.input, job.ids)
        : job.recipe
          ? await api.runRecipe(job.recipe, job.ids, job.input || undefined)
          : await api.ask(job.input);
      if (ref.current === key) await done(result, () => ref.current === key);
    } catch (e) {
      if (ref.current === key) {
        const reason = String(e).replace(/^Error:\s*/, "");
        if (fallback) fallback(reason);
        else setError(reason);
      }
    } finally {
      void off.then((fn) => fn?.());
      if (ref.current === key) {
        ref.current = undefined;
        setBusy(false);
      }
    }
  };
  const status = busy ? (
    <div className="rc-card rc-stack ss-generation">
      <span role="status" className="ss-thinking">
        {isLive
          ? progress < 0
            ? "Loading the local model for live captions…"
            : "Checking your question against live captions…"
          : progress >= 0
            ? progress > 0
              ? "Combining cited evidence… " + Math.floor(progress * 100) + "%"
              : "Reading the selected passages…"
            : "Loading the local notes model and reading your meetings…"}
      </span>
      {read && (
        <span className="ws-meta">
          {t("workspace.ask.readCount", {
            defaultValue: "Read {{read}} of {{total}} meetings",
            read: read.read,
            total: read.total,
          })}
        </span>
      )}
      <progress
        aria-label={meetingI18n.t("workspace.personal.localGeneration")}
        max={1}
        value={progress > 0 ? progress : undefined}
      />
      <button className="ws-text-button" type="button" onClick={cancel}>
        {meetingI18n.t("workspace.personal.stop")}
      </button>
    </div>
  ) : error ? (
    <div role="alert" className="rc-card rc-stack">
      <p>{errors[error] ? t(errors[error]) : error}</p>
      {error === "ask:no-engine" && (
        <button type="button" className="ws-secondary" onClick={onSetupEngine}>
          {t("workspace.ask.errors.getEngine")}
        </button>
      )}
    </div>
  ) : null;
  return { run, busy, status, cancel };
}
