import { Portrait } from "../field/Portrait";
import { Users } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { commands, type LiveSegment } from "@/bindings";
import { duration } from "./api";

// Stable default so the sync effect below doesn't re-run on every render.
const NO_SEGMENTS: LiveSegment[] = [];

/**
 * The quick "You / Others" transcript made while a meeting records. It streams
 * while the meeting is live and stays readable until the full pass replaces it.
 */
export function LiveTranscript({
  documentId,
  stored = NO_SEGMENTS,
  live,
  onPreview,
}: {
  documentId: string;
  stored?: LiveSegment[];
  live: boolean;
  onPreview?: (text: string) => void;
}) {
  const { t } = useTranslation();
  const [unavailable, setUnavailable] = useState(false);
  const [segments, setSegments] = useState<LiveSegment[]>(stored);

  useEffect(() => {
    setSegments(stored);
  }, [stored]);

  useEffect(() => {
    if (!live) return;
    setUnavailable(false);
    let disposed = false;
    let off: (() => void) | null = null;
    const merge = (incoming: LiveSegment[]) =>
      setSegments((current) => {
        const known = new Set(current.map((segment) => segment.id));
        const added = incoming.filter((segment) => !known.has(segment.id));
        return added.length ? [...current, ...added] : current;
      });
    if (isTauri())
      void listen<{ document_id: string; segment: LiveSegment }>(
        "meeting-live-segment",
        ({ payload }) => {
          if (payload.document_id === documentId) merge([payload.segment]);
        },
      )
        .then((unlisten) => {
          if (disposed) unlisten();
          else off = unlisten;
        })
        .catch(() => {
          if (!disposed) setUnavailable(true);
        });
    void commands
      .workspaceLiveTranscript()
      .then((transcript) => {
        if (!disposed && transcript?.document_id === documentId) {
          if (transcript.unavailable) setUnavailable(true);
          merge(transcript.segments);
        }
      })
      .catch(() => {
        if (!disposed) setUnavailable(true);
      });
    return () => {
      disposed = true;
      off?.();
    };
  }, [documentId, live]);

  useEffect(() => {
    if (live) onPreview?.(segments.map((s) => s.text).join("\n"));
  }, [segments, onPreview, live]);
  if (!segments.length) {
    return (
      <p className="ws-empty-copy">
        {live && unavailable
          ? t("meetingOrb.unavailableTitle")
          : live
            ? t("meetingOrb.listeningBody")
            : t("workspace.transcriptPending")}
      </p>
    );
  }

  return (
    <section
      className="ws-live-transcript"
      aria-label={t("workspace.liveTranscript")}
    >
      <p className="ws-live-note">
        <strong>{t("workspace.liveTranscript")}</strong>{" "}
        {t("workspace.liveTranscriptNote")}
      </p>
      {/* Not a live region: announcing every caption as it arrives drowns
          out everything else. The list is there to read. */}
      <ol>
        {segments.map((segment, index) => (
          <li
            key={segment.id}
            data-source={segment.source}
            data-live-start={segment.start}
            tabIndex={-1}
          >
            {(index === 0 || segments[index - 1].source !== segment.source) && (
              <span className="ws-live-speaker">
                {segment.source === "mic" ? (
                  <Portrait mine identity="self" size={25} />
                ) : (
                  <Users size={18} aria-hidden="true" />
                )}
                {segment.source === "mic"
                  ? t("meetingOrb.you")
                  : t("meetingOrb.others")}
                <time>{duration(segment.start)}</time>
              </span>
            )}
            <span>{segment.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
