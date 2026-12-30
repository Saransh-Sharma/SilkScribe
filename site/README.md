# SilkScribe website

The site and desktop share lightweight React patterns adapted from [Rare UI](https://rareui.com). See the [source inventory](../docs/product/rare-ui-delivery.md) and [license](../src/ui/rare/LICENSE). The site build copies the notice to `rare-ui-license.txt`.

The site lets someone walk through a fictional launch review before installing the app. Start at the finished notes, inspect the source of a decision or replay the example from the calendar through recording, review and a follow-up draft. Every step waits for a visitor to advance. The recipe picker shows how the same conversation changes with a different question. Visitors can download [the exact transcript](../docs/product/examples/launch-review.vtt) for the [desktop trial](../docs/product/local-testing.md).

The public site lives at [saransh-sharma.github.io/SilkScribe](https://saransh-sharma.github.io/SilkScribe/). Keep `macVersion` in `site/src/content.ts` pinned to the published DMG. Verify the download and the release notes before changing it. Update the URL checks in `site/tests/pages.spec.ts` with each installer release.

The Home previews in `site/public/home-{light,dark}.png` show the fictional calendar fixture at 1160 × 740. To refresh them, open `/playwright/workspace-fixture.html?calendar&dictation=ready&theme=light` and its dark equivalent in the development server. Keep real calendar data out of screenshots.

## Preview and test

Run from the repository root with Bun and a supported Node installation.

```sh
bun install --frozen-lockfile
bun run site:assets
bun run site:dev
```

Visit the local address Vite prints. The development server mounts the React pages in the browser. To check the actual static HTML, build and preview the output.

```sh
VITE_SITE_URL=https://saransh-sharma.github.io/SilkScribe/ bun run build:site
bunx playwright install chromium webkit
bun run test:site
bun run preview:site
```

The tests start their own preview on port 4299. They run against Chromium and WebKit and exercise the mobile menu, keyboard controls, source links, recipes, navigation, download integrity, horizontal fit and readable HTML with JavaScript disabled. Rebuild after editing the site before running the tests.

## What to change

- [Home](./src/marketing-page.tsx) contains the product overview and [interactive walkthrough](./src/walkthrough.tsx). [Content](./src/content.ts) holds fixed fictional examples and outbound destinations. These examples never capture audio, contact a model or request access to a library.
- [Support](./src/support-page.tsx) covers setup and recovery. [Privacy](./src/privacy-page.tsx) describes local data, optional connections and deletion. Review both when capture, storage, providers or export behavior changes.
- [Shared components](./src/shared.tsx), [styles](./src/site.css) and the [mount helper](./src/mount.tsx) serve all three pages. The [interaction components](../src/ui/rare) are also used in the Mac app. Preserve the heading, navigation, focus order, reduced motion and narrow layouts.
- [Asset preparation](../scripts/prepare-site-assets.ts) generates the icons, social preview and downloadable sample. Update the source [preview image](../docs/product/meeting-preview.png) only with fictional content. Keep the sample's names, times and promises aligned with the site.
- [Prerendering](../scripts/prerender-site.tsx) writes content into each built HTML file. React hydrates it on load. Update each HTML entry's title, summary and sharing metadata alongside the page copy.

## Deployment settings

| Environment variable      | Pages repository variable | Behavior                                                                                                                      |
| ------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `SITE_BASE`               | `SITE_BASE`               | Asset base for Vite. Defaults to relative paths. Include the trailing slash for a subpath.                                    |
| `VITE_SITE_URL`           | `SITE_URL`                | Public HTTPS site root, including any base path. Sets canonical, page and social image URLs. Omit for a portable local build. |
| `VITE_SITE_APP_STORE_URL` | `SITE_APP_STORE_URL`      | Optional Apple listing. The link is hidden unless a supported HTTPS listing URL is present.                                   |

Only public values belong in site variables. The [Pages workflow](../.github/workflows/site-pages.yml) uploads `dist-site/` on matching changes to main or master, or on manual dispatch. A local build does not publish a site or release a desktop app. Verify the linked release's capabilities and edition before announcing it.
