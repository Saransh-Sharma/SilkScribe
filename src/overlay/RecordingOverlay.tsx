import { GlowOrb } from "../ui/rare/GlowOrb";
import { boundedLevel } from "../meeting-orb/recordingSignal";
import { listen } from "@tauri-apps/api/event";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import "./RecordingOverlay.css";
import { SignalWave, type LevelSink } from "./SignalWave";
import { Check, CircleAlert, Minus, MicOff } from "lucide-react";
import i18n, { syncLanguageFromSettings } from "@/i18n";
import { getLanguageDirection } from "@/lib/utils/rtl";

/** Levels at or below this are silence: a muted mic, or no signal at all. */
const SILENCE_FLOOR = 0.02;
/** How long a recording hears nothing before it says so. */
const SILENCE_WARNING_MS = 3000;

export type OverlayState =
  | "recording"
  | "transcribing"
  | "processing"
  | "success"
  | "error"
  | "cancelled"
  | "empty";

export type OverlayMode = "command" | "edit" | "write";

/** Theme preference as sent by Rust. `system` is resolved here, not there. */
export type OverlayThemePreference = "light" | "dark" | "system";

export type ResolvedOverlayTheme = "light" | "dark";

interface OverlayEventPayload {
  state: OverlayState;
  theme?: OverlayThemePreference;
  /** i18n key suffix under `overlay.detail.*`, sent instead of a literal
   *  string because Rust has no access to the user's translation bundle. */
  detailCode?: string;
  /** Excerpt of the text that was actually delivered, shown on success. */
  previewText?: string;
  /** The app the text is going into, while AI cleanup writes for it. */
  contextApp?: string;
  /** Key suffix under `overlay.style.*`. */
  contextStyle?: string;
  /** Cleanup is using the text around the cursor. */
  contextNearby?: boolean;
  /** A spoken command: "command" while recording, then "edit" (a selection)
   *  or "write" (at the cursor) while it runs. */
  mode?: OverlayMode;
  /** Recording hands-free after a tap; the next press stops it. */
  locked?: boolean;
  /** Screen edge the overlay is anchored to, so it can enter from that side. */
  position?: "top" | "bottom";
  canCancel: boolean;
}

const OVERLAY_STATES: readonly OverlayState[] = [
  "recording",
  "transcribing",
  "processing",
  "success",
  "error",
  "cancelled",
  "empty",
];

const isOverlayState = (value: unknown): value is OverlayState =>
  typeof value === "string" && OVERLAY_STATES.includes(value as OverlayState);

/** Live text is one line; longer keeps its end, the newest words. */
const PARTIAL_MAX_CHARS = 44;

/** The end of the live text, starting at a word where it's cut. */
const trimToEnd = (text: string) => {
  if (text.length <= PARTIAL_MAX_CHARS) return text;
  const tail = text.slice(-PARTIAL_MAX_CHARS);
  const space = tail.indexOf(" ");
  return `…${(space >= 0 && space < 16 ? tail.slice(space + 1) : tail).trimStart()}`;
};

const DARK_SCHEME_QUERY = "(prefers-color-scheme: dark)";

const resolveTheme = (
  preference: OverlayThemePreference,
): ResolvedOverlayTheme => {
  if (preference === "light" || preference === "dark") return preference;
  if (typeof window === "undefined" || !window.matchMedia) return "light";
  return window.matchMedia(DARK_SCHEME_QUERY).matches ? "dark" : "light";
};

const readDocumentTheme = (): ResolvedOverlayTheme =>
  document.documentElement.dataset.theme === "dark" ? "dark" : "light";

interface RecordingOverlayProps {
  previewState?: OverlayState;
  previewVisible?: boolean;
  /** Fixture-only: exercise the detail/preview line without a backend. */
  previewPayload?: Partial<OverlayEventPayload>;
  /** Fixture-only: pin one treatment without touching the document theme, so a
   *  single page can show both side by side. */
  previewTheme?: ResolvedOverlayTheme;
  /** Fixture-only: live text while recording. */
  previewPartial?: string;
  /** Fixture-only: the mic has heard nothing for a while. */
  previewSilent?: boolean;
  previewSimple?: boolean;
}

