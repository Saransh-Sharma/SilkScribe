import { Portrait } from "../field/Portrait";
import { Users } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { commands, type LiveSegment } from "@/bindings";
import { duration } from "./api";
import type { useRecordingFeed } from "./RecordingBar";

// Stable default so the sync effect below doesn't re-run on every render.
const NO_SEGMENTS: LiveSegment[] = [];
const noSubscription = () => () => {};

/**
 * The quick "You / Others" transcript made while a meeting records. It streams
 * while the meeting is live and stays readable until the full pass replaces it.
 */
export function LiveTranscript({
  documentId,
  stored = NO_SEGMENTS,
  live,
  paused: storedPause = false,
  feed,
  onPreview,
}: {
  documentId: string;
  stored?: LiveSegment[];
  live: boolean;
  paused?: boolean;
  feed?: ReturnType<typeof useRecordingFeed>["feed"];
  onPreview?: (text: string) => void;
}) {
  const { t } = useTranslation();
  // The saved document can predate Pause. Read only the confirmed pause bit
  // from the same feed as the recording bar, never each meter update.
  const paused = useSyncExternalStore(feed?.subscribe ?? noSubscription, () => {
    const status = feed?.snapshot();
    return status?.document_id === documentId ? status.paused : storedPause;
  });
  const [unavailable, setUnavailable] = useState(false);
  const [behind, setBehind] = useState(false);
  const [segments, setSegments] = useState<LiveSegment[]>(stored);
  const list = useRef<HTMLOListElement>(null);
  const [follow, setFollow] = useState(true);

  // Only the caption list follows speech. Reading an earlier turn or
  // following a live answer's citation suspends it without moving the page.
  useLayoutEffect(() => {
    if (live && follow && list.current)
      list.current.scrollTop = list.current.scrollHeight;
  }, [segments, live, follow]);

  useEffect(() => {
    setSegments(stored);
  }, [stored]);

  useEffect(() => {
    if (!live) return;
    setUnavailable(false);
    setBehind(false);
    let disposed = false;
    let receivedState = false;
    let off: (() => void) | null = null;
    let offState: (() => void) | null = null;
    const merge = (incoming: LiveSegment[]) =>
      setSegments((current) => {
        const known = new Set(current.map((segment) => segment.id));
        const added = incoming.filter((segment) => !known.has(segment.id));
        return added.length ? [...current, ...added] : current;
      });
    if (isTauri()) {
      void listen<{
        document_id: string;
        unavailable: boolean;
        behind: boolean;
      }>("meeting-live-state", ({ payload }) => {
        if (disposed || payload.document_id !== documentId) return;
        receivedState = true;
        setUnavailable(payload.unavailable);
        setBehind(payload.behind);
      })
        .then((unlisten) => {
          if (disposed) unlisten();
          else offState = unlisten;
        })
        .catch(() => {
          if (!disposed) setUnavailable(true);
        });
      void listen<{ document_id: string; segment: LiveSegment }>(
        "meeting-live-segment",
        ({ payload }) => {
          if (!disposed && payload.document_id === documentId)
            merge([payload.segment]);
        },
      )
        .then((unlisten) => {
          if (disposed) unlisten();
          else off = unlisten;
        })
        .catch(() => {
          if (!disposed) setUnavailable(true);
        });
    }
    void commands
      .workspaceLiveTranscript()
      .then((transcript) => {
        if (!disposed && transcript?.document_id === documentId) {
          if (!receivedState) {
            if (transcript.unavailable) setUnavailable(true);
            setBehind(transcript.behind);
          }
          merge(transcript.segments);
        }
      })
      .catch(() => {
        if (!disposed) setUnavailable(true);
      });
    return () => {
      disposed = true;
      off?.();
      offState?.();
    };
  }, [documentId, live]);

  useEffect(() => {
    if (live) onPreview?.(segments.map((s) => s.text).join("\n"));
  }, [segments, onPreview, live]);
  if (!live && !segments.length)
    return <p className="ws-empty-copy">{t("workspace.transcriptPending")}</p>;
  const label = live
    ? t("workspace.liveTranscript")
    : t("a1Review.preview", "Transcript preview");

  return (
    <section className="ws-live-transcript" aria-label={label}>
      <p className="ws-live-note">
        <strong>{label}</strong>{" "}
        {paused
          ? t("a1Review.paused", "Preview paused.")
          : live && unavailable
            ? t("meetingOrb.unavailableTitle")
            : live && behind
              ? t("meetingOrb.catchingUp")
              : segments.length
                ? t("a1Review.provisional", "Wording and speakers may change.")
                : t("meetingOrb.listeningBody")}
      </p>
      {/* Not a live region: announcing every caption as it arrives drowns
          out everything else. The list is there to read. */}
      <ol
        ref={list}
        onScroll={(event) => {
          const el = event.currentTarget;
          setFollow(el.scrollHeight - el.clientHeight - el.scrollTop < 18);
        }}
        onFocus={(event) => {
          if (event.target !== event.currentTarget) setFollow(false);
        }}
      >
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
      {live && !follow && (
        <button
          type="button"
          className="ws-text-button"
          onClick={() => setFollow(true)}
        >
          {t("meetingOrb.jumpToLatest")}
        </button>
      )}
    </section>
  );
}
