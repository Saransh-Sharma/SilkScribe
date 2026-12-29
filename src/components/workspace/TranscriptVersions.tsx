import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, History, RotateCcw, RotateCw } from "lucide-react";
import { api, duration, type Document } from "./api";
import type { TranscriptVersion, TranscriptMatch } from "@/bindings";
import { speechEngines, mixed } from "./meetingModels";
import { reviewApi } from "./reviewApi";
import { toastError } from "@/lib/utils/toastError";
import "./transcriptVersions.css";

export type ReviewControls = {
  doc: Document;
  locked: boolean;
  run: (mutation: (revision: number) => Promise<unknown>) => Promise<void>;
};
const label = (model: string) =>
  speechEngines
    .find((engine) => engine.value === model)
    ?.label.split(" · ")[0] ?? model;

export function ReplacementHistory({ doc, locked, run }: ReviewControls) {
  const { t } = useTranslation();
  const [next, setNext] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setNext(null);
    void reviewApi
      .notes(doc.id, "read", doc.revision)
      .then((value) => {
        if (active) setNext(value);
      })
      .catch((error) => {
        if (active) toastError(t("workspace.errors.loadNotes"), error);
      });
    const clear = (event: Event) => {
      if ((event as CustomEvent<string>).detail === doc.id) {
        active = false;
        setNext(null);
      }
    };
    document.addEventListener("silkscribe:private-edited", clear);
    return () => {
      active = false;
      document.removeEventListener("silkscribe:private-edited", clear);
    };
  }, [doc.id, doc.revision]);
  if (next !== "undo" && next !== "reapply") return null;
  return (
    <div className="ws-actions">
      <button
        type="button"
        className="ws-text-button"
        disabled={locked}
        onClick={() =>
          void run((revision) => reviewApi.notes(doc.id, next, revision))
        }
      >
        {next === "undo" ? <RotateCcw size={14} /> : <RotateCw size={14} />}
        {next === "undo"
          ? t("workspace.versions.undoNotes", "Undo notes replacement")
          : t("workspace.versions.reapplyNotes", "Reapply notes replacement")}
      </button>
    </div>
  );
}

