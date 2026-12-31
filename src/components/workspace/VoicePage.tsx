import { IllustratedLessons, type LessonStart } from "./IllustratedLessons";
import { MorningLight } from "./MorningLight";
import { FirstLight, useFirstLight } from "./FirstLight";
import { Portrait } from "../field/Portrait";
import { VoiceAccess } from "./voiceAccess";
import { useContext, useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronRight,
  Cloud,
  Copy,
  History,
  Keyboard,
  Mail,
  Mic,
  NotebookPen,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import type { DictationSummary } from "@/bindings";
import { useOsType } from "@/hooks/useOsType";
import { useSettings } from "@/hooks/useSettings";
import { formatKeyCombination } from "@/lib/utils/keyboard";
import { cloudCleanupProvider } from "@/lib/utils/privacy";
import { toastError } from "@/lib/utils/toastError";
import { useModelStore } from "@/stores/modelStore";
import { api } from "./api";
import { VoiceHint } from "./SetupHints";
import { VoiceSetup } from "./VoiceSetup";
import "./voicePage.css";

type VoiceTab = "dictation" | "dictionary" | "audio" | "ai" | "history";

interface VoicePageProps {
  postcard: {
    text: string;
    write: (value: string) => void;
    written: boolean;
    setWritten: (value: boolean) => void;
    open: boolean;
    setOpen: (value: boolean) => void;
  };
  startSetup?: boolean;
  onDictationEnabled?: () => void;
  onKeepNote?: (text: string) => Promise<void>;
  onHome: () => void;
  onOpen: (id: string) => void;
  onHistory?: () => void;
  onSettings: (tab: VoiceTab) => void;
}

// Opening a draft is separate from dictation. Keep the address, subject and
// body empty. Only the user's normal shortcut can start a take in another app.
function MailDraft({ primary = false }: { primary?: boolean }) {
  const { t } = useTranslation();
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  const open = async () => {
    if (opening) return;
    setOpening(true);
    setFailed(false);
    try {
      await openUrl("mailto:");
    } catch {
      setFailed(true);
    } finally {
      setOpening(false);
    }
  };
  return (
    <>
      <button
        className={primary ? "primary a1-mail" : "ws-text-button a1-mail"}
        onClick={() => void open()}
        disabled={opening}
      >
        <Mail size={16} aria-hidden />
        {t("a1Voice.mail", "Open blank email")}
        <ArrowUpRight size={14} aria-hidden />
      </button>
      {failed && (
        <span role="alert" className="a1-mail-error">
          {t(
            "a1Voice.mailError",
            "Couldn’t open your mail app. Start a draft there or use any text field.",
          )}
        </span>
      )}
    </>
  );
}

// Subscribe only while Voice typing is open. Opening the meeting notebook
// shouldn't read dictation text or probe the dictation engine.
function useRecentDictation() {
  const [summary, setSummary] = useState<DictationSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const request = useRef(0);
  const load = useCallback(async () => {
    const ticket = ++request.current;
    try {
      const result = await api.dictationSummary();
      if (request.current !== ticket) return;
      setSummary(result);
      setFailed(false);
    } catch {
      if (request.current === ticket) setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
    const subscription = listen("history-updated", load).catch(() => undefined);
    window.addEventListener("focus", load);
    return () => {
      request.current++;
      void subscription.then((off) => off?.());
      window.removeEventListener("focus", load);
    };
  }, [load]);
  return { summary, failed, load };
}

function CleanupSuggestion() {
  const { t } = useTranslation();
  const { settings, refreshSettings } = useSettings();
  const [suggested, setSuggested] = useState(false);
  const [saving, setSaving] = useState(false);
  const covered =
    !settings ||
    settings.ai_cleanup_card_dismissed ||
    (settings.post_process_enabled && settings.ai_cleanup_on_main);

  useEffect(() => {
    if (covered) return;
    let current = true;
    void api
      .onDeviceCleanupAvailable()
      .then((available) => {
        if (current) setSuggested(available);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [covered]);

  if (covered || !suggested) return null;
  const respond = async (enable: boolean) => {
    setSaving(true);
    try {
      if (enable) await api.enableOnDeviceCleanup();
      else {
        setSuggested(false);
        await api.dismissCleanupSuggestion();
      }
      setSuggested(false);
      await refreshSettings();
    } catch (error) {
      toastError(
        enable
          ? t("workspace.errors.enableCleanup")
          : t("voice.dismissFailed", "Couldn’t dismiss this suggestion"),
        error,
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <section
      className="ws-suggestion"
      aria-label={t("workspace.cleanupCard.title")}
    >
      <Sparkles size={18} aria-hidden />
      <div>
        <strong>{t("workspace.cleanupCard.title")}</strong>
        <p>{t("workspace.cleanupCard.body")}</p>
      </div>
      <button
        className="ws-primary"
        disabled={saving}
        onClick={() => void respond(true)}
      >
        {t("workspace.cleanupCard.turnOn")}
      </button>
      <button
        className="ws-text-button"
        disabled={saving}
        onClick={() => void respond(false)}
      >
        {t("workspace.cleanupCard.notNow")}
      </button>
    </section>
  );
}

function RecentDictation({
  onHistory,
  onOpen,
}: Pick<VoicePageProps, "onHistory" | "onOpen">) {
  const { t } = useTranslation();
  const { summary, failed, load } = useRecentDictation();
  const entries = summary?.recent.filter((entry) =>
    entry.transcription_text.trim(),
  );
  const copyText = async (text: string, original = false) => {
    try {
      await writeText(text);
      toast.success(
        t(original ? "workspace.copiedOriginal" : "workspace.copied"),
      );
    } catch (error) {
      toastError(t("workspace.errors.copyText"), error);
    }
  };

  return (
    <section
      className="voice-recent"
      aria-label={t("workspace.recentDictation")}
    >
      <header className="voice-heading">
        <h2>{t("workspace.recentDictation")}</h2>
        {onHistory && (
          <button className="ws-text-button" onClick={onHistory}>
            <History size={14} aria-hidden />
            {t("voice.history", "All dictations")}
          </button>
        )}
      </header>
      {failed ? (
        <div role="alert" className="voice-empty">
          {t("voice.loadFailed", "Couldn’t load recent dictations.")}
          <button className="ws-text-button" onClick={() => void load()}>
            {t("workspace.retry")}
          </button>
        </div>
      ) : !summary ? (
        <p role="status">{t("workspace.loading")}</p>
      ) : entries?.length ? (
        <>
          <dl className="voice-totals">
            <div>
              <dt>{t("workspace.wordsToday")}</dt>
              <dd>{summary.words_today.toLocaleString()}</dd>
            </div>
            <div>
              <dt>{t("voice.count", "Dictations today")}</dt>
              <dd>{summary.dictations_today.toLocaleString()}</dd>
            </div>
            <div>
              <dt>{t("workspace.streak")}</dt>
              <dd>
                {t("workspace.streakDays", {
                  count: summary.current_streak_days,
                })}
              </dd>
            </div>
          </dl>
          <ul>
            {entries.map((entry) => {
              const text = entry.post_processed_text?.trim()
                ? entry.post_processed_text
                : entry.transcription_text;
              const date = new Date(entry.timestamp * 1000);
              return (
                <li key={entry.id}>
                  <button
                    className="voice-entry"
                    onClick={() => onOpen(`dictation-${entry.id}`)}
                  >
                    <time dateTime={date.toISOString()}>
                      {date.toLocaleString([], {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </time>
                    <span dir="auto">{text}</span>
                  </button>
                  <div className="voice-copy">
                    <button
                      className="ws-text-button"
                      onClick={() => void copyText(text)}
                    >
                      <Copy size={14} aria-hidden />
                      {t("workspace.copy")}
                    </button>
                    {text !== entry.transcription_text && (
                      <button
                        className="ws-text-button"
                        onClick={() =>
                          void copyText(entry.transcription_text, true)
                        }
                      >
                        {t("workspace.copyOriginal")}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <div className="voice-empty">
          <History size={20} aria-hidden />
          <div>
            <strong>{t("voice.emptyTitle", "No recent dictations")}</strong>
            <p>
              {t(
                "voice.emptyBody",
                "When you dictate, open a passage here to review it, copy the text or teach SilkScribe a spelling.",
              )}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

export function VoicePage({
  startSetup = false,
  postcard,
  onKeepNote,
  onDictationEnabled,
  onHome,
  onSettings,
  onOpen,
  onHistory,
}: VoicePageProps) {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const osType = useOsType();
  const cloud = cloudCleanupProvider(settings);
  const model =
    useModelStore((state) => state.currentModel) || settings?.selected_model;
  const downloaded = useModelStore(
    (state) => state.models.find((item) => item.id === model)?.is_downloaded,
  );
  const guide = useFirstLight();
  const [ready, setReady] = useState<boolean | null>(null);
  const [setup, setSetup] = useState(startSetup);
  const [story, showStory] = useState<LessonStart | null>(null);
  const [celebrate, cheer] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const caret = useRef<{ start: number; end: number } | null>(null);
  const practice = guide.justReady;
  useEffect(() => {
    if (practice) {
      setSetup(true);
      guide.close();
    }
  }, [practice, guide.close]);

  useEffect(() => {
    if (startSetup) setSetup(true);
  }, [startSetup]);
  const [revision, setRevision] = useState(0);
  const access = useContext(VoiceAccess);
  const retryAccess = access?.retry;
  const recheck = useCallback(() => {
    setRevision((n) => n + 1);
    retryAccess?.();
  }, [retryAccess]);
  const trigger = useRef<HTMLButtonElement>(null);
  const binding = settings?.bindings?.transcribe?.current_binding?.trim();
  const shortcut = binding ? formatKeyCombination(binding, osType) : "";
  useEffect(() => {
    let ticket = 0;
    const check = async () => {
      const request = ++ticket;
      const ok =
        !!model && (await api.dictationReady(model).catch(() => false));
      if (request === ticket) setReady(ok);
    };
    void check();
    window.addEventListener("focus", check);
    return () => {
      ticket++;
      window.removeEventListener("focus", check);
    };
  }, [model, downloaded, revision, access?.status, access?.modelError]);

  const active =
    ready &&
    downloaded !== false &&
    !access?.modelError &&
    !!shortcut &&
    (!access || (access.status === "ready" && !guide.signature));
  useEffect(() => {
    if (repairing && active) setRepairing(false);
  }, [repairing, active]);
  const keep = async () => {
    if (!onKeepNote || saving || !postcard.text.trim()) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      await onKeepNote(postcard.text);
      postcard.setOpen(false);
      cheer(false);
    } catch {
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  };
  const handoff =
    settings?.push_to_talk === false
      ? t(
          "a1Voice.pressInApp",
          "Click in the email body. Press {{key}} to start and again to finish.",
          { key: shortcut },
        )
      : settings?.tap_to_lock
        ? t(
            "a1Voice.lockInApp",
            "Click in the email body. Hold {{key}} to speak or tap for hands-free.",
            { key: shortcut },
          )
        : t(
            "a1Voice.holdInApp",
            "Click in the email body. Hold {{key}} to speak. Release to type.",
            { key: shortcut },
          );
  const closeSetup = () => {
    setSetup(false);
    requestAnimationFrame(() => trigger.current?.focus());
  };
  const show =
    story ?? (postcard.open && setup && !repairing ? "postcard" : null);
  if (show)
    return (
      <IllustratedLessons
        start={show}
        words={postcard.text}
        write={(value) => {
          setSaveFailed(false);
          postcard.write(value);
        }}
        caret={caret}
        saving={saving}
        cardActions={
          show === "postcard" && (
            <>
              {active && <p className="a1-handoff">{handoff}</p>}
              <div className="choices a1-card-actions">
                {active ? (
                  <MailDraft primary />
                ) : (
                  <button
                    className="primary"
                    onClick={() => {
                      cheer(false);
                      setRepairing(true);
                      guide.reopen();
                      recheck();
                    }}
                  >
                    {t("setupFix.voiceButton", "Review setup")}
                  </button>
                )}
                {onKeepNote && (
                  <button
                    className="link"
                    disabled={saving || !postcard.text.trim()}
                    onClick={() => void keep()}
                  >
                    <NotebookPen aria-hidden />
                    {saving
                      ? t("a1Voice.saving", "Saving…")
                      : t("a1Voice.keep", "Keep as note")}
                  </button>
                )}
                {saveFailed && (
                  <span role="alert" className="a1-mail-error">
                    {t(
                      "a1Voice.keepError",
                      "Couldn’t save the note. Your words are still here.",
                    )}
                  </span>
                )}
              </div>
            </>
          )
        }
        celebrate={celebrate}
        finish={onHome}
        back={() => {
          cheer(false);
          showStory(null);
          postcard.setOpen(false);
        }}
      />
    );
  if (guide.show)
    return (
      <FirstLight
        guide={guide}
        onSample={() => showStory("sample")}
        onSettings={onSettings}
        onSkip={onHome}
        onReview={() => {
          guide.close();
          setSetup(false);
        }}
        onPractice={() => {
          guide.close();
          setSetup(true);
          recheck();
        }}
      />
    );
  if (
    (setup || practice) &&
    access &&
    (access.status === "checking" || !access.inventoryChecked || ready === null)
  )
    return (
      <div role="status" className="ss-paint">
        {t("workspace.loading")}
      </div>
    );
  if ((setup || practice) && active)
    return (
      <MorningLight
        shortcut={shortcut}
        text={postcard.text}
        write={postcard.write}
        caret={caret}
        onShowCard={
          postcard.written
            ? () => {
                cheer(false);
                postcard.setOpen(true);
              }
            : undefined
        }
        onSuccess={() => {
          if (postcard.written) return;
          cheer(true);
          postcard.setWritten(true);
          postcard.setOpen(true);
        }}
        onSample={() => showStory("sample")}
        onGuide={() => showStory("guide")}
        onClose={closeSetup}
        onHome={onHome}
        onSettings={onSettings}
        onEnabled={onDictationEnabled}
      />
    );
  return (
    <div className="voice-page">
      <header className="voice-heading">
        <h1 className="fn-voice">
          <Portrait
            mine
            interactive
            identity="self"
            label={t("field.avatar")}
            size={56}
          />
          {t("workspace.personal.voiceTyping")}
        </h1>
        <button
          className="ws-text-button"
          onClick={() => onSettings("dictation")}
        >
          <SlidersHorizontal size={15} aria-hidden />
          {t("voice.preferences", "Shortcut & engine")}
        </button>
      </header>
      <p className="voice-intro">
        {t("voice.intro", "Speak in any app and insert text at your cursor.")}
      </p>
      <VoiceHint
        onOpen={
          setup
            ? undefined
            : () => {
                guide.reopen();
                setSetup(true);
              }
        }
      />
      <div className="voice-panel">
        <button
          className="voice-trigger"
          ref={trigger}
          disabled={ready === null}
          aria-expanded={active && !setup ? undefined : setup}
          onClick={() =>
            setup
              ? closeSetup()
              : active
                ? onSettings("dictation")
                : setSetup(true)
          }
        >
          <span className="voice-mic">
            <Mic size={21} aria-hidden />
          </span>
          <span className="voice-state">
            <strong>{t("workspace.dictation")}</strong>
            {active ? (
              <span className="voice-ready">
                <Check size={14} aria-hidden />
                {t("workspace.stage.complete")}
              </span>
            ) : ready === null ? (
              t("onboarding.permissions.shared.statuses.checking")
            ) : setup ? (
              t("workspace.close")
            ) : (
              t("workspace.dictationHelp")
            )}
          </span>
          {active && (
            <span className="voice-shortcut">
              <kbd>{shortcut}</kbd>
              {t(
                settings?.push_to_talk === false
                  ? "workspace.pressToTalk"
                  : settings?.tap_to_lock
                    ? "workspace.holdOrTap"
                    : "workspace.holdToTalk",
              )}
            </span>
          )}
          {active && !setup ? (
            <ArrowUpRight size={16} aria-hidden />
          ) : (
            <ChevronRight className="voice-chevron" size={16} aria-hidden />
          )}
        </button>
        {(!setup || cloud) && (
          <div className="voice-foot">
            <button
              className="ws-text-button"
              onClick={() => onSettings(cloud ? "ai" : "history")}
            >
              {cloud ? (
                <Cloud size={15} aria-hidden />
              ) : (
                <ShieldCheck size={15} aria-hidden />
              )}
              {cloud
                ? t("workspace.cleanupUses", { provider: cloud })
                : t("workspace.onDevice")}
            </button>
            {active && !setup && (
              <button className="ws-text-button" onClick={() => setSetup(true)}>
                <Keyboard size={15} aria-hidden />
                {t("voice.practice", "Try your shortcut")}
              </button>
            )}
            {active && !setup && <MailDraft />}
            {postcard.written && !setup && postcard.text.trim() && (
              <button
                className="ws-text-button"
                onClick={() => {
                  cheer(false);
                  setSetup(true);
                  postcard.setOpen(true);
                }}
              >
                <NotebookPen size={15} aria-hidden />
                {t("postcard.card", "My postcard")}
              </button>
            )}
          </div>
        )}
      </div>
      {setup ? (
        <VoiceSetup
          onHome={onHome}
          onClose={closeSetup}
          onRecheck={recheck}
          onEngines={() => onSettings("dictation")}
        />
      ) : (
        <>
          <div className="voice-tools">
            <button onClick={() => onSettings("dictionary")}>
              <BookOpen size={15} aria-hidden />
              {t("workspace.settingsTabs.dictionary")}
            </button>
            <button onClick={() => onSettings("audio")}>
              <Mic size={15} aria-hidden />
              {t("workspace.settingsTabs.audio")}
            </button>
            <button onClick={() => onSettings("ai")}>
              <Sparkles size={15} aria-hidden />
              {t("workspace.settingsTabs.ai")}
            </button>
          </div>
          {active && <CleanupSuggestion />}
          <RecentDictation onOpen={onOpen} onHistory={onHistory} />
        </>
      )}
    </div>
  );
}
