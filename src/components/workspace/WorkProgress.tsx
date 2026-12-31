import { useEffect, useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { workStages, type WorkDetail } from "./progress";
import type { Document as MeetingDoc } from "@/bindings";
import { WorkSteps } from "../../ui/rare/WorkSteps";

export function WorkRail({
  doc,
  progress,
  work,
}: {
  doc: MeetingDoc;
  progress: number;
  work?: WorkDetail;
}) {
  const { t } = useTranslation();
  const { steps, current } = workStages(doc, progress, work);
  const stage = (id: MeetingDoc["stage"] | "translate") =>
    id === "translate"
      ? t("workspace.englishTranslation")
      : t(`workspace.stage.${id}`);
  if (current < 0) return <span role="status">{stage(doc.stage)}</span>;
  return (
    <div role="status">
      <WorkSteps
        label={t("workspace.personal.localProcessing")}
        steps={steps.map(stage)}
        current={current}
      />
    </div>
  );
}

const names = {
  nemotron: "Nemotron 3",
  flex: "Indic-Transcribe Flex",
  maya: "Maya",
  trelis: "Trelis Whisper",
};

function useSeconds() {
  const { i18n } = useTranslation();
  const language = i18n.language;
  return useMemo(() => {
    return new Intl.NumberFormat(language, {
      style: "unit",
      unit: "second",
      unitDisplay: "narrow",
    }).format;
  }, [language]);
}

function Loading({ detailed }: { detailed?: boolean }) {
  const { t } = useTranslation();
  const seconds = useSeconds();
  const [start] = useState(Date.now);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    let timer: number | undefined;
    const update = () => setElapsed(Math.floor((Date.now() - start) / 1000));
    const sync = () => {
      window.clearInterval(timer);
      if (!document.hidden) {
        update();
        timer = window.setInterval(update, 1000);
      }
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [start]);
  return (
    <span>
      <span role="status">
        {t("setupFix.preparing", "Preparing the model on this Mac…")}
      </span>
      {elapsed > 1 && <span aria-hidden="true"> · {seconds(elapsed)}</span>}
      {detailed && elapsed >= 60 && (
        <small className="block">
          {t(
            "setupFix.wait",
            "First use can take several minutes. If progress stops, cancel from Home and retry from the meeting. For Flex, check the cached decoder under Engines.",
          )}
        </small>
      )}
    </span>
  );
}

function AudioTime({ done, total }: WorkDetail) {
  const seconds = useSeconds();
  return (
    <span>
      {seconds(Math.floor(done / 16000))} / {seconds(Math.ceil(total / 16000))}
    </span>
  );
}

export function WorkProgress({
  detailed,
  work,
  progress,
  fallback,
}: {
  work?: WorkDetail;
  progress: number;
  fallback?: string | null;
  detailed?: boolean;
}) {
  const { t } = useTranslation();
  const name =
    work?.task === "translate"
      ? t("workspace.englishTranslation")
      : work
        ? names[work.task]
        : fallback;
  return (
    <span className="ws-work-progress">
      {name && <span>{name} · </span>}
      {work ? (
        work.done === 0 ? (
          <Loading detailed={detailed} key={work.task} />
        ) : work.task === "nemotron" ? (
          <AudioTime {...work} />
        ) : (
          <span>
            {work.done} / {work.total}
          </span>
        )
      ) : progress > 0 ? (
        <span>{Math.round(progress * 100)}%</span>
      ) : (
        <Loading detailed={detailed} key={fallback} />
      )}
    </span>
  );
}