type Engine = { value: string; label: string };
function EngineChoice({
  doc,
  locked,
  run,
  setup,
}: ReviewControls & { setup: () => void }) {
  const { t } = useTranslation();
  const [engines, setEngines] = useState<Engine[]>();
  const [chosen, setChosen] = useState("");
  const [memoryLimited, setMemoryLimited] = useState<string[]>([]);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    async function assess() {
      const available: Engine[] = [];
      const limited: string[] = [];
      setEngines(undefined);
      setMemoryLimited([]);
      const candidates = mixed(doc.options.model)
        ? speechEngines
        : [
            ...speechEngines,
            { value: "qwen3-asr", label: "Qwen3 ASR" },
            { value: "large", label: "Whisper large-v3" },
            {
              value: "native",
              label: t("workspace.versions.dictation", "Dictation engine"),
            },
          ];
      for (const engine of candidates) {
        if (!current) return;
        if (engine.value === doc.options.model) continue;
        const result = await api.assess({
          ...doc.options,
          model: engine.value,
          language: mixed(engine.value) ? "hi" : "auto",
          speakers: mixed(engine.value),
          notes_model: null,
          notes_template: null,
        });
        if (!result.can_process) {
          if (
            result.issues.length &&
            result.issues.every((item) => item.code === "memory")
          ) {
            limited.push(engine.label);
          }
          continue;
        }
        if (engine.value === "native") {
          if (
            result.transcription_model === doc.options.model ||
            available.some((e) => e.value === result.transcription_model)
          )
            continue;
          available.push({
            ...engine,
            label: engine.label + " · " + result.transcription_model,
          });
        } else available.push(engine);
      }
      if (current) {
        setMemoryLimited(limited);
        setEngines(available);
        setChosen(available[0]?.value ?? "");
      }
    }
    void assess().catch((error) => {
      if (current) {
        setEngines([]);
        toastError(t("workspace.errors.startProcessing"), error);
      }
    });
    return () => {
      current = false;
    };
  }, [doc.options.model, t, refresh]);
  return (
    <>
      <p>
        {t(
          "workspace.versions.keep",
          "Compare new wording with your saved transcript. Speaker names, timestamps and corrections stay in place. Your notes won’t be regenerated.",
        )}
      </p>
      {!engines ? (
        <p role="status">
          {t("workspace.versions.checking", "Checking installed engines…")}
        </p>
      ) : engines.length ? (
        <div className="ws-actions">
          <select
            aria-label={t("workspace.versions.engine", "Comparison engine")}
            disabled={locked}
            value={chosen}
            onChange={(event) => setChosen(event.target.value)}
          >
            {engines.map((e) => (
              <option key={e.value} value={e.value}>
                {e.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="ws-primary"
            disabled={locked || !chosen || !!doc.notes_candidate}
            onClick={() =>
              void run((revision) =>
                reviewApi.transcript(doc.id, "start", revision, chosen),
              )
            }
          >
            {t("workspace.versions.start", "Create comparison")}
          </button>
        </div>
      ) : memoryLimited.length ? null : (
        <p role="status">
          {t(
            "workspace.versions.none",
            "Install another transcription engine to compare results.",
          )}
        </p>
      )}
      {!!memoryLimited.length && (
        <div className="ws-actions">
          <span role="status">
            {t("workspace.readiness.memory", {
              model: memoryLimited.join(", "),
            })}
          </span>
          <button
            type="button"
            disabled={locked}
            onClick={() => setRefresh((count) => count + 1)}
          >
            {t("workspace.versions.recheck", "Check again")}
          </button>
        </div>
      )}
      {doc.notes_candidate && (
        <p>
          {t(
            "workspace.versions.reviewNotes",
            "Review the proposed notes first.",
          )}
        </p>
      )}
      <button
        type="button"
        className="ws-text-button"
        disabled={locked}
        onClick={setup}
      >
        {t("workspace.setupModels")}
      </button>
    </>
  );
}

export function TranscriptVersions(
  props: ReviewControls & { setup: () => void; seek: (second: number) => void },
) {
  const { doc, locked, run, seek } = props;
  const { t } = useTranslation();
  const [version, setVersion] = useState<TranscriptVersion | null>();
  const [open, setOpen] = useState(false);
  const [onlySkipped, setOnlySkipped] = useState(false);
  const [page, setPage] = useState(0);
  useEffect(() => {
    let current = true;
    void reviewApi
      .transcript(doc.id, "read", doc.revision)
      .then((data) => {
        if (current) {
          setVersion(data);
          setOpen(data?.phase === "review" || data?.phase === "stopped");
        }
      })
      .catch((error) => {
        if (current) toastError(t("workspace.errors.loadNotes"), error);
      });
    return () => {
      current = false;
    };
  }, [doc.id, doc.stage, doc.audio_path, doc.attempt_id]);
  if (version === undefined) return null;
  const phase = version?.phase;
  const title = version
    ? t("workspace.versions.review", "Compare transcript · {{engine}}", {
        engine: label(version.model),
      })
    : t("workspace.versions.try", "Try another engine");
  const changes = version?.changes ?? [];
  const applicable = changes.filter((c) => c.kind === "replace").length;
  const skipped = changes.length - applicable;
  const rows = onlySkipped
    ? changes.filter((c) => c.kind !== "replace")
    : changes;
  const stale = version && version.revision !== doc.revision;
  const action =
    phase === "applied" ? "undo" : phase === "undone" ? "reapply" : "apply";
  function update(operation: typeof action | "discard") {
    void run(async (revision) => {
      const next = await reviewApi.transcript(doc.id, operation, revision);
      setVersion(next);
      setOpen(!!next);
      setPage(0);
      setOnlySkipped(false);
    });
  }
  const reason: Record<TranscriptMatch, string> = {
    correction: t("workspace.versions.correction", "Your correction stays"),
    unmatched_correction: t(
      "workspace.versions.unmatchedEdit",
      "Unmatched correction kept",
    ),
    unmatched: t(
      "workspace.versions.unmatched",
      "Uncertain timing · current line kept",
    ),
    extra: t("workspace.versions.extra", "No unique match · skipped"),
    replace: t("workspace.versions.replace", "Matched"),
  };
  return (
    <section className="ws-versions" aria-label={title}>
      <button
        type="button"
        aria-expanded={open}
        className="ws-text-button"
        onClick={() => setOpen(!open)}
      >
        <History aria-hidden size={15} />
        {title}
        <ChevronDown size={14} aria-hidden />
      </button>
      {open && (
        <div className="ws-version-body">
          {!version ? (
            <EngineChoice {...props} />
          ) : (
            <>
              {phase === "stopped" ? (
                <p role="status">
                  {t(
                    "workspace.versions.stopped",
                    "Comparison stopped. Your saved transcript is unchanged. Resume with the same engine or close this comparison.",
                  )}
                </p>
              ) : (
                <>
                  {stale ? (
                    <p role="alert">
                      {t(
                        "workspace.versions.stale",
                        "The note changed. Close this comparison and start a new one.",
                      )}
                    </p>
                  ) : (
                    <p role="status">
                      {phase === "applied"
                        ? t(
                            "workspace.versions.applied",
                            "Matched changes applied. Review earlier notes against the new wording.",
                          )
                        : phase === "undone"
                          ? t(
                              "workspace.versions.undone",
                              "Your previous wording is restored.",
                            )
                          : t(
                              "workspace.versions.count",
                              "{{matched}} matched changes · {{skipped}} kept or skipped. Speaker assignments and timing stay unchanged.",
                              { matched: applicable, skipped },
                            )}
                    </p>
                  )}
                  {!!skipped && (
                    <label>
                      <input
                        type="checkbox"
                        checked={onlySkipped}
                        onChange={(event) => {
                          setOnlySkipped(event.target.checked);
                          setPage(0);
                        }}
                      />{" "}
                      {t(
                        "workspace.versions.skipped",
                        "Show only protected and unmatched lines",
                      )}
                    </label>
                  )}
                  {rows.length > 0 && (
                    <div className="ws-version-diff">
                      <div className="ws-version-columns">
                        <strong>
                          {t("workspace.versions.before", "Before")}
                        </strong>
                        <strong>{label(version.model)}</strong>
                      </div>
                      {rows.slice(page * 8, page * 8 + 8).map((row, i) => (
                        <div key={page * 8 + i}>
                          <button
                            type="button"
                            className="ws-text-button"
                            onClick={() => seek(row.start)}
                          >
                            {duration(row.start)} · {reason[row.kind]}
                          </button>
                          <div className="ws-version-columns">
                            <p dir="auto">{row.before || "—"}</p>
                            <p dir="auto">{row.after || "—"}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {rows.length > 8 && (
                    <div className="ws-actions">
                      <button
                        type="button"
                        className="ws-text-button"
                        disabled={page === 0}
                        onClick={() => setPage(page - 1)}
                      >
                        {t("workspace.versions.prev", "Previous changes")}
                      </button>
                      <span>
                        {page + 1} / {Math.ceil(rows.length / 8)}
                      </span>
                      <button
                        type="button"
                        className="ws-text-button"
                        disabled={(page + 1) * 8 >= rows.length}
                        onClick={() => setPage(page + 1)}
                      >
                        {t("workspace.versions.next", "Next changes")}
                      </button>
                    </div>
                  )}
                </>
              )}
              <div className="ws-actions">
                {!stale && phase === "stopped" && (
                  <button
                    type="button"
                    className="ws-primary"
                    disabled={locked || !!doc.notes_candidate}
                    onClick={() =>
                      void run((revision) =>
                        reviewApi.transcript(doc.id, "resume", revision),
                      )
                    }
                  >
                    {t("workspace.versions.resume", "Resume comparison")}
                  </button>
                )}
                {!stale && applicable > 0 && (
                  <button
                    type="button"
                    className="ws-primary"
                    disabled={locked || !!doc.notes_candidate}
                    onClick={() => update(action)}
                  >
                    {action === "apply"
                      ? t("workspace.versions.apply", "Apply matched changes")
                      : action === "undo"
                        ? t(
                            "workspace.versions.undo",
                            "Undo transcript changes",
                          )
                        : t(
                            "workspace.versions.reapply",
                            "Reapply transcript changes",
                          )}
                  </button>
                )}
                <button
                  type="button"
                  className="ws-secondary"
                  disabled={locked}
                  onClick={() => update("discard")}
                >
                  {phase === "review"
                    ? t("workspace.versions.discard", "Keep current transcript")
                    : phase === "stopped"
                      ? t("workspace.versions.close", "Close comparison")
                      : t(
                          "workspace.versions.end",
                          "Finish and clear comparison history",
                        )}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
