import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { toastError } from "@/lib/utils/toastError";

const dayValue = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");

export function MeetingDate({
  created,
  date,
  editable,
  onSave,
}: {
  created: number;
  date?: number | null;
  editable: boolean;
  onSave: (next: number | null) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const original = new Date(created * 1000);
  const current = new Date((date ?? created) * 1000);
  const label = current.toLocaleDateString();
  if (!editable) return <>{label}</>;

  // The picker returns a local calendar day. Parsing it as an ISO timestamp
  // would shift a meeting to the previous day west of UTC.
  const target = new Date(original.getTime());
  const [year, month, day] = (draft ?? "").split("-").map(Number);
  target.setFullYear(year, month - 1, day);
  const valid = year >= 1900 && year <= 9999 && dayValue(target) === draft;
  const save = async () => {
    if (!valid || saving) return;
    setSaving(true);
    try {
      const next =
        draft === dayValue(original) ? null : target.getTime() / 1000;
      if (await onSave(next)) setDraft(undefined);
    } catch (error) {
      toastError(
        t("workspace.date.error", "Couldn’t save the meeting date"),
        error,
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <button
        type="button"
        className="ws-date-trigger"
        aria-label={t("workspace.date.edit", {
          defaultValue: "Edit meeting date, {{date}}",
          date: label,
        })}
        aria-haspopup="dialog"
        onClick={() => setDraft(dayValue(current))}
      >
        {label}
      </button>
      <ConfirmDialog
        open={draft !== undefined}
        kind="dialog"
        title={t("workspace.date.title", "Edit meeting date")}
        description={t(
          "workspace.date.help",
          "This changes where the note appears in your library. Your calendar and audio retention stay the same.",
        )}
        confirmLabel={t("workspace.date.save", "Save date")}
        cancelLabel={t("workspace.personal.cancel")}
        confirmDisabled={saving || !valid || draft === dayValue(current)}
        onConfirm={() => void save()}
        onCancel={() => {
          if (!saving) setDraft(undefined);
        }}
      >
        <div className="ws-meeting-date">
          <input
            type="date"
            required
            min="1900-01-01"
            max="9999-12-31"
            aria-label={t("workspace.date.field", "Meeting date")}
            value={draft ?? ""}
            onChange={(e) => setDraft(e.currentTarget.value)}
            disabled={saving}
          />
          {date != null && (
            <button
              type="button"
              className="ws-text-button"
              disabled={saving}
              onClick={() => setDraft(dayValue(original))}
            >
              {t("workspace.date.reset", {
                defaultValue: "Use original date, {{date}}",
                date: original.toLocaleDateString(),
              })}
            </button>
          )}
        </div>
      </ConfirmDialog>
    </>
  );
}
