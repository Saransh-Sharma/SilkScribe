import { useId, useState, type Dispatch, type SetStateAction } from "react";
import { CalendarDays, ListChecks, FolderInput, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { api } from "./api";
import { toastError } from "@/lib/utils/toastError";

export type Dates = { from: string; through: string };
export const noDates: Dates = { from: "", through: "" };

// Both dates are local calendar days. The next midnight can be 23 or 25
// hours after the previous one when daylight saving time changes.
export function bounds({ from, through }: Dates) {
  const start = from ? new Date(from + "T00:00:00") : null;
  const end = through ? new Date(through + "T00:00:00") : null;
  if (end) end.setDate(end.getDate() + 1);
  return {
    from: start ? start.getTime() / 1000 : null,
    to: end ? end.getTime() / 1000 : null,
  };
}

type Props = {
  compact?: boolean;
  range: Dates;
  setRange: (next: Dates) => void;
  folders: string[];
  sourceFolder: string | null;
  checked: string[] | null;
  setChecked: Dispatch<SetStateAction<string[] | null>>;
  moving: boolean;
  setMoving: (next: boolean) => void;
  eligible: string[];
  refresh: () => void;
};

export function LibraryTools({
  compact = false,
  range,
  setRange,
  folders,
  sourceFolder,
  checked,
  setChecked,
  moving,
  setMoving,
  eligible,
  refresh,
}: Props) {
  const { t } = useTranslation();
  const [datesOpen, showDates] = useState(false);
  const [destination, setDestination] = useState("");
  const errorId = useId();
  const activeDates = !!(range.from || range.through);
  const invalid = range.from && range.through && range.through < range.from;
  const selected = checked?.length ?? 0;
  // Rust trim() uses Unicode White_Space, and chars() counts code points.
  // HTML maxLength would count a supplementary character twice.
  const target = destination.replace(
    /^\p{White_Space}+|\p{White_Space}+$/gu,
    "",
  );
  const invalidName = [...target].length > 80 || /\p{Cc}/u.test(target);
  const canMove =
    !!selected &&
    !!target &&
    !invalidName &&
    target !== sourceFolder &&
    !moving;
  const visible = eligible.slice(0, 100);
  const picked =
    visible.length > 0 && visible.every((id) => checked?.includes(id));
  async function move() {
    if (!checked || !canMove) return;
    setMoving(true);
    try {
      await api.moveToFolder(checked, target, sourceFolder);
      setChecked((current) => (current === checked ? null : current));
      setDestination("");
      toast.success(t("workspace.libraryTools.filed", { folder: target }));
      refresh();
    } catch (error) {
      toastError(t("workspace.folders.failed"), error);
    } finally {
      setMoving(false);
    }
  }

  return (
    <div className="ws-library-tools" aria-busy={moving}>
      <div className="ws-library-actions">
        {!compact && (
          <button
            type="button"
            className="ws-text-button"
            aria-expanded={datesOpen || activeDates}
            disabled={moving}
            onClick={() => {
              if (activeDates) setRange(noDates);
              showDates(!activeDates && !datesOpen);
            }}
          >
            <CalendarDays size={15} />
            {t("workspace.personal.dateRange")}
            {(datesOpen || activeDates) && <X size={13} />}
          </button>
        )}
        {checked === null ? (
          <button
            type="button"
            disabled={moving || !eligible.length}
            className="ws-text-button"
            onClick={() => setChecked([])}
          >
            <ListChecks size={15} />
            {t("workspace.libraryTools.select")}
          </button>
        ) : (
          <button
            type="button"
            className="ws-text-button"
            disabled={moving}
            onClick={() => {
              setChecked(null);
              setDestination("");
            }}
          >
            {t("workspace.personal.cancel")}
          </button>
        )}
      </div>
      {(datesOpen || activeDates) && (
        <div className="ws-date-range">
          <label>
            {t("workspace.personal.fromDate")}
            <input
              type="date"
              disabled={moving}
              value={range.from}
              max={range.through || undefined}
              onChange={(e) =>
                setRange({ ...range, from: e.currentTarget.value })
              }
            />
          </label>
          <label>
            {t("workspace.personal.throughDate")}
            <input
              type="date"
              disabled={moving}
              value={range.through}
              min={range.from || undefined}
              onChange={(e) =>
                setRange({ ...range, through: e.currentTarget.value })
              }
            />
          </label>
          {invalid && (
            <span role="alert">{t("workspace.libraryTools.order")}</span>
          )}
        </div>
      )}
      {checked !== null && (
        <form
          className="ws-bulk-file"
          onSubmit={(e) => {
            e.preventDefault();
            void move();
          }}
        >
          <label className="ws-pick-visible">
            <input
              type="checkbox"
              disabled={moving || !visible.length}
              checked={picked}
              onChange={() => setChecked(picked ? [] : visible)}
            />
            {t("workspace.libraryTools.selectPage", { count: visible.length })}
          </label>
          <span role="status">
            {t("workspace.libraryTools.selected", { count: selected })}
          </span>
          <input
            type="text"
            list="ws-destinations"
            aria-label={t("workspace.folders.name")}
            placeholder={t("workspace.folders.name")}
            aria-invalid={invalidName}
            aria-describedby={invalidName ? errorId : undefined}
            value={destination}
            disabled={moving}
            onChange={(e) => setDestination(e.currentTarget.value)}
          />
          <datalist id="ws-destinations">
            {folders
              .filter((f) => f !== sourceFolder)
              .map((f) => (
                <option key={f} value={f} />
              ))}
          </datalist>
          <button type="submit" className="ws-primary" disabled={!canMove}>
            <FolderInput size={15} />
            {t(
              sourceFolder
                ? "workspace.libraryTools.move"
                : "workspace.libraryTools.add",
            )}
          </button>
          {invalidName && (
            <small role="alert" id={errorId}>
              {t("workspace.libraryTools.nameRule")}
            </small>
          )}
          <small>
            {sourceFolder
              ? t("workspace.libraryTools.moveHint", { folder: sourceFolder })
              : t("workspace.libraryTools.keep")}
          </small>
        </form>
      )}
    </div>
  );
}
