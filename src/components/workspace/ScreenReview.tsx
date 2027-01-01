import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Play } from "lucide-react";
import type { Speaker } from "@/bindings";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { duration } from "./api";
import { readSlide, type ScreenStatus, type SavedSlide } from "./meetingScreen";

type Seek = (seconds: number) => void;
function Moment({ time, onSeek }: { time: number; onSeek?: Seek }) {
  const { t } = useTranslation();
  return onSeek ? (
    <button
      className="ws-text-button"
      type="button"
      onClick={() => onSeek(time)}
      aria-label={t("meetingScreen.play", { time: duration(time) })}
    >
      <Play size={12} aria-hidden /> {duration(time)}
    </button>
  ) : (
    <time>{duration(time)}</time>
  );
}

export function SavedSlides({
  id,
  slides,
  onSeek,
  onDelete,
  disabled,
}: {
  id: string;
  slides: SavedSlide[];
  onSeek?: Seek;
  onDelete?: (slideId: number) => Promise<void>;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<number>();
  const [image, setImage] = useState("");
  const preview = useRef<HTMLDialogElement>(null);
  const [failed, setFailed] = useState(false);
  const [removing, setRemoving] = useState<number>();
  const active = slides.find((s) => s.id === open)?.id;
  useEffect(() => {
    let current = true;
    setImage("");
    setFailed(false);
    if (active !== undefined)
      void readSlide(id, active)
        .then((result) => {
          if (current) setImage(result);
        })
        .catch(() => {
          if (current) setFailed(true);
        });
    return () => {
      current = false;
    };
  }, [id, active]);
  useEffect(() => {
    if (active === undefined) return;
    const dialog = preview.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, [active]);
  return (
    <div className="ws-screen-slides">
      <strong>{t("meetingScreen.slides")}</strong>
      {slides.map((slide) => (
        <div key={slide.id}>
          <div className="ws-screen-line">
            <Moment time={slide.start} onSeek={onSeek} />
            <span>{slide.platform}</span>
            <button
              className="ws-text-button"
              type="button"
              aria-expanded={open === slide.id}
              onClick={() => {
                setImage("");
                setOpen(open === slide.id ? undefined : slide.id);
              }}
            >
              {open === slide.id
                ? t("meetingScreen.closeSlide")
                : t("meetingScreen.viewSlide")}
            </button>
            {onDelete && (
              <button
                type="button"
                className="ws-text-button"
                disabled={disabled}
                onClick={() => setRemoving(slide.id)}
              >
                {t("meetingScreen.deleteSlide")}
              </button>
            )}
          </div>
          {open === slide.id && (
            <dialog
              className="ws-slide-preview"
              ref={preview}
              aria-label={t("meetingScreen.slideAt", {
                time: duration(slide.start),
              })}
              onCancel={() => setOpen(undefined)}
            >
              <div className="ws-screen-line">
                <strong>
                  {t("meetingScreen.slideAt", { time: duration(slide.start) })}
                </strong>
                <button
                  type="button"
                  className="ws-text-button"
                  onClick={() => setOpen(undefined)}
                >
                  {t("meetingScreen.closeSlide")}
                </button>
              </div>
              {image ? (
                <img
                  className="ws-screen-slide"
                  src={image}
                  alt={t("meetingScreen.slideAt", {
                    time: duration(slide.start),
                  })}
                />
              ) : failed ? (
                <span role="alert">{t("meetingScreen.missingSlide")}</span>
              ) : (
                <progress aria-label={t("meetingScreen.viewSlide")} />
              )}
            </dialog>
          )}
        </div>
      ))}
      <ConfirmDialog
        open={removing !== undefined}
        title={t("meetingScreen.deleteSlide")}
        description={t("meetingScreen.deleteHint")}
        confirmLabel={t("meetingScreen.deleteSlide")}
        cancelLabel={t("workspace.personal.cancel")}
        destructive
        confirmDisabled={disabled}
        onCancel={() => setRemoving(undefined)}
        onConfirm={() => {
          if (removing !== undefined) void onDelete?.(removing);
          setRemoving(undefined);
        }}
      />
    </div>
  );
}

type ReviewProps = {
  state: ScreenStatus;
  speakers: Speaker[];
  onRename?: (id: string, name: string) => void;
  onSeek?: Seek;
  disabled: boolean;
  onDecision: (
    speaker: string,
    decision: "accept" | "dismiss" | "restore",
  ) => void;
};
function NameReview({
  state,
  speakers,
  onRename,
  onSeek,
  disabled,
  onDecision,
  speaker,
  name,
}: ReviewProps & { speaker: string; name: string }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string>();
  const field = useRef<HTMLInputElement>(null);
  const rename = useRef<HTMLButtonElement>(null);
  const editing = draft !== undefined;
  useEffect(() => {
    if (editing) field.current?.select();
  }, [editing]);
  const support = state.support?.[speaker];
  const current = speakers.find((s) => s.id === speaker)?.name;
  const original = state.defaults?.[speaker];
  const confirmed = state.confirmed?.[speaker] === name;
  const automatic = state.automaticNames?.[speaker] === name;
  const dismissed = state.dismissed?.[speaker] === name;
  const legacy = !state.automaticNames;
  // Manual labels are authoritative. Never offer to replace them on a
  // re-analysis, even if the old cues still match the same speaker ID.
  const manual =
    !legacy && !!current && current !== original && !confirmed && !automatic;
  const cancel = () => {
    setDraft(undefined);
    rename.current?.focus();
  };
  if (manual) return null;
  return (
    <div className="ws-screen-name">
      <div className="ws-screen-line">
        <strong>{original ?? current}</strong>
        <span>
          {t(
            dismissed
              ? "meetingScreen.dismissed"
              : confirmed
                ? "meetingScreen.confirmed"
                : automatic
                  ? "meetingScreen.automatic"
                  : "meetingScreen.suggested",
            { name },
          )}
        </span>
      </div>
      {support && (
        <details>
          <summary>{t("meetingScreen.why")}</summary>
          <p className="ws-meta">
            {t("meetingScreen.support", {
              name,
              platform: support.platform,
              count: support.episodes,
              time: duration(support.seconds),
            })}
          </p>
          <div className="ws-screen-line">
            {support.cues?.map((cue) => (
              <Moment key={cue.start} time={cue.start} onSeek={onSeek} />
            ))}
          </div>
        </details>
      )}
      {onRename && (
        <div className="ws-screen-line">
          {dismissed ? (
            <button
              type="button"
              className="ws-text-button"
              disabled={disabled}
              onClick={() => onDecision(speaker, "restore")}
            >
              {t("meetingScreen.undoDismiss")}
            </button>
          ) : (
            <>
              {!confirmed && (
                <button
                  type="button"
                  className="ws-text-button"
                  disabled={disabled}
                  onClick={() => onDecision(speaker, "accept")}
                >
                  {t("meetingScreen.confirm", { name })}
                </button>
              )}
              <button
                type="button"
                className="ws-text-button"
                disabled={disabled}
                ref={rename}
                onClick={() => setDraft(name)}
              >
                {t("meetingScreen.rename")}
              </button>
              <button
                type="button"
                className="ws-text-button"
                disabled={disabled}
                onClick={() => onDecision(speaker, "dismiss")}
              >
                {(confirmed || automatic || legacy) && original
                  ? t("meetingScreen.restore", { name: original })
                  : t("meetingScreen.dismiss")}
              </button>
            </>
          )}
        </div>
      )}
      {onRename && draft !== undefined && (
        <form
          className="ws-screen-line"
          onSubmit={(event) => {
            event.preventDefault();
            if (!disabled && draft.trim()) {
              onRename(speaker, draft.trim());
              cancel();
            }
          }}
        >
          <input
            aria-label={t("meetingScreen.rename")}
            disabled={disabled}
            ref={field}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={96}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                cancel();
              }
            }}
          />
          <button
            type="submit"
            className="ws-text-button"
            disabled={disabled || !draft.trim() || draft.trim() === current}
          >
            {t("meetingScreen.saveName")}
          </button>
          <button type="button" className="ws-text-button" onClick={cancel}>
            {t("workspace.personal.cancel")}
          </button>
        </form>
      )}
    </div>
  );
}

export function ScreenReview(props: ReviewProps) {
  const { state, onSeek } = props;
  const { t } = useTranslation();
  const rows = state.evidence ?? [];
  const [limit, setLimit] = useState(30);
  return (
    <>
      {Object.entries({
        ...state.matches,
        ...state.automaticNames,
        ...state.confirmed,
        ...state.dismissed,
      }).map(([speaker, name]) => (
        <NameReview key={speaker} {...props} speaker={speaker} name={name} />
      ))}
      {rows.slice(0, limit).map((row) => (
        <div
          key={[row.epoch, row.start, row.kind, row.platform].join("-")}
          className="ws-screen-cue"
        >
          <Moment time={row.start} onSeek={onSeek} />{" "}
          <span className="ws-meta">
            {" "}
            · {row.platform} · {t("meetingScreen." + row.kind)} ·{" "}
          </span>
          {row.text}
        </div>
      ))}
      {rows.length > limit && (
        <button
          type="button"
          className="ws-text-button"
          onClick={() => setLimit((n) => n + 30)}
        >
          {t("meetingScreen.more")}
        </button>
      )}
    </>
  );
}
