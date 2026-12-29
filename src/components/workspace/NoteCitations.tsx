import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Monitor } from "lucide-react";
import type { NoteEvidence, NoteItem, Segment } from "@/bindings";
import { Tooltip } from "../ui/Tooltip";
import { duration } from "./api";
import type { ScreenEvidence } from "./ScreenContext";
import "./noteCitations.css";

export type SharedSource = ScreenEvidence & { kind: "slide" | "visual" };
export type Source = NoteEvidence | SharedSource;

export function spokenSource(
  id: string,
  segment: Segment | undefined,
  timed: boolean,
  revision: number,
  snapshots: NoteEvidence[] = [],
): NoteEvidence | undefined {
  return (
    snapshots.find((s) => s.segment_id === id) ??
    (segment && {
      segment_id: id,
      text: segment.text,
      start: timed ? segment.start : null,
      end: timed ? segment.end : null,
      transcript_revision: revision,
    })
  );
}

// Contemporaneous context is separate from the evidence supporting a claim.
// Participant and speaker cues must never become note citations.
export function isShared(row: ScreenEvidence): row is SharedSource {
  return (
    (row.kind === "slide" || row.kind === "visual") &&
    Number.isFinite(row.start) &&
    row.start >= 0 &&
    Number.isFinite(row.end) &&
    row.end > row.start &&
    !!row.text.trim()
  );
}

export function useSourceLabel() {
  const { t } = useTranslation();
  return (source: Source) =>
    "segment_id" in source
      ? t("workspace.evidence")
      : source.kind === "slide"
        ? t("workspace.cite.shared", "Shared text")
        : t("workspace.cite.visual", "Possible visual");
}

type Open = (source: Source, button: HTMLButtonElement) => void;
function Citation({ source, onOpen }: { source: Source; onOpen: Open }) {
  const ref = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [preview, setPreview] = useState(false);
  const label = useSourceLabel()(source);
  const shared = "kind" in source;
  const stamp = source.start == null ? label : duration(source.start);
  useEffect(() => {
    if (!preview) return;
    const hide = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreview(false);
    };
    document.addEventListener("keydown", hide);
    return () => document.removeEventListener("keydown", hide);
  }, [preview]);
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={shared ? "ws-screen-citation" : undefined}
        aria-describedby={preview ? id : undefined}
        onMouseEnter={() => setPreview(true)}
        onMouseLeave={() => setPreview(false)}
        onFocus={() => setPreview(true)}
        onBlur={() => setPreview(false)}
        onClick={(event) => {
          setPreview(false);
          onOpen(source, event.currentTarget);
        }}
      >
        {shared && (
          <>
            <Monitor size={12} aria-hidden="true" /> {label}{" "}
          </>
        )}
        {stamp}
      </button>
      {preview && (
        <Tooltip targetRef={ref} id={id}>
          <span className="ws-source-preview">
            <strong>
              {label}
              {shared ? " · " + source.platform : ""}
            </strong>
            <span dir="auto">
              {source.text.length > 150
                ? source.text.slice(0, 147) + "…"
                : source.text}
            </span>
          </span>
        </Tooltip>
      )}
    </>
  );
}

export function NoteCitations({
  item,
  segments,
  revision,
  timed,
  screens,
  onOpen,
}: {
  item: Pick<NoteItem, "sources" | "evidence">;
  segments: Map<string, Segment>;
  revision: number;
  timed: boolean;
  screens: SharedSource[];
  onOpen: Open;
}) {
  const spoken = item.sources.flatMap((id) => {
    const source = spokenSource(
      id,
      segments.get(id),
      timed,
      revision,
      item.evidence,
    );
    return source ? [source] : [];
  });
  const shared = screens.filter((row) =>
    spoken.some(
      (s) =>
        s.start !== null &&
        s.end !== null &&
        row.start < s.end &&
        row.end > s.start,
    ),
  );
  return (
    <div className="ws-citations">
      {spoken.map((source) => (
        <Citation key={source.segment_id} source={source} onOpen={onOpen} />
      ))}
      {shared.map((source, i) => (
        <Citation
          key={source.kind + "/" + source.start + "/" + i}
          source={source}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}
