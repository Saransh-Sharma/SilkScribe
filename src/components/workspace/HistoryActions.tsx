import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Ellipsis,
  FolderPlus,
  LockKeyhole,
  NotebookPen,
  Trash2,
} from "lucide-react";
import type { DocumentSummary } from "./api";

/** Only the one open disclosure owns listeners. No document fetch on hover. */
export function HistoryActions({
  doc,
  onFile,
  onOpen,
  onTrash,
}: {
  doc: DocumentSummary;
  onFile: () => void;
  onOpen: () => void;
  onTrash: () => void;
}) {
  const { t } = useTranslation();
  const [edge, setEdge] = useState<"above" | "below" | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!edge) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setEdge(null);
    };
    document.addEventListener("pointerdown", outside);
    root.current
      ?.querySelector<HTMLButtonElement>("[role=group] button")
      ?.focus({ preventScroll: true });
    return () => document.removeEventListener("pointerdown", outside);
  }, [edge]);
  const act = (action: () => void) => {
    setEdge(null);
    trigger.current?.focus({ preventScroll: true });
    action();
  };
  const label = t("desktop.noteOptions", { title: doc.title });
  return (
    <div
      ref={root}
      className="ss-history-tools"
      onMouseDown={(e) => {
        if (edge) e.preventDefault();
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setEdge(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && edge) {
          e.stopPropagation();
          setEdge(null);
          trigger.current?.focus();
        }
      }}
    >
      <span
        className="ss-private"
        title={t("workspace.personal.privateOnThisDevice")}
      >
        <LockKeyhole size={13} />
        {t("desktop.private")}
      </span>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={!!edge}
        onClick={(e) =>
          setEdge(
            edge
              ? null
              : window.innerHeight -
                    e.currentTarget.getBoundingClientRect().bottom <
                  245
                ? "above"
                : "below",
          )
        }
      >
        <Ellipsis size={18} />
      </button>
      {edge && (
        <div
          className="ss-history-menu"
          role="group"
          aria-label={label}
          data-edge={edge}
        >
          <button type="button" onClick={() => act(onOpen)}>
            <NotebookPen size={16} />
            {t("desktop.openNote")}
          </button>
          <button type="button" onClick={() => act(onFile)}>
            <FolderPlus size={16} />
            {t("workspace.libraryTools.add")}
          </button>
          <button type="button" onClick={() => act(onTrash)}>
            <Trash2 size={16} />
            {t("workspace.editor.moveToTrash")}
          </button>
        </div>
      )}
    </div>
  );
}
