import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { locale } from "@tauri-apps/plugin-os";
import { LANGUAGE_METADATA, isReviewedLanguage } from "./languages";
import { commands } from "@/bindings";
import {
  getLanguageDirection,
  updateDocumentDirection,
  updateDocumentLanguage,
} from "@/lib/utils/rtl";

// Auto-discover translation files using Vite's glob import
const localeModules = import.meta.glob<{ default: Record<string, unknown> }>(
  "./locales/*/translation.json",
  { eager: true },
);

// Build resources from discovered locale files
const resources: Record<string, { translation: Record<string, unknown> }> = {};
for (const [path, module] of Object.entries(localeModules)) {
  const langCode = path.match(/\.\/locales\/(.+)\/translation\.json/)?.[1];
  if (langCode) {
    resources[langCode] = { translation: module.default };
  }
}

// Build supported languages list from discovered locales + metadata
export const SUPPORTED_LANGUAGES = Object.keys(resources)
  .map((code) => {
    const meta = LANGUAGE_METADATA[code];
    if (!meta) {
      console.warn(`Missing metadata for locale "${code}" in languages.ts`);
      return {
        code,
        name: code,
        nativeName: code,
        priority: undefined,
        reviewed: isReviewedLanguage(code),
      };
    }
    return {
      code,
      name: meta.name,
      nativeName: meta.nativeName,
      priority: meta.priority,
      reviewed: isReviewedLanguage(code),
    };
  })
  .sort((a, b) => {
    // Sort by priority first (lower = higher), then alphabetically
    if (a.priority !== undefined && b.priority !== undefined) {
      return a.priority - b.priority;
    }
    if (a.priority !== undefined) return -1;
    if (b.priority !== undefined) return 1;
    return a.name.localeCompare(b.name);
  });

export type SupportedLanguageCode = string;
const warnedMissingKeys = new Set<string>();

const warnMissingKey = (
  key: string,
  namespace = "translation",
  language = i18n.language || "unknown",
) => {
  const warningKey = `${language}:${namespace}:${key}`;
  if (!import.meta.env.DEV || warnedMissingKeys.has(warningKey)) return;

  warnedMissingKeys.add(warningKey);
  console.warn(`Missing i18n key: ${key}`, { language, namespace });
};

// Check if a language code is supported
const getSupportedLanguage = (
  langCode: string | null | undefined,
): SupportedLanguageCode | null => {
  if (!langCode) return null;
  const normalized = langCode.toLowerCase();
  // Try exact match first
  let supported = SUPPORTED_LANGUAGES.find(
    (lang) => lang.code.toLowerCase() === normalized,
  );
  if (!supported) {
    // Fall back to prefix match (language only, without region)
    const prefix = normalized.split("-")[0];
    supported = SUPPORTED_LANGUAGES.find(
      (lang) => lang.code.toLowerCase() === prefix,
    );
  }
  return supported ? supported.code : null;
};

// Initialize i18n with English as default
// Language will be synced from settings after init
i18n.use(initReactI18next).init({
  resources,
  lng: "en",
  fallbackLng: "en",
  saveMissing: import.meta.env.DEV,
  missingKeyHandler: (lngs, namespace, key) => {
    const language = Array.isArray(lngs) ? lngs.join(",") : String(lngs);
    warnMissingKey(key, namespace, language);
  },
  // i18next has already interpolated the inline default here. Replacing
  // missing values with their keys would expose internal names in onboarding.
  interpolation: {
    escapeValue: false, // React already escapes values
  },
  react: {
    useSuspense: false, // Disable suspense for SSR compatibility
  },
});

/**
 * The locale to show for a chosen language: the matching supported locale
 * when it's reviewed or preview languages are on, otherwise English.
 */
export const resolveAppLanguage = (
  language: string | null | undefined,
  previewLanguages: boolean,
): SupportedLanguageCode => {
  const supported = getSupportedLanguage(language);
  if (!supported) return "en";
  return previewLanguages || isReviewedLanguage(supported) ? supported : "en";
};

const applyLanguage = async (code: SupportedLanguageCode) => {
  if (code !== i18n.language) {
    await i18n.changeLanguage(code);
  }
};

// Sync language from app settings
export const syncLanguageFromSettings = async () => {
  try {
    const result = await commands.getAppSettings();
    if (result.status === "ok" && result.data.app_language) {
      await applyLanguage(
        resolveAppLanguage(
          result.data.app_language,
          result.data.preview_languages ?? false,
        ),
      );
    } else {
      // Fall back to system locale detection if no saved preference
      await applyLanguage(resolveAppLanguage(await locale(), false));
    }
  } catch (e) {
    console.warn("Failed to sync language from settings:", e);
  }
};

// Run language sync on init
syncLanguageFromSettings();

// Listen for language changes to update HTML dir and lang attributes
i18n.on("languageChanged", (lng) => {
  const dir = getLanguageDirection(lng);
  updateDocumentDirection(dir);
  updateDocumentLanguage(lng);
});

// Re-export RTL utilities for convenience
export { getLanguageDirection, isRTLLanguage } from "@/lib/utils/rtl";

export default i18n;
