# SilkScribe website

The site lets someone walk through a fictional launch review before installing the app. Pick a decision, inspect the speaker's words, switch to the transcript and read a follow-up. The recipe picker shows how the same conversation changes with a different question. Visitors can download [the exact transcript](../docs/product/examples/launch-review.vtt) for the [desktop trial](../docs/product/local-testing.md).

## Preview and test

Run from the repository root with Bun and a supported Node installation.

```sh
bun install --frozen-lockfile
bun run site:assets
bun run site:dev
```

Visit the local address Vite prints. The development server mounts the React pages in the browser. To check the actual static HTML, build and preview the output.

```sh
VITE_SITE_URL=https://silkscribe.app bun run build:site
bunx playwright install chromium
bun run test:site
bun run preview:site
```

The tests start their own preview on port 4299. They exercise the mobile menu, keyboard controls, source links, recipes, navigation, download integrity, horizontal fit and readable HTML with JavaScript disabled. Rebuild after editing the site before running the tests.

## What to change

- [Home](./src/marketing-page.tsx) contains the walkthrough and product overview. [Content](./src/content.ts) holds fixed fictional examples and outbound destinations. These examples never capture audio, contact a model or request access to a library.
- [Support](./src/support-page.tsx) covers setup and recovery. [Privacy](./src/privacy-page.tsx) describes local data, optional connections and deletion. Review both when capture, storage, providers or export behavior changes.
- [Shared components](./src/shared.tsx), [styles](./src/site.css) and the [mount helper](./src/mount.tsx) serve all three pages. Preserve the heading, navigation, focus order, reduced motion and narrow layouts.
- [Asset preparation](../scripts/prepare-site-assets.ts) generates the icons, social preview and downloadable sample. Update the source [preview image](../docs/product/meeting-preview.png) only with fictional content. Keep the sample's names, times and promises aligned with the site.
- [Prerendering](../scripts/prerender-site.tsx) writes content into each built HTML file. React hydrates it on load. Update each HTML entry's title, summary and sharing metadata alongside the page copy.

## Deployment settings

| Environment variable      | Pages repository variable | Behavior                                                                                                                      |
| ------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `SITE_BASE`               | `SITE_BASE`               | Asset base for Vite. Defaults to relative paths. Include the trailing slash for a subpath.                                    |
| `VITE_SITE_URL`           | `SITE_URL`                | Public HTTPS site root, including any base path. Sets canonical, page and social image URLs. Omit for a portable local build. |
| `VITE_SITE_APP_STORE_URL` | `SITE_APP_STORE_URL`      | Optional Apple listing. The link is hidden unless a supported HTTPS listing URL is present.                                   |

Only public values belong in site variables. The [Pages workflow](../.github/workflows/site-pages.yml) uploads `dist-site/` on matching changes to main or master, or on manual dispatch. A local build does not publish a site or release a desktop app. Verify the linked release's capabilities and edition before announcing it.
