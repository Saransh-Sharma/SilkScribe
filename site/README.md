# SilkScribe website

The site and desktop share lightweight React patterns adapted from [Rare UI](https://rareui.com). See the [source inventory](../docs/product/rare-ui-delivery.md) and [license](../src/ui/rare/LICENSE). The site build copies the notice to `rare-ui-license.txt`.

The [opening scene](./src/Welcome.tsx) offers two silent samples. **Explore a meeting** follows Sam’s promise at 09:05 into the notebook. **Try voice typing** opens the [reply to Mira](./src/VoiceTryout.tsx). Both work with a keyboard, mouse or touch. Neither requests device permissions.

Replay the sample meeting to write a private reminder. It stays visible during recording and review. The editable follow-up uses separate state. **Reset example** clears both edits. Download [the sample transcript](../docs/product/examples/launch-review.vtt) for the [Mac trial](../docs/product/local-testing.md).

The public site lives at [saransh-sharma.github.io/SilkScribe](https://saransh-sharma.github.io/SilkScribe/). Keep `macVersion` in `site/src/content.ts` pinned to the published DMG. Verify the download and the release notes before changing it. Update `installerBytes` and the URL and version checks in `site/tests/pages.spec.ts` with each installer release. Review the candidate labels in [the model guide](src/ModelGuide.tsx), Support, Privacy and [the testing notes](../docs/product/model-guide.md) at the same time. Keep historical scores tied to the tested version.

The six desktop previews in `site/public` use the app’s fictional fixture at 1160 × 740 in both themes. Set the clock to September 23, 2026, at 9:26 am for light and 6:32 pm for dark. Capture each screen with reduced motion after the fonts load. Keep real calendar data out of screenshots.

- Start with `/playwright/workspace-fixture.html?startup=fresh&empty=1&dictation=ready&fn&theme=light` for Welcome. Choose **Try voice typing** for Setup. For Recording, start again, add a private line and choose **Set up recording** and **Mic only**.
- Use `?calendar&recentMeeting&dictation=ready&fn&clipboard&theme=light` for Home and Search. Keep just the completed meeting in the fixture. Choose **Voice typing → Try your shortcut** for Voice. Repeat with `theme=dark`.

## Preview and test

Run from the repository root with Bun and a supported Node installation.

```sh
bun install --frozen-lockfile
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
- [Asset preparation](../scripts/prepare-site-assets.ts) runs before development and production builds. It copies the two A1 landscapes and sample transcript, generates icons, and makes 174 × 111 WebP thumbnails. Keep the full app previews available for zoom. The 1200 × 630 social preview shows the star and morning valley. Keep the sample's names, times and promises aligned with the site.
- [Prerendering](../scripts/prerender-site.tsx) writes content into each built HTML file. React hydrates it on load. Update each HTML entry's title, summary and sharing metadata alongside the page copy.

## Illustration and interaction

The website uses original landscape artwork and transparent botanical layers. [Scenery](./src/scenery.tsx) drives the sunset, breeze, swallows, boat and reflections with visibility observers and native scroll. [Cast](./src/cast.tsx) uses Botijo with a stable shape and color per name. The botijo-site alias pins the site to Botijo 0.2 for plush and gloss while leaving desktop avatars on the app version. Selecting Mira, Dev or Sam triggers a spin, nod or cheer through the SVG play method. Large faces follow the pointer. The question scene briefly uses the thinking pose before resuming eye tracking. A shared pause control covers scenery and faces. The operating system’s reduced motion preference keeps the notebook and captions accessible without movement.

[Story](./src/story.tsx) uses the interaction patterns of [Voice Note](https://www.rareui.com/components/voicenote) for a silent caption strip, [Theme Selector](https://www.rareui.com/components/themeselector) for language choices, and [AI Prompt Box](https://www.rareui.com/components/promptbox) and [Streaming Response](https://www.rareui.com/components/streamingresponse) for scripted questions with immediate, fully readable answers. The [walkthrough](./src/walkthrough.tsx) adapts [Task List](https://www.rareui.com/components/tasklist) for a private checklist. The site also uses the shared WeekStrip, GlowOrb, WorkSteps, SectionRail, DraftEnvelope, RecipeReel and RevealCard components. Keep the visible credits and license notice.

The four language samples are human-readable scripts in content.ts. They illustrate meaning and attribution. Only the Hindi and English setup links to the dedicated model workflow. Verify a conversion against the released app and a matching recording before presenting a script as measured output.

## Deployment settings

| Environment variable      | Pages repository variable | Behavior                                                                                                                      |
| ------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `SITE_BASE`               | `SITE_BASE`               | Asset base for Vite. Defaults to relative paths. Include the trailing slash for a subpath.                                    |
| `VITE_SITE_URL`           | `SITE_URL`                | Public HTTPS site root, including any base path. Sets canonical, page and social image URLs. Omit for a portable local build. |
| `VITE_SITE_APP_STORE_URL` | `SITE_APP_STORE_URL`      | Optional Apple listing. The link is hidden unless a supported HTTPS listing URL is present.                                   |

Only public values belong in site variables. The [Pages workflow](../.github/workflows/site-pages.yml) uploads `dist-site/` on matching changes to main or master, or on manual dispatch. A local build does not publish a site or release a desktop app. Verify the linked release's capabilities and edition before announcing it.

## Walkthrough checks

Compare the [opening frame](../docs/product/field-notes/website-welcome.jpg) and [short recording](../docs/product/field-notes/website-preview.mp4) with a 1360 × 850 browser. Check the same actions on a phone in landscape. Escape should close the meeting and return focus to its trigger. The link inside the sample should focus Sam’s selected line in view. The [Welcome](tests/welcome.spec.ts), [draft](tests/draft.spec.ts) and [voice](tests/voice-tryout.spec.ts) tests cover these paths.

The fictional calendar and the replay keep their own selections. During replay, selecting a day without a meeting disables the stage controls and offers a return to June 16. Review separates speaker matching, transcript and notes. The most recent story turn drives the initial source, while explicit citations and manual notebook choices take priority.

The six feature examples, the privacy diagram and the two app viewers are in [examples.tsx](./src/examples.tsx). The Search previews use the same fictional September calendar as Home. Open the calendar fixture in each theme and invoke Search to refresh `find-light.png` and `find-dark.png`. The viewer supports keyboard dismissal and zoom. The launch review in June is a separate example.

The four paper folds share vertex order in [scenery.tsx](./src/scenery.tsx). Check the flight at desktop widths and the plane, boat and envelope on the lake at both phone and desktop widths. Check the lights against the farmhouse if replacing the valley illustration. Pause and reduced motion must keep every source accessible. The [journey styles](./src/journey.css) also reserve the translation's space before reveal.

## Publishing a new Mac download

1. Verify the [published release](../docs/direct-download-release.md#verification) in a signed-out request. Check the DMG, its version and its SHA-256 digest. The stage can contain several archives that look like downloads. Visitors need the file ending in `_aarch64.dmg`.
2. Change `macVersion` in [content.ts](src/content.ts) and the expected direct download and release notes URLs in [the browser tests](tests/pages.spec.ts). Review the root README, support and privacy copy together. Set `installerBytes` beside `macVersion` to the verified DMG byte count or leave it null to hide the size. Keep this figure separate from [optional feature transfers](../docs/product/engine-downloads.md).
3. Run `bun run build:site` and `bun run test:site`. Check the two **Download for Mac** links and the release notes in the generated HTML. They should work before JavaScript loads.
4. Merge to `main`. Confirm **Deploy Site** succeeded for the corresponding commit and inspect the live home, support and privacy pages. Validate both live download links against the published DMG. A successful local preview does not confirm deployment.
5. If a link points to a missing asset, restore the last verified site version while investigating. Keep previous engine download URLs available to the installed apps that reference them.
