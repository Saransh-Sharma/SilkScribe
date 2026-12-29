# Rare UI for SilkScribe

**Design and engineering plan · accepted · baseline 2a59ea6**

[Delivery and measured results](./rare-ui-delivery.md) · [Visual storyboard](./rare-ui-storyboard.html) · [All 37 component decisions](./rare-ui-component-review.md) · [Current feature map](./personal-feature-map.md) · [Trial guide](./local-testing.md)

## The experience to aim for

You open a meeting from a date, write a question, and click Record. The same warm light is visible at the top of the note and at the edge of the screen. It settles when you pause. When you stop, the light gives way to a short account of what the Mac is doing. You can still write. Open a decision to hear its source. When you ask for a follow-up, a sheet of paper unfolds with a draft you can check before copying.

The website lets someone try this sequence with the fictional launch review before installing anything. Keep its current promise, “Meeting notes you can check.” The primary interaction is discovering what was actually said. The animation is secondary.

**Approved scope** is 21 distinct [Rare UI components](https://www.rareui.com/components) across 17 desktop and 12 website applications, including eight shared components. Add them in small groups so recording can ship independently of the website and the rest of the app. The matrix distinguishes these commitments from experiments. [Track implementation and verification](./rare-ui-delivery.md). Model defaults and provider behavior stay unchanged.

### What changes first

1. **Recording** gets the full Glow Orb, a compact matching indicator and honest quiet, paused, saving and attention states. The capture engine stays in charge.
2. **Decision review** gets a better audio transport, source navigation and a clear separation between spoken words and shared-screen evidence.
3. **The website** gets an interactive recording replay inside the current example, selectable sources on phones, a draft envelope and a short recipe reel.
4. **Personal organization** gets the calendar, folder stacks, quieter navigation and a prompt box that keeps the user's selected meeting context.
5. **All other moments** get small, specific improvements like setup progress, model choices, visible recovery and copy confirmation. Introduce the Scratch Card only where it can be skipped.

## Review evidence

I examined the current React entries, Rust capture and overlay boundaries, native level reporting, CSS and fixture tests. I rendered the existing desktop fixtures and site in Chromium with reduced motion. Measurements below are CSS pixels on sample content. They are baselines for a future comparison, not a claim of native performance or field accuracy.

| Existing surface | Finding | Design consequence |
| --- | --- | --- |
| Home at 1160 × 776 | The sidebar is 192 wide. The central column is 700 wide. The composer is anchored below the agenda. | Put the calendar behind a view switch. Avoid another permanent dashboard row or a growing dock. |
| Record setup | Permissions, capture source, title, consent, screen context and four presets already compete for space. | Keep presets one click away. Place the richer picker under Engines and options. Keep Start recording in reach. |
| Recording at 1160, 770 and 600 wide | The bar measured 968 × 99, 605 × 131 and 468 × 133 with the reminder. The selected note repeats a generic recording banner above the editor. | Substitute the dot, group the controls, and reclaim the redundant strip when its only content is the same state. Retain unique warnings. |
| Meeting panel | Native bounds are 64 × 64 collapsed and 384 × 520 expanded. The trigger is 44 × 44. The expanded card measured 368 × 504. | Keep its anchor, hit target and geometry fixed. Design the halo inward with space for focus. |
| Dictation | Separate 400 × 116 native window. One rendered pill was 300 × 62. It receives 16 signal buckets and already has a GPU renderer and fallback. | Share a visual language. Do not start another continuous renderer on top of the waveform. |
| Transcript and Recipes | The transcript already supports editing, source jumps, playback and Botijo identities. Discover already offers filters, a grid and a list. | One player, one active person, one optional fast picker. Preserve complete views. |
| Website at 1440 wide | The example starts at y=488 and measures 956 × 535. The quotation occupies about 406 px beside the notes. | Keep the existing split view and convert its decorative waveform area into useful evidence. |
| Website at 375 × 812 | The example begins at y=486 and the quotation starts at y=874. The recipe section is about 1082 high. | Show the quote immediately below the selected row on mobile. Replace stacked recipe controls with a compact selector. No second hero. |

### Design rules

- Keep the ivory, berry, warm gold, charcoal, editorial serif and local Manrope. Map desktop tokens from [theme.css](../../src/theme.css) and web tokens from [site.css](../../site/src/site.css). Use the screenshot for interaction ideas. Keep SilkScribe's typography, light canvas, system dark appearance and existing app icon.
- Aim for one area of sustained movement in view. Use the full glow in the floating control. The main bar is a restrained, sampled ring. In a replay the quotation takes precedence over decorative activity. Reading and editing surfaces settle completely.
- Use 120–180 ms for a selection, 180–240 ms for a disclosure and at most 420 ms for the one-time draft reveal. State text and controls update immediately. Interrupt transitions on new input. No entrance sequence can delay typing, Escape, Pause or Stop.
- Preserve target geometry through hover, selection, long labels and increased text size. Use tabular digits for changing time. Avoid animated width changes in toolbars. Every change has a text or shape equivalent. Honor OS motion preferences on first render and live changes.
- Keep the existing Botijo avatars and sound preferences. Turn off new component ticks. Do not play confirmation sounds into a meeting or add a second tone to an existing cue.

## 1. Make recording instantly understandable

### Three views of one action

**Floating meeting control.** Replace only the ring and core inside the [existing button](../../src/meeting-orb/MeetingOrb.tsx). Start with a 20–22 px pearl core and an inner halo capped around 40 px. Keep the 44 px hit box, focus outline, pin marker, drag area, existing 150 ms hover delay, 350 ms exit grace, 160 ms collapse and 4 px drag threshold. Preserve the 64 px transparent panel. Expanded mode keeps the control in the same screen position. Maintain keyboard/tap pinning where focus is available, open notes, follow-latest behavior, copy consent, pause/resume and stop. The [native panel](../../src-tauri/src/meeting_orb.rs) is non-activating on Mac. Provide all essential controls in the main window and verify focus using the real app.

**Main window.** Keep the [recording bar](../../src/components/workspace/Workspace.tsx) available across navigation. A 16 px core sits in a 24 px reserve beside the state and timer. Give Mic and Computer separate labels, status and meters. Preserve the different outcomes of Stop and transcribe and Stop and save audio. When the note is elsewhere, keep Open notes in reach. At narrow widths break intentionally after Pause. Keep both stop actions in a second row followed by a full-width consent or error line. Do not collapse Stop into a menu. Test the editor with the first-minute reminder present and absent.

**Voice typing.** Use the same pearl ring for the leading state icon in [RecordingOverlay](../../src/overlay/RecordingOverlay.tsx). Start with the existing waveform as the only continuously animated element. Trial a simpler glow with the GPU stage unmounted in a development comparison. Prefer it only if dictation timing, clarity, GPU use and fallback improve. Retain shortcut modes, hands-free lock, command, edit/write labels, partial text, silence warning, cancel eligibility, top/bottom positioning and real paste outcomes. Dictation is a separate session and must never advance meeting controls.

### Recording state contract

Use small pure mapping functions with fixture inputs. Each window keeps its current event/command adapter. Share the **state rules and visuals** across webviews, without assuming React context or an in-memory store crosses a window boundary. Keep capture phase, source health, live preview and screen analysis separate. A screen warning cannot change the recording light to stopped.

| Verified condition | What the person sees | Controls and safeguards |
| --- | --- | --- |
| Hidden or no active meeting | No active light or animation | Release listeners for disposable effects. No recording state carried to the next document. |
| Reminder, call detected or Join | Quiet calendar glyph, time, choice when calls overlap | Open, Join and Start recording remain different. No glow, timer, mic permission or screen access from a reminder alone. |
| Starting | Hollow stationary ring and “Starting…” | Debounce the request. Show permission errors and retry. Wait for a valid capture document. |
| Recording, quiet | Solid recording dot in a steady ring, “Recording”, elapsed time | Silence is valid. No manufactured speech, auto-stop or automatic speaker change. |
| Recording, signal | Warm berry/gold edge follows observed amplitude, separate mic and computer meters | Pause, both stop choices and Open notes. The level never determines the speaker's name. |
| Dictating during a call | “Meeting mic paused for voice typing”, a slashed mic and independent computer meter | Zero only the meeting mic contribution while gated. Preserve computer audio, the dictation lock state and the ability to stop the meeting. |
| Preview behind, unavailable or screen disabled | Small separate caption or screen notice | Recording remains accurate. Preserve timestamped evidence and the selected-window scope. No second orb. |
| Pause or resume requested | Immediate “Pausing…” or “Resuming…” with stable control dimensions | Ignore repeated click while the command is pending. Adopt the acknowledged state, or restore the last confirmed state with the error. |
| Paused | Static amber pause bars, frozen capture time, zero levels | Resume or stop. Verify frame analysis has paused. Never animate a live signal here. |
| Stop or save requested | Extinguish the responding edge. Show “Saving audio…” with a short settling arc | One command. Keep the chosen outcome visible. Saving alone ends at saved audio. Transcription moves into the job view. |
| Status late or capture failure | Neutral attention mark and “Checking recording…” for missing status, explicit error for a confirmed failure | Keep the last known state clear. Never infer stopped from silence or lost IPC. Preserve working stop/recovery controls and error text. |
| Finished or interrupted | No recording pulse. Show the saved item, real job stage, retry or recovery | Clear signal history and stale pin/preview data for that session. A failed notes job must leave a usable transcript accessible. |

**Priority.** Reject stale document or session updates first. Honor confirmed hidden/prompt lifecycle separately. For an active document, retain a capture error even during pending stop. Then resolve finishing, requested control state, acknowledged pause and recording. Gating modifies the microphone only. A failed button command gets its own message. A later background job never reactivates the light.

**Critical implementation finding.** [Rust meeting status](../../src-tauri/src/workspace/live.rs) is emitted about once a second and a tick can be skipped while the capture lock is held. The main workspace also polls once a second. [Swift](../../src-tauri/swift/meeting_capture.swift) provides bounded microphone and computer levels. The existing floating maximum includes the mic even when its separate meter is gated. The [upstream Glow Orb](https://www.rareui.com/components/gloworb) can generate a simulated envelope if a level is omitted. That is unacceptable in a real recorder.

- First version takes the latest observed level, clamps non-finite or missing values to zero and sets the gated mic to zero **before** computing the maximum. Use zero while paused, stopped, errored or without a current sample. Supply a finite level even on the first paint. Remove the demonstration envelopes. Never use the upstream speaking state to indicate recording, translation or playback.
- Treat the one-second values as **coarse activity**. Give a fresh reading a short ease and settle. Do not invent syllables between ticks. After three missed ticks, flag the status as stale and reconcile from the existing snapshot or poll. Scope late promises by document and operation generation. Clear the previous maximum on pause, target switch, restart and hide.
- Only if the visual trial needs faster feedback, prototype a separate **meter-only** event. Reuse the existing capture tap, timestamp updates at source and publish two bounded numeric levels plus session identity, sequence and gate state at up to 10–12 Hz. Coalesce to the latest sample. Do not send audio buffers, increase disk writes, acquire the capture lock per animation frame or speed up the whole status poll. Fall back to coarse readings if the channel is absent. No new permission or speech worker.
- Upstream renders a div and a live status. Make its decorative root valid inside a button, suppress the inner live region, and announce meaningful transitions through a single owner. Remove the broad status role around ticking controls if it causes repeated announcements. Use an accessible label on each meter and keep the clock out of live announcements. Error announcements win.
- Use CSS or a tiny leaf ref for the compact signal. Under reduced motion use a static state icon and readable meters. On hidden, paused, inactive, low-power or pressured surfaces stop animation work. Do not mount separate animated glows for every row, speaker or background job.

### What follows the stop button

Keep [progress merging](../../src/components/workspace/progress.ts) and [WorkProgress](../../src/components/workspace/WorkProgress.tsx) authoritative. Render the subset of stages applicable to the selected workflow. A mixed speech meeting may show Preparing audio → Separating speakers → Transcribing → Translating to English → Writing notes → Ready. Imports have no recording step. Pasted text has no audio or speaker-separation phase. Save-only and transcript-only jobs end earlier.

| Work | Feedback | Recovery |
| --- | --- | --- |
| Pack download or verification | Actual transferred bytes and total if available. Verification has its own label. | Cancel and resume through the downloader. Distinguish a corrupt or missing file from a running model. |
| Installed model loading | Model name, task and elapsed time after a short delay. No fabricated percentage. | Use the existing memory assessment and show the actual reason for a wait. Keep note editing available. |
| Transcription and translation | Stage position plus completed/total when supplied. No invented ETA. | A new attempt resets the stage. Reject old revision, stage or attempt events. Preserve partial or earlier usable results. |
| Questions, recipes and notes | Real source-read counts from [Generation](../../src/components/workspace/Generation.tsx), then a stable status until validation finishes. | Cancel safely. Preserve the draft. Show a retry or a missing-evidence explanation. Never animate invented words into the answer. |

Opening a picker, hovering, scrolling, previewing a recipe, playing a website demo or entering setup must trigger **zero model loads**. Keep residency and eviction policy in the existing backend. Never claim RAM was reclaimed based on a timer or installed file size.

## 2. Desktop journeys and handoffs

### First launch, calendar and Home

1. Keep [CalendarFlow](../../src/components/workspace/CalendarFlow.tsx) immediate. Use Step Player as a controlled breadcrumb for the actual path. Get started → source → selection or import preview → reminders → Home. Skip jumps to reminders. Join a meeting now goes directly to a note. Set up voice typing remains independent. No autoplay, fake completion, recording or forced sign-in.
2. Replace the fictional agenda illustration with a legible sample week using the calendar's day treatment. Label sample data. Hide it as soon as real calendar selection begins. Show Google and Microsoft availability from the build. Keep OAuth in the system browser. Preserve Mac calendars, file snapshot, private subscription, decline, cancel, reconnect, account removal, disabled choices and permission explanations.
3. On Home, [Agenda](../../src/components/workspace/Personal.tsx) stays list-first with a Calendar toggle. Derive day markers from **existing selected events** grouped by local day. Use a named day button with a count, a today marker and a selected state. The same list below retains invitation title privacy, separate Join/Open actions and the exact occurrence ID. No new calendar fetch for each cell. Avoid a month full of false empty dates when the source has a limited horizon. Label the loaded range and lock or dim out-of-range days with a reason.
4. For overlaps show a count and list sorted occurrences. Preserve the calendar's existing choices for all-day events, repeated series, muted events and duplicates. Exercise midnight, daylight-saving changes, week start, travel, renamed calendars, refresh failure and one-item imports. Date selection must survive a refresh unless its range disappears. Offer Today. Keep the expanded calendar collapsible in narrow windows.
5. The reminder bell is a route to calendar settings and existing reminder state. It must never request access on hover. Use a separate, static Needs attention count with one brief transition after a real change. Keep the item list and remedies obvious.

### Navigation, personal library and settings

- Put Hook's marker under the selected item in the existing sidebar, never across the text. A pending editor save must complete before a destination becomes selected. Preserve Back, folder context, filters and keyboard shortcuts. In compact mode avoid swinging or widening hit targets.
- Introduce Folder component in [FolderPicker](../../src/components/workspace/FolderPicker.tsx) and the folder directory. Render a tiny stack of neutral sheets only for visible entries. An empty folder is empty. Membership count comes from an existing query, never from fetching every document. Preserve multi-folder membership, bulk move, cancel, rename collisions and deletion semantics. People and Companies keep their own identity icons.
- Keep Library filters, transcript search, selection, batch counts and keyboard focus stable. Use the same short status treatment for loading and recovery. Never replace live results with a reel. Do not animate hundreds of rows or reveal text from private notes in previews.
- Replace the visual layer of [ThemeSelector](../../src/components/settings/ThemeSelector.tsx) while retaining controls for system, light and dark. Keep the current theme store and webview synchronization. Reserve the optional Scratch Card for the existing practice flow to reveal **the user's configured shortcut**. Show the actual shortcut in ordinary setup regardless of the card. Disable the exercise if no shortcut exists.
- Keep destructive actions explicit. Soft deletion may get motion after acknowledgement. Permanent delete, redaction and audio removal keep scope and confirmation. A failed deletion never transitions to success. Restyle the one Sonner host, preserve Undo and keep errors readable without a timer.

### Record setup, model manager and screen context

- Keep the four quick presets first. Inside Engines and options, adapt Model Picker to show **recommended for Hinglish**, install state, version or size when available, and the applicable compatibility reason. Use [meetingModels](../../src/components/workspace/meetingModels.ts) and the existing setup storage. A model preview is separate from selection. Installing is an explicit action.
- Indic-Transcribe Flex stays recommended for spoken Hindi-English. Maya and Trelis remain selectable. Keep language and speaker constraints, English output, Nemotron and translation requirements, and the independent dictation preview. Do not add a script selector, arbitrary quality scores or unsupported memory estimates. Explain that changing the engine affects final transcription and imports.
- Distinguish Installed, Downloading, Verifying, Loading, In use and Unavailable only when known. Surface the actual missing worker, unsupported platform, disk or memory constraint. Offer a smaller compatible option without silently changing the model. Show a plain dropdown if a richer control fails. Keep dictation models separate in [ModelsSettings](../../src/components/settings/models/ModelsSettings.tsx).
- In [ScreenContext](../../src/components/workspace/ScreenContext.tsx) put a compact text status near the source control for off, choosing, selected, paused, permission lost and analysis unavailable. Preserve targeted Zoom, Meet and Teams selection. Require manual resolution of ambiguity. If the window disappears, suppress old evidence and offer reselection. Distinguish text reading from optional SmolVLM interpretation. Keep evidence as timestamped text with provenance. No decorative screenshots, retained thumbnails or cross-meeting identity.

### Notes, people, playback and review

- When recording begins, keep first focus in Your notes. Pause and resume cannot steal the caret. Live captions and the selected voice remain secondary. Keep Botijo's current identity mapping. Only the active, visible avatar may animate briefly. Names stay editable, numbered when ambiguous and scoped to the meeting. Screen cues require repeated agreement with audio. Manual corrections take precedence.
- Use Task List's checkmark feedback inside the existing [private editor](../../src/components/workspace/UserNotes.tsx). Keep the editor DOM, selection, nested lists, pasted images, IME, undo and save queue. No moving completed items under the pointer. Keep generated action items read-only unless an explicit action places them in personal notes. Avoid creating a parallel task database.
- Use [AudioPlayer](../../src/components/ui/AudioPlayer.tsx) as the sole media owner. Voice Note receives the real play state, duration, position, speed and seek callbacks. The design may use a simple progress track first. Use a waveform only if bounded peaks already exist or can be provided cheaply without opening the entire recording. Never decode an hour of audio to decorate a button. No players in every transcript row.
- Preserve [Transcript](../../src/components/workspace/Transcript.tsx) distinctions. An explicit timed citation may seek an available recording. Search can focus a passage without playing. A pasted VTT can scroll to time with no playback controls. Deleted or missing audio, unplayable format, loading failures and missing timestamps all keep text useful. Keep corrections, comparison and source-version warnings above the transport.
- Use Rail TOC for long generated notes and real review headings, initially with at least four navigable sections and space to spare. On narrow views use a labeled Jump to menu. Account for the sticky recording bar. Keep selection across ordinary updates. On a new note revision rebuild anchors after validation. Distinguish spoken and screen evidence. Preserve Return to source, close, focus restoration and edit state.

### Chat, 53 recipes, draft review and export

- Apply the Prompt Box shape to [AskPanel](../../src/components/workspace/AskPanel.tsx) and live questions without merging their data paths. Show scope, selected document count, date or folder and private-text opt-in adjacent to the input. Preserve Command/Ctrl-K, slash recipes, arrows, Escape, Shift-Enter, IME composition, stop and failed-send recovery. Live questions remain temporary and limited to available captions. No implicit external query.
- Keep Discover, My recipes, search, grid/list, category filters, favorites, personal copies, editing, testing, sources, remove/undo and return position in [RecipesPage](../../src/components/workspace/RecipesPage.tsx). Adapt Orbit List for an optional compact picker of up to five favorite or recent items in [QuickRecipes](../../src/components/workspace/RecipePanel.tsx), with a link to all recipes. If fewer than three, show plain rows. Keep the slash menu a flat keyboard list.
- The reel centers the selected name and keeps the neighboring choices readable. A deliberate click or arrow changes preview only. Enter opens details. Running a recipe is a separate command. No snapping a parent scroll view, auto-selection of sources, endless duplicates, ticking or model load. Fall back to a select/list under reduced motion or high zoom.
- Apply the envelope only to email-shaped drafts. Start closed while waiting for the requested output. Open once after evidence and privacy checks succeed. Label **Draft for review** and let the reader edit or inspect the result in a stable text area. Show source links and explicit copy beside it. A correction or permission change invalidates stale output before it can be copied. A blocked result gets an explanation instead of an animation.
- Keep [ShareButton](../../src/components/workspace/ShareButton.tsx), archive preview, note inclusion choices and source revisions authoritative. No envelope address field, send affordance, auto-copy, real delivery or success flight. Never place hidden private text in a visual layer, accessibility label or scratch surface. Show Copied only when the clipboard command succeeds.

## 3. Website experience

Work within [the prerendered pages](../../site/README.md). The final page should still make sense with JavaScript disabled, motion disabled, no audio and no model access.

### Home, in reading order

| Location | Interaction and content | Acceptance |
| --- | --- | --- |
| Masthead and first screen | Keep headline, download path, Explore a meeting and restrained silk linework. Put all interactions inside the existing example. | Stable first paint. No modal, glowing site logo, automatic recording or new navigation level. |
| Launch review header | A short **Replay example** action opens a Step Player with Prepare, Record, Review and Draft. The date opens the fictional week. | Default opens on the existing Notes view with Mira's source. No tour required. Label “Fictional meeting · No microphone used.” A direct action always interrupts the replay. |
| Prepare | Highlight the June 16 example and one question, “Has the budget been approved?” | Use a fixed date and locale for prerendering. Never read a visitor's calendar. No new invitation or OAuth flow. |
| Record | Show a clearly labeled sample capture strip, the Glow Orb, pause and resume example controls and a short mixed-language example. | Start only by choice. No microphone, screen, browser permissions or audio autoplay. Scripted visual sample uses relative demo time. No implication that a model is running in the page. |
| Review | Transition through a fixed, labeled sequence of illustrative processing stages. Select one of three statements and inspect the speaker, time and original sentence. | Preserve the VTT facts. Mira changes Friday to Monday at 04:18. Dev says approval is pending at 06:42. Sam promises an update by Thursday at 09:05. No simulated playback button on text. |
| Follow-up | Slide the selected background across the three existing view buttons. Unfold the email draft once, then leave the text still and selectable. | Follow-up keeps its cited facts. Check the notes returns to the last selected passage. No visitor address, implied sending or form submission. |
| Feature and language sections | Reuse one existing feature tile to illustrate the calendar or screen context. Use a manually selected English interpretation beside the Roman-letter speech example. | The launch-review VTT remains verbatim. Keep the bilingual illustration explicitly separate from its quotations. No live performance claims. |
| Recipe section | Replace the long option stack with the four-choice Orbit List and an adjacent stable draft. Read the source from the same sample state as the meeting. Include optional “What did Sam promise?” reveal. | The accessible answer always includes the 09:05 source. Scratch reveals Thursday, with a visible Show answer alternative. No gestures required. Arrows and selection work on a phone. |
| Privacy, download and footer | Restate what runs locally, the supported Mac, optional connections and release limits. Keep direct release path, build guide, optional Store link and sample download. Add Rare UI credit. | Ordinary links continue working under a subpath, in prerendered HTML and with JavaScript off. |
| Support and Privacy | Rail TOC highlights the current section. Add restrained reading progress. Use FAQ disclosures for troubleshooting on Support. | No policy text hidden by animation. Preserve every existing hash and contact link. Deep-linked answers open and focus correctly. A mobile summary replaces a squeezed side rail. |

**Phone layout.** At 320–700 px use one source region in document order adjacent to the selected row. Keep the three buttons visible and place the current quotation directly below its trigger. Preserve focus on selection. No automatic page jumps. At 375 × 812 aim for the first source attribution to appear by the first fold or within one short swipe from the headline. In the centered demo, a note and its matching speaker, time and quote should fit within a single viewport. Omit decorative visualizations before truncating evidence. At intermediate widths switch to two columns only when both remain readable. At wide widths hold the current example width and reserve enough space for the longest source.

**Demo state.** Keep one source of truth for selected passage, view, optional replay step, recipe and reveal. Keep it in memory. The initial HTML and first client render agree. A control changes a single intention. Stop timers when hidden. Reset restores Mira and Notes, closes the fold and clears the reveal. No persisted visitor input, model calls, SDKs, external badges or browser capture. Retain the [sample file](./examples/launch-review.vtt) and download-integrity test. The decorative waveform is either clearly illustrative or replaced with source emphasis. A Voice Note player requires an actual cleared audio asset aligned to the same fictional quote.

## 4. Implementation boundaries and budgets

**Proposed file boundaries.** Use a small shared presentation directory such as `src/ui/rare/` with only controlled visual pieces, colocated scoped CSS, pinned attribution and named exports. Import individual files directly from each surface. Keep the app mappings in `src/components/workspace/`, panel behavior in `src/meeting-orb/`, dictation in `src/overlay/` and fictional data in `site/src/`. Keep a single meeting state mapper in a dependency-light module shared by the bar and floating panel. Do not import the workspace shell into an overlay. Do not expose real capture or clipboard commands to the website.

1. **Acquisition.** Use [the component decision register](./rare-ui-component-review.md) as the allowlist. Review the pinned source, notices, imports and data access. Adapt only the parts needed for each phase. No wholesale shadcn initialization, global Tailwind reset, framework migration or dependency upgrade. Record all direct and transitive additions.
2. **Data flow.** Existing commands and stores own mutations. Components receive typed values, labels, pending/error states and intent callbacks. Derive identity from document, attempt, revision and occurrence where applicable. Abort stale reads. Never rely on visual completion to save, share, start, cancel or delete.
3. **Motion and focus.** Use the current preferences and media queries. Prefer CSS opacity and transform. Limit layout reads. One stable host for each focusable control. Reuse existing portals, pointer guards and shortcut exclusions. Skip decorative effects during composition, selection, scroll and pressure. Any optional renderer can fail independently while the plain control stays available.
4. **Builds.** Verify [desktop Vite](../../vite.config.ts), [site Vite](../../vite.site.config.ts), [site TypeScript](../../tsconfig.site.json), [prerender](../../scripts/prerender-site.tsx) and [hydration](../../site/src/mount.tsx). Keep the shared path free of app-only aliases and explicit document reads at module scope. Use deterministic SVG IDs and keys. Resolve local dates only with appropriate inputs. Serve fonts and assets locally. Audit the final bundle graph for cross-imports.
5. **Performance.** Load controls requiring large dependencies at the point of intent. A lightweight first paint must provide immediate state before enhanced visuals arrive. Use one reusable frame scheduler per webview where needed. Stop work on disposal, focus loss where appropriate, hidden panel events and reduced motion. Tauri can hide a panel without unmounting its React tree. Test both native hide and browser page visibility.
6. **Quality.** Ship localized labels, stable focus and action order. English meeting output is independent of interface locale. Check RTL, long translations, high contrast, light and dark backgrounds, 200% text zoom, screen readers, keyboard-only operation and touch. Aim for at least 4.5:1 contrast for body copy, 3:1 for large text and meaningful visual boundaries, and 44 px touch targets on the public site.

### Proposed release gates

These are comparison targets for the implementation. Measure the unchanged checkout first. Record results in the PR. A failed motion budget falls back to a simpler presentation, never a missing control.

| Dimension | Target and method |
| --- | --- |
| Signal integrity | Zero fictional input in desktop tests. No mic response while gated. No changing amplitude on pause or stale samples. Verify quiet, mic-only, computer-only and mixed inputs. |
| Interaction | Show acknowledgement within 100 ms of a local action at p95 under normal load. Time separately to native confirmation. No delay from transitions or lazy imports. |
| Fluidity | On a 60 Hz test display aim for a 16.7 ms frame budget during an active transition. No animation-caused main-thread tasks over 50 ms while typing, scrolling or stopping. Profile on actual WKWebView and Chromium. |
| Idle cost | No component-owned recurring animation or meter loop in hidden, settled or inactive windows. No model or new audio context on navigation. Compare idle CPU to baseline after one minute. |
| Memory and battery | Compare median incremental app and webview resident memory before and after 20 show/hide, switch and teardown cycles. Aim for at most 10 MiB retained delta after settling with no continued growth. Inspect GPU layers, listeners, intervals and AudioContexts separately. Recheck on battery and with memory pressure. |
| Capture and inference | Repeat the same ten-minute synthetic import and a controlled live capture on the same Mac, models, settings, power conditions and worker temperature. Compare at least three paired runs. Investigate over 5% median regression, any new missed audio, duplicate cues, pressure warnings or persistent worker. No speedup claim from a UI change. |
| Site weight | The reviewed production log reports about 48.8 kB gzip shared JS plus 20.6 kB marketing JS. Aim for ≤15 kB gzip extra **initial** marketing JS and ≤5 kB per guide beyond baseline. Capture all chunks separately, including deferred motion. No desktop, Pixi or model imports in the site. |
| Site stability | No horizontal overflow at 320 px. No control displacement on hover. Aim for CLS ≤0.1, LCP ≤2.5 s and interaction latency ≤200 ms on a repeatable throttled mobile profile. Report lab observations separately from field performance. |
| Privacy | No new network requests during offline use or website sample interactions. No original meeting content in logs, test traces, component props sent externally, staged screenshots or telemetry. Check default exports with a private canary. |

## 5. Delivery board

These are the implementation phases. Inference qualification is tracked separately. Each row needs a comparison capture, a test and a documented fallback. The first vertical slice ends at P2. After P0, website and desktop work can proceed in parallel against the same visual contracts.

| Order | Scope and predecessor | Completion test | Rollback |
| --- | --- | --- | --- |
| P0 | Pin notices, establish shared CSS, capture baselines and introduce deterministic preview cases. | Both builds tree-shake unused entries. An unchanged app opens offline. Document bundle and CPU baselines. | Remove unused shared layer. |
| P1 | After P0, prototype only the Glow Orb in the meeting fixture and states from section 1. | Compare current vs proposed, light/dark and reduced motion at actual panel sizes. No clipping, invalid nesting, simulated signal or new permissions. | Use current ring and core. |
| P2 | After P1, wire main bar, floating panel and compact dictation indicator. Verify controlled status and stop/retry paths. | One real Mac session covers pause, gating during voice typing, current window switch, save-only, stop/transcribe and an unavailable preview. Stop remains available if the renderer fails. | Disable enhanced visuals independently per recording surface. |
| P3 | After P0, picker, install/load progress, stage rail, source-read activity, recovery and theme settings. | Cold start, warm reuse, cancellation, corrupted install, memory wait and retry are distinguishable. No warm-up on hover. | Original select, progress and settings controls. |
| P4 | After P0, Home, agenda, onboarding, sidebar, folders and reminders. | Test skip, open now, real date range, overlap, cancellation, provider unavailability, restart and save guards. | List agenda and ordinary sidebar. |
| P5 | After P2, player, transcript, citations, long-note navigation, checkmarks and source provenance. | Play and seek one recording, follow a pasted source, correct a name, undo a nested task and keep private material separate. | Keep original player and editor render paths. |
| P6 | After P3 and P5, prompt input, quick reel, email envelope, confirmations and 53 recipe contract checks. | Change scope, interrupt generation, reopen stale draft and verify privacy. All recipes remain reachable without gestures. | Flat picker, normal draft and toast. |
| P7 | After P0, site meeting replay, calendar week, phone evidence layout, draft and recipe interactions. Align final recording art with P1. | Desktop and mobile can verify date, budget and owner. No real permissions or fake playback. JavaScript-off text, VTT and links survive. | Existing prerendered walkthrough. |
| P8 | After P7, guide navigation, FAQ, shortcut discovery if useful, site metadata and credit. | Anchor, hydration, subpath, print, offline, keyboard, screen reader, reduced-motion and content checks pass. | Ordinary anchors and visible answers. |
| P9 | Integration, accessibility, performance and release review. | Before/after traces, manual results and updated help are attached. Publish or distribute only through the existing release process. | Revert individual presentation slices. No data or model migration required. |

### Test inventory and acceptance

- [x] Extend the desktop [presentation fixture](../../src/test-fixtures/presentationFixture.tsx), [workspace fixture](../../src/test-fixtures/workspaceFixture.tsx) and [calendar fixture](../../src/test-fixtures/calendarFixture.tsx) with deterministic quiet, gated, stale, overlapping, behind, paused, loading, failed, retry and long-label states. Unit-test the mapper with non-finite input and out-of-order operations.
- [x] Extend [presentation coverage](../../tests/presentation.spec.ts) for true native dimensions, drag/pin, leave/re-enter, collapse during finishing, hidden panels, reduced motion and fallback. Check overlay partial text, silence warning, lock, cancellation, edit/write and failed insertion. Real multi-display positioning and non-focus-stealing behavior need a native Mac.
- [x] Exercise [calendar](../../tests/calendar.spec.ts), [Join](../../tests/calendarJoin.spec.ts), [library](../../tests/libraryTools.spec.ts), [workspace](../../tests/workspace.spec.ts), [media](../../tests/meetingMedia.spec.ts), [live questions](../../tests/liveQuestions.spec.ts), [screen privacy](../../tests/screenPrivacy.spec.ts), [citations](../../tests/noteCitations.spec.ts), [private editor](../../tests/privateEditor.spec.ts), [transcript versions](../../tests/transcriptVersions.spec.ts) and [recipe tests](../../tests/personalRecipes.spec.ts). Add a fixture where a partial job and a new meeting coexist.
- [x] Extend [site tests](../../site/tests/pages.spec.ts) to include 320, 375, 768, 1024 and 1440 widths. Test motion enabled as well as the existing reduced-motion default. Add WebKit, keyboard and touch. Assert the selected quote stays near its trigger, one announcement per transition, correct focus on reset, no unexpected network, no browser permissions, working back links and stable prerendered HTML.
- [x] Run desktop lint, translation checks, unit suite, TypeScript builds, site build, both Playwright suites and applicable Rust tests when behavior changes. Run the worker tests only if a change touches that boundary. Confirm the packaged app on an isolated identifier with actual models and synthetic fixtures before claiming native behavior.
- [ ] Test a consented call with a shared screen when available. Record observed behavior separately from simulated cases. Provider sign-in, private microphones, real names, Notarization and real-call performance are outside the design review. None is a prerequisite for the P0–P1 prototypes.
- [x] Refresh the README image, social card, public walkthrough, product guides, release notes and credits after visual acceptance. Keep the sample facts identical in screenshots, site data and download. Leave unrelated historical materials and user libraries untouched.

### Definition of done

A first-time user can take a note without setup, tell exactly when capture is active, pause it and see what happens after Stop. A returning user can find a meeting, verify a disputed statement, correct a speaker, draft a follow-up and exclude a private sentence. A website visitor can follow the same story without signing in or granting access. Every essential action still works with motion off and the enhanced visuals disabled.
