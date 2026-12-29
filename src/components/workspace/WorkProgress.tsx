import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { WorkDetail } from "./progress";

const names = {
  nemotron: "Nemotron 3",
  flex: "Indic-Transcribe Flex",
  maya: "Maya",
  trelis: "Trelis Whisper",
  translate: "English translation",
};

function Loading() {
  const { t } = useTranslation();
  const [start] = useState(Date.now);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const timer = setInterval(
      () => setElapsed(Math.floor((Date.now() - start) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [start]);
  return (
    <span>
      <span role="status">{t("workspace.personal.loadingModel")}</span>
      {elapsed > 1 && <span aria-hidden="true"> · {elapsed}s</span>}
    </span>
  );
}

export function WorkProgress({
  work,
  progress,
  fallback,
}: {
  work?: WorkDetail;
  progress: number;
  fallback?: string | null;
}) {
  const name = work ? names[work.task] : fallback;
  return (
    <span className="ws-work-progress">
      {name && <span>{name} · </span>}
      {work ? (
        work.done === 0 ? (
          <Loading key={work.task} />
        ) : work.task === "nemotron" ? (
          <span>
            {Math.floor(work.done / 16000)} / {Math.ceil(work.total / 16000)} s
          </span>
        ) : (
          <span>
            {work.done} / {work.total}
          </span>
        )
      ) : progress > 0 ? (
        <span>{Math.round(progress * 100)}%</span>
      ) : (
        <Loading key={fallback} />
      )}
    </span>
  );
}
