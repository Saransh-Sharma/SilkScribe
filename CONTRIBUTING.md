# Contributing to SilkScribe

SilkScribe is a personal meeting notebook with voice typing. A useful change helps someone capture an idea, find what was actually said or share the right part of a conversation. The recording, private writing and generated draft have different audiences. Keep those distinctions clear in code, tests and copy.

## Start with a small example

1. Search [issues](https://github.com/Saransh-Sharma/SilkScribe/issues) and [pull requests](https://github.com/Saransh-Sharma/SilkScribe/pulls), including closed work. Link earlier decisions and explain what changed if you revisit one. For larger features, gather feedback on the workflow before committing to a new interface.
2. Fork the repository, then run the commands below with your GitHub username. See [BUILD.md](BUILD.md) for tools and native dependencies.

```sh
git clone git@github.com:YOUR_USERNAME/SilkScribe.git
cd SilkScribe
git remote add upstream https://github.com/Saransh-Sharma/SilkScribe.git
git switch -c feature/your-change
bun install --frozen-lockfile
bun run dev
```

3. Open the [synthetic meeting](http://localhost:1420/playwright/workspace-fixture.html). Try editing a passage, reopening a citation and switching meetings during an operation. The fixture simulates the desktop bridge. Stop Vite before starting `bun run tauri dev`.
4. For actual inference, audio, storage or permission work, follow the [native testing walkthrough](docs/product/local-testing.md). Use an isolated profile, fictional content and recordings you have permission to process.

## Where to make a change

| Workflow                                            | Interface                                     | Native implementation                                                               |
| --------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------- |
| Home, meeting setup, transcript and editor          | `src/components/workspace/`                   | `src-tauri/src/workspace/`                                                          |
| Calendar setup, reminders and joins                 | `src/components/workspace/` and onboarding    | `src-tauri/src/calendar.rs`, `calendar/` and `call_watch.rs` under `src-tauri/src/` |
| Voice typing, shortcuts and audio devices           | `src/components/settings/` and `src/overlay/` | `src-tauri/src/managers/`, `audio_toolkit/` and `settings.rs`                       |
| Meeting capture, local screen evidence and speakers | Workspace recording controls                  | `src-tauri/swift/`, `src-tauri/meeting-core/` and `workspace/screen.rs`             |
| English translation, notes, chat and recipes        | Transcript, Notes, Chat and Recipes           | `src-tauri/workers/` and `workspace/{hinglish,grounding,recipes,worker}.rs`         |
| Website, copy and product guides                    | `site/` and `docs/product/`                   | `scripts/prepare-site-assets.ts` and `scripts/prerender-site.tsx`                   |

See [AGENTS.md](AGENTS.md) for more entry points and [the worker guide](scripts/local-models/README.md) for model packaging.

## What to protect

- **Control over capture.** A reminder, a calendar link and an active recording are separate states. Verify permission denial, pause, stop, target loss and recovery. Keep raw window frames out of logs, fixtures and storage.
- **Private writing.** Scope questions and recipes to the chosen sources. Check speaker corrections, redactions and subsequent edits against saved answers, citations and export previews. A draft should remain available for review without sending anything.
- **Evidence.** Use stable, revision-aware source references. A valid passage ID can still support the wrong conclusion. Include examples with retractions, changed dates and uncertain owners. For Hindi–English speech, check the final English meaning and the speaker label separately.
- **Resource use.** Preserve cancellation, progress, foreground capture and saved work. Avoid speculative model loads. Report actual device, model revision, input duration, pressure and cold or warm state for performance claims. See [timing instructions](scripts/local-models/APP-TIMING.md).
- **Choice of network access.** Keep meeting inference local. Show when a download, connected calendar, external client or optional dictation cleanup provider is involved. Avoid background requests for features the person has not chosen.

## Verify the change

Use the [test commands](BUILD.md#verify-a-change) for the affected layers. Include a regression test with the failure case. Browser tests exercise the UI with fixtures. Native tests check persistence and business logic. A real Mac run is important for input devices, permissions and downloaded packs. Record any steps you could not exercise.

- **Rust** — Use explicit error handling, readable names, bounded inputs and documentation for public APIs. Run `cargo fmt` and Clippy in `src-tauri`. Regenerate `src/bindings.ts` from the Rust tests when commands or serialized types change.
- **TypeScript** — Use strict types, focused functional components, hooks and existing UI patterns. Keep keyboard and screen reader access intact. Add interface text through [translations](CONTRIBUTING_TRANSLATIONS.md).
- **Workers** — Run `bun run test:workspace-worker`. Rebuild changed worker bundles before native testing. Use [paired evaluation](scripts/local-models/QUALIFICATION.md) to compare model outputs on the same inputs.
- **Website** — Run `bun run build:site`, then `bun run test:site`. Check the prerendered pages with `bun run preview:site`. Verify links, keyboard focus, mobile layouts and reduced motion. Follow the [copy guide](docs/copy-style-guide.md).
- **Packaging** — Run `bun run test:build-cli` and `python3 -B -m unittest discover -s scripts/release -v`. Keep release secrets outside the repository.

## Submit a pull request

Keep commits focused. Conventional prefixes include `feat:`, `fix:`, `docs:`, `refactor:`, `test:` and `chore:`. Stage the intended files only. Update your branch with upstream changes before submitting.

```sh
git fetch upstream
git rebase upstream/main
git push -u origin feature/your-change
```

Open a [pull request](https://github.com/Saransh-Sharma/SilkScribe/pulls). Explain the user journey, link related feedback, document tests and any compatibility or migration effects, and include synthetic screenshots for visible changes. Disclose whether AI assisted the work, which tools you used and how much of the change they produced.

## Report a problem or suggest an improvement

Include the build or commit, platform and OS, hardware, model names, reproduction steps, actual result and expected result. Say whether the problem occurred during capture, transcription, speaker detection, translation, note generation or export. For a feature request, explain the task and what makes it difficult today.

Remove real meeting content, names, calendar links, provider tokens and local paths from diagnostics. Use a fictional reproduction whenever possible. Keep feedback specific and respectful. Changes to guides, translations, error messages and accessibility are welcome.

Contributions to the application use the [MIT license](LICENSE). Models, runtimes and third-party assets retain their own licenses.
