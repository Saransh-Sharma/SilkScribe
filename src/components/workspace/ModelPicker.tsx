// Model Picker adapted from Rare UI · Copyright (c) 2026 Swami Malode.
// See src/ui/rare/LICENSE. Reuse SilkScribe's keyboard and portal behavior.
import { useMemo, type ComponentProps } from "react";
import type { ModelPack } from "@/bindings";
import { useTranslation } from "react-i18next";
import { WsSelect, WsMeter } from "./controls";
import { mixed } from "./meetingModels";
import "./ModelPicker.css";

import type { Download } from "./setupPlan";
type Props = ComponentProps<typeof WsSelect> & {
  packs: ModelPack[];
  download: Download | null;
  verifying: string | null;
  verification: Record<string, boolean>;
  runtime: boolean | null;
  displayBytes: (n: number) => string;
};
export const packBytes = (pack: ModelPack) =>
  pack.artifacts.reduce((n, a) => n + a.bytes, 0);

/** Share one small formatter set across the entire panel and every download tick. */
export function useDisplayBytes(language: string) {
  return useMemo(() => {
    const formatters = new Map<string, Intl.NumberFormat>();
    return (bytes: number) => {
      const divisor = bytes >= 1e9 ? 1e9 : bytes >= 1e6 ? 1e6 : 1;
      const unit =
        divisor === 1e9 ? "gigabyte" : divisor === 1e6 ? "megabyte" : "byte";
      let formatter = formatters.get(unit);
      if (!formatter) {
        formatter = new Intl.NumberFormat(language, {
          style: "unit",
          unit,
          maximumFractionDigits: 2,
        });
        formatters.set(unit, formatter);
      }
      return formatter.format(bytes / divisor);
    };
  }, [language]);
}

export function ModelPicker({
  packs,
  download,
  verifying,
  verification,
  runtime,
  displayBytes,
  options,
  ...field
}: Props) {
  const { t } = useTranslation();
  return (
    <WsSelect
      {...field}
      options={options.map((option) => {
        const pack = packs.find((pack) => pack.id === option.value);
        if (!pack) return option;
        const active = download?.id === pack.id;
        const status =
          verifying === pack.id || (active && download?.verifying)
            ? t("workspace.verifyingFiles", "Verifying files…")
            : active
              ? t("workspace.downloading")
              : verification[pack.id] === false
                ? t("workspace.modelDamaged")
                : pack.installed
                  ? t("workspace.installed")
                  : pack.staged_bytes
                    ? t("workspace.resume")
                    : pack.artifacts.length
                      ? t("workspace.download")
                      : t("workspace.unpublished");
        const details = [status];
        const bytes = packBytes(pack);
        if (bytes) details.push(displayBytes(bytes));
        if (mixed(pack.id))
          details.push(
            t(
              "workspace.mixedRequirement",
              "Hindi + English · Nemotron 3 and English translation",
            ),
          );
        if (runtime === false) details.push(t("workspace.runtimeMissing"));
        return { ...option, description: details.join(" · ") };
      })}
    />
  );
}

export function TransferStatus({
  download,
  displayBytes,
}: {
  download: Download;
  displayBytes: (n: number) => string;
}) {
  const { t } = useTranslation();
  const { downloaded, total, verifying } = download;
  const label = verifying
    ? t("workspace.verifyingFiles", "Verifying files…")
    : download.phase === "engine"
      ? t("setupFix.engine", "Downloading engine")
      : t("setupFix.weights", "Downloading model");
  return (
    <div className="ss-transfer">
      <small>
        <span role="status">{label}</span> · {displayBytes(downloaded)}
        {total > 0 && " / " + displayBytes(total)}
      </small>
      <small className="fn-install-hint">
        {t(
          "setupFix.reuse",
          "One total includes the required files. Completed downloads are reused.",
        )}
      </small>
      {total > 0 && (
        <WsMeter
          variant="progress"
          label={t("workspace.downloading")}
          value={downloaded / total}
        />
      )}
    </div>
  );
}
