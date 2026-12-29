import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FolderStack } from "./FolderStack";
import { Dropdown } from "../ui/Dropdown";
import { toastError } from "@/lib/utils/toastError";
import { api } from "./api";

const NONE = "";
const NEW = "\u0000new";

// The primary picker and Organize both change the same memberships. Keep
// them in one place and ignore reads that predate a later change.
export function useFiling(
  id: string,
  initial: string | null,
  onUpdated: () => void,
) {
  const [folder, setFolder] = useState(initial);
  const [memberships, setMemberships] = useState<string[]>(
    initial ? [initial] : [],
  );
  const [choices, setChoices] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const generation = useRef(0);

  useEffect(() => {
    const ticket = ++generation.current;
    void api
      .folders()
      .then((values) => {
        if (ticket === generation.current) setChoices(values);
      })
      .catch(() => {});
    void api
      .labels(id, "folder")
      .then((values) => {
        if (ticket === generation.current) setMemberships(values);
      })
      .catch(() => {});
    return () => {
      generation.current++;
    };
  }, [id, version]);

  const refresh = () => {
    setVersion((v) => v + 1);
    onUpdated();
  };
  const mutate = async (operation: () => Promise<void>) => {
    generation.current++;
    setBusy(true);
    try {
      await operation();
      onUpdated();
    } finally {
      setBusy(false);
      setVersion((v) => v + 1);
    }
  };
  const file = (next: string | null) =>
    mutate(async () => {
      await api.setFolder(id, next);
      setMemberships((values) => [
        ...values.filter((name) => name !== folder && name !== next),
        ...(next ? [next] : []),
      ]);
      setFolder(next);
    });
  const label = (name: string, remove: boolean) =>
    mutate(async () => {
      const values = await api.labels(id, "folder", name, remove);
      setMemberships(values);
      if (remove && folder === name) setFolder(null);
    });
  return { folder, memberships, choices, busy, file, label, refresh };
}
export type Filing = ReturnType<typeof useFiling>;

export function FolderPicker({ filing }: { filing: Filing }) {
  const { t } = useTranslation();
  const { folder, memberships, choices, busy } = filing;
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const file = (next: string | null) =>
    filing
      .file(next)
      .catch((error) => toastError(t("workspace.folders.failed"), error));

  const options = [
    {
      value: NONE,
      label: memberships.some((name) => name !== folder)
        ? t("workspace.folders.noPrimary")
        : t("workspace.folders.none"),
    },
    ...[
      ...new Set([...choices, ...memberships, ...(folder ? [folder] : [])]),
    ].map((value) => ({
      value,
      label: value,
    })),
    { value: NEW, label: t("workspace.folders.new") },
  ];

  return (
    <div className="ws-folder-picker">
      <FolderStack size={18} empty={!memberships.length} />
      {naming ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim() || busy) return;
            setNaming(false);
            void file(name.trim());
            setName("");
          }}
        >
          <input
            autoFocus
            dir="auto"
            maxLength={80}
            aria-label={t("workspace.folders.name")}
            placeholder={t("workspace.folders.name")}
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setNaming(false);
            }}
          />
          <button type="submit" disabled={busy} className="ws-text-button">
            {t("workspace.folders.file")}
          </button>
        </form>
      ) : (
        <Dropdown
          ariaLabel={t("workspace.folders.label")}
          disabled={busy}
          selectedValue={folder ?? NONE}
          options={options}
          onSelect={(value) => {
            if (value === NEW) setNaming(true);
            else void file(value === NONE ? null : value);
          }}
        />
      )}
    </div>
  );
}