const RecordingOverlay: React.FC<RecordingOverlayProps> = ({
  previewState,
  previewVisible,
  previewPayload,
  previewTheme,
  previewPartial,
  previewSilent,
  previewSimple,
}) => {
  const { t } = useTranslation();
  // When the mic last sent anything above silence while recording. A muted
  // or wrong mic, or one without permission, sends nothing for good.
  const heardAtRef = useRef(0);
  const [silent, setSilent] = useState(false);
  const silentRef = useRef(false);
  const [isVisible, setIsVisible] = useState(false);
  const [overlay, setOverlay] = useState<OverlayEventPayload>({
    state: "recording",
    canCancel: true,
  });
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  // Experimental live text: what the engine has heard so far.
  const [partial, setPartial] = useState("");
  const [resolvedTheme, setResolvedTheme] =
    useState<ResolvedOverlayTheme>(readDocumentTheme);
  const theme = previewTheme ?? resolvedTheme;
  const waveformSinkRef: LevelSink = useRef(null);
  const [session, setSession] = useState(0);
  const isVisibleRef = useRef(false);
  const overlayStateRef = useRef<OverlayState>("recording");
  const recordingStartedAtRef = useRef<number | null>(null);
  const themePreferenceRef = useRef<OverlayThemePreference>("system");
  const direction = getLanguageDirection(i18n.language);

  const state = previewState ?? overlay.state;
  const visible = previewVisible ?? isVisible;
  const isRecording = state === "recording";
  const [reduced, setReduced] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const simple = reduced || previewSimple;
  /** Push the resolved theme onto the document so the CSS token layer picks
   *  it up, exactly as the main window does. */
  const applyTheme = useCallback((preference: OverlayThemePreference) => {
    themePreferenceRef.current = preference;
    const resolved = resolveTheme(preference);
    document.documentElement.dataset.theme = resolved;
    setResolvedTheme(resolved);
  }, []);

  // The OS appearance can flip while the overlay is on screen; the payload only
  // re-syncs on the next show.
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;

    const query = window.matchMedia(DARK_SCHEME_QUERY);
    const handleChange = () => {
      if (themePreferenceRef.current === "system") {
        applyTheme("system");
      }
    };

    query.addEventListener("change", handleChange);
    return () => query.removeEventListener("change", handleChange);
  }, [applyTheme]);

  const ariaForState = useCallback(
    (value: OverlayState) => {
      switch (value) {
        case "recording":
          return t("overlay.listening");
        case "transcribing":
          return t("overlay.transcribing");
        case "processing":
          return t("overlay.processing");
        case "success":
          return t("overlay.success");
        case "error":
          return t("overlay.failed");
        case "cancelled":
          return t("overlay.cancelled");
        case "empty":
          return t("overlay.empty");
      }
    },
    [t],
  );

  const formatElapsed = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    const remainder = seconds % 60;
    return `${minutes}:${String(remainder).padStart(2, "0")}`;
  };

  const resolvePayload = (payload: unknown): OverlayEventPayload => {
    if (typeof payload === "string" && isOverlayState(payload)) {
      return {
        state: payload,
        canCancel: payload === "recording",
      };
    }

    if (payload && typeof payload === "object") {
      const candidate = payload as Partial<OverlayEventPayload>;
      const next = isOverlayState(candidate.state)
        ? candidate.state
        : "recording";
      return {
        state: next,
        theme: candidate.theme,
        detailCode: candidate.detailCode,
        previewText: candidate.previewText,
        contextApp: candidate.contextApp,
        contextStyle: candidate.contextStyle,
        contextNearby: candidate.contextNearby,
        mode: candidate.mode,
        locked: candidate.locked,
        position: candidate.position,
        canCancel: candidate.canCancel ?? next === "recording",
      };
    }

    return resolvePayload("recording");
  };

  useEffect(() => {
    if (previewState) return;

    let disposed = false;
    const unlisteners: Array<() => void> = [];

    const setupEventListeners = async () => {
      const listeners = await Promise.all([
        listen("show-overlay", (event) => {
          const nextOverlay = resolvePayload(event.payload);
          applyTheme(nextOverlay.theme ?? "system");
          overlayStateRef.current = nextOverlay.state;
          isVisibleRef.current = true;
          if (nextOverlay.state === "recording") {
            if (!nextOverlay.locked || recordingStartedAtRef.current === null) {
              setSession((id) => id + 1);
              recordingStartedAtRef.current = performance.now();
              setElapsedSeconds(0);
              heardAtRef.current = performance.now();
              silentRef.current = false;
              setSilent(false);
            }
            // A tap locking the recording re-shows it; keep what's heard.
            if (!nextOverlay.locked) setPartial("");
          } else {
            setPartial("");
            recordingStartedAtRef.current = null;
          }
          setOverlay(nextOverlay);
          setIsVisible(true);
          // Language sync is a round-trip to Rust; never let it gate the paint.
          void syncLanguageFromSettings();
        }),
        listen<string>("overlay-partial", (event) => {
          if (isVisibleRef.current && overlayStateRef.current === "recording") {
            setPartial(event.payload);
          }
        }),
        listen("hide-overlay", () => {
          isVisibleRef.current = false;
          setPartial("");
          recordingStartedAtRef.current = null;
          setElapsedSeconds(0);
          setIsVisible(false);
        }),
        listen<number[]>("mic-level", (event) => {
          if (!isVisibleRef.current || overlayStateRef.current !== "recording")
            return;
          // Native visualizer sends normalized frequency buckets. Collapse them
          // into one measured RMS sample for the time history.
          const levels = event.payload;
          let sumSquares = 0;
          let loudest = 0;
          for (const bucket of levels) {
            const value = boundedLevel(bucket);
            sumSquares += value * value;
            loudest = Math.max(loudest, value);
          }
          if (loudest > SILENCE_FLOOR) {
            heardAtRef.current = performance.now();
            if (silentRef.current) {
              silentRef.current = false;
              setSilent(false);
            }
          }

          waveformSinkRef.current?.(
            loudest > SILENCE_FLOOR ? Math.sqrt(sumSquares / levels.length) : 0,
          );
        }),
      ]);

      if (disposed) {
        listeners.forEach((unlisten) => unlisten());
        return;
      }

      unlisteners.push(...listeners);
    };

    void setupEventListeners();

    return () => {
      disposed = true;
      unlisteners.forEach((unlisten) => unlisten());
    };
  }, [applyTheme, previewState]);

  useEffect(() => {
    if (previewState || !visible || !isRecording) return;

    const timer = window.setInterval(() => {
      if (recordingStartedAtRef.current === null) {
        setElapsedSeconds(0);
        return;
      }

      setElapsedSeconds(
        Math.floor((performance.now() - recordingStartedAtRef.current) / 1000),
      );
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isRecording, visible, previewState, session]);

  const payload = previewPayload ?? overlay;
  const mode = payload.mode;

  const isCommand = isRecording && mode === "command";
  const isLocked = isRecording && Boolean(payload.locked);
  const tag = [
    isCommand && t("overlay.command.tag"),
    isLocked && t("overlay.handsFree.tag"),
  ]
    .filter(Boolean)
    .join(" · ");
  const stateLabel = isLocked
    ? t("overlay.handsFree.listening")
    : isCommand
      ? t("overlay.command.listening")
      : state === "processing" && mode === "edit"
        ? t("overlay.command.editing")
        : state === "processing" && mode === "write"
          ? t("overlay.command.writing")
          : ariaForState(state);

  // A transcript excerpt is the most useful thing we can show, so it wins over
  // the generic per-state detail line.
  const detailText = useMemo(() => {
    if (payload.previewText) return payload.previewText;
    if (payload.contextApp && payload.contextStyle)
      return [
        payload.contextApp,
        t(`overlay.style.${payload.contextStyle}`),
        payload.contextNearby ? t("overlay.nearbyText") : null,
      ]
        .filter(Boolean)
        .join(" · ");
    if (payload.detailCode) return t(`overlay.detail.${payload.detailCode}`);
    return undefined;
  }, [
    payload.contextApp,
    payload.contextNearby,
    payload.contextStyle,
    payload.detailCode,
    payload.previewText,
    t,
  ]);

  // Say so if a recording has heard nothing for a few seconds, whether the
  // mic sends silence or nothing at all.
  useEffect(() => {
    if (previewState || !isRecording || !visible || silent) return;
    let timer: number;
    const checkSilence = () => {
      const remaining =
        SILENCE_WARNING_MS - (performance.now() - heardAtRef.current);
      if (remaining > 0) {
        timer = window.setTimeout(checkSilence, remaining);
      } else {
        silentRef.current = true;
        setSilent(true);
      }
    };
    checkSilence();
    return () => window.clearTimeout(timer);
  }, [previewState, isRecording, visible, silent]);
  const showsSilence = isRecording && (previewSilent ?? silent);

  const isQuoted = Boolean(payload.previewText);
  // One line, ending with the latest words.
  const partialText = previewPartial ?? partial;
  const partialLine = isRecording && partialText ? trimToEnd(partialText) : "";
  const silenceLine = showsSilence && !partialLine ? t("overlay.silent") : "";
  const announcement = [stateLabel, detailText, silenceLine]
    .filter(Boolean)
    .join(". ");

  return (
    <div
      className="overlay-stage"
      dir={direction}
      data-overlay-theme={theme}
      data-position={payload.position ?? "bottom"}
    >
      <div
        className={`overlay-pill ${visible ? "is-visible" : ""}`}
        data-state={state}
        data-tagged={Boolean(tag)}
        data-has-detail={detailText ? "true" : "false"}
        data-has-partial={partialLine || silenceLine ? "true" : "false"}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        aria-label={announcement}
      >
        {isRecording ? (
          <div className="overlay-waveform-bay" aria-hidden="true">
            <GlowOrb state="recording" level={0} size={33} />
            {simple ? (
              <span className="overlay-lightweight-label">
                {t("overlay.listening")}
              </span>
            ) : visible ? (
              <SignalWave key={session} sink={waveformSinkRef} />
            ) : null}
            {tag && (
              <span
                className="overlay-timer"
                data-mode={isCommand ? "command" : undefined}
                data-locked={isLocked || undefined}
              >
                {tag}
              </span>
            )}
            <time
              className={tag ? "overlay-clock" : "overlay-clock overlay-timer"}
              dir="ltr"
            >
              {formatElapsed(elapsedSeconds)}
            </time>
          </div>
        ) : (
          <>
            <span className="overlay-node-lead" aria-hidden="true">
              {state === "success" ? (
                <Check size={17} />
              ) : state === "error" ? (
                <CircleAlert size={17} />
              ) : state === "cancelled" ? (
                <Minus size={17} />
              ) : state === "empty" ? (
                <MicOff size={16} />
              ) : (
                <GlowOrb state="saving" level={0} size={26} />
              )}
            </span>
            <div className="overlay-copy" key={state}>
              <div className="overlay-label">{stateLabel}</div>
              {detailText && (
                <div
                  className="overlay-detail"
                  data-quoted={isQuoted}
                  dir="auto"
                >
                  {detailText}
                </div>
              )}
            </div>
          </>
        )}

        {partialLine ? (
          // Not announced: it changes every second and the pasted text is
          // what counts.
          <div className="overlay-partial" dir="auto" aria-hidden="true">
            {partialLine}
          </div>
        ) : silenceLine ? (
          // Announced through the pill's label above.
          <div
            className="overlay-partial overlay-silence"
            dir="auto"
            aria-hidden="true"
          >
            {silenceLine}
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default RecordingOverlay;
