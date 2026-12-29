import React from "react";
import { useTranslation } from "react-i18next";
import "./ThemeSelector.css";
import { SettingContainer } from "../ui/SettingContainer";
import { useSettings } from "@/hooks/useSettings";
import type { ThemePreference } from "@/bindings";

interface ThemeSelectorProps {
  descriptionMode?: "inline" | "tooltip";
  grouped?: boolean;
}

export const ThemeSelector: React.FC<ThemeSelectorProps> = React.memo(
  ({ descriptionMode = "inline", grouped = false }) => {
    const { t } = useTranslation();
    const { settings, updateSetting } = useSettings();
    const groupId = React.useId();
    const currentTheme = settings?.theme ?? "system";

    const themeOptions: Array<{ value: ThemePreference; label: string }> = [
      {
        value: "system",
        label: t("settings.general.theme.options.system"),
      },
      {
        value: "light",
        label: t("settings.general.theme.options.light"),
      },
      {
        value: "dark",
        label: t("settings.general.theme.options.dark"),
      },
    ];

    return (
      <SettingContainer
        title={t("settings.general.theme.title")}
        descriptionMode={descriptionMode}
        layout="stacked"
        grouped={grouped}
      >
        <div
          className="ss-theme-options"
          role="radiogroup"
          aria-label={t("settings.general.theme.title")}
        >
          {themeOptions.map(({ value, label }) => (
            <label key={value}>
              <span className="ss-theme-card" aria-hidden="true">
                {value !== "dark" && (
                  <span className="ss-theme-color" data-palette="light">
                    <i />
                  </span>
                )}
                {value !== "light" && (
                  <span className="ss-theme-color" data-palette="dark">
                    <i />
                  </span>
                )}
              </span>
              <span className="ss-theme-caption">
                <input
                  type="radio"
                  name={groupId}
                  checked={value === currentTheme}
                  value={value}
                  onChange={() => void updateSetting("theme", value)}
                />
                {label}
              </span>
            </label>
          ))}
        </div>
      </SettingContainer>
    );
  },
);

ThemeSelector.displayName = "ThemeSelector";
