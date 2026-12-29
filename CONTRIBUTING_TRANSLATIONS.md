# Translate the SilkScribe interface

Help someone recognize what will be recorded, what stays private and what will be copied. Translate interface text in the desktop app. Changing the app language changes the interface independently of the language people speak. Hindi–English meetings use English for the final translated transcript and generated notes regardless of the interface locale.

## Start with an existing locale

[English](src/i18n/locales/en/translation.json) is the source. The repository includes 17 interface locales. [Language metadata](src/i18n/languages.ts) defines their names, order and direction. [The reviewed list](src/i18n/reviewed-languages.json) currently includes English only. To see the others, open **Settings** → **General**, find **Appearance**, enable **Preview languages** and choose the **App language**. Preview coverage and native review can differ.

| Locale                                        | Codes                        |
| --------------------------------------------- | ---------------------------- |
| English                                       | `en`                         |
| Arabic, Czech, French, German, Italian        | `ar`, `cs`, `fr`, `de`, `it` |
| Japanese, Korean, Polish, Portuguese, Russian | `ja`, `ko`, `pl`, `pt`, `ru` |
| Spanish, Turkish, Ukrainian, Vietnamese       | `es`, `tr`, `uk`, `vi`       |
| Simplified and Traditional Chinese            | `zh`, `zh-TW`                |

1. Open `src/i18n/locales/<code>/translation.json`. Compare the relevant keys with English. Trace the key to its component if the action or audience is unclear.
2. Translate values, preserving the nested keys, variable names, component markers and punctuation needed by the interface. For example, `{{model}}` must appear unchanged in every translation that uses it.
3. Use natural, concise wording. Preserve product names, model identifiers, file extensions and keyboard labels. Keep **Stop and transcribe**, **Stop and save audio**, **Delete transcript** and **Keep transcript** distinct.
4. For counts, supply the plural forms the language requires. The checker uses `Intl.PluralRules` and recognizes `_zero`, `_one`, `_two`, `_few`, `_many` and `_other`. Test zero, one and a larger number.
5. Check [the writing guide](docs/copy-style-guide.md) and run the checks below.

## Add a new language

Create a language folder with an appropriate locale code. This example uses Dutch.

```sh
mkdir -p src/i18n/locales/nl
cp src/i18n/locales/en/translation.json src/i18n/locales/nl/translation.json
```

Add an entry to `LANGUAGE_METADATA` in `src/i18n/languages.ts`.

```ts
nl: { name: "Dutch", nativeName: "Nederlands" },
```

Set `direction: "rtl"` for right-to-left writing. The frontend discovers the JSON files automatically. Translate the copied values, adapt plurals and remove untranslated placeholders where English fallback is needed. Leave the locale in preview until a native speaker has reviewed the experience. After review, add its code to `src/i18n/reviewed-languages.json`. The tray matches the base language while the app checks exact locale codes. Check regional variants separately.

## Change English source text

Use `useTranslation()` and `t("key.path")` in React. When an existing English key changes, inspect the stale translations before committing. The pruning script compares with `HEAD` by default and can take another Git revision.

```sh
bun scripts/prune-locale-keys.ts --dry-run
bun scripts/prune-locale-keys.ts
git diff -- src/i18n/locales
```

Run pruning **before** adding fresh translations for changed keys. It removes stale keys and related plural families from other locales so the app can fall back to current English.

## Verify and submit

```sh
bun run check:translations
bun run check:translations -- --strict-missing
bun run lint
bun run build
```

The strict check also reports missing translations. The automated checks cannot judge native phrasing. Use the [development app](BUILD.md) to inspect onboarding, calendar choices, download progress, review prompts, private notes, draft previews and the tray. Try narrow windows, longer meeting titles, mixed-direction text and keyboard navigation. Restart the native app after changing tray translations.

Open a [pull request](https://github.com/Saransh-Sharma/SilkScribe/pulls) with the locale code, affected screens, test results and review status. Use fictional meeting data in examples.
