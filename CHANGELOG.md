# Changelog

## [1.6.0] — Adaptive dictation and meeting context

- Pick an installed engine per take, retry a compatible backup on failure and expire idle engines with a memory budget. Explicit model choices remain available.
- Review uncertain dictation without changing focus. Keep the original clipboard through back-to-back dictation. Run Whisper in a separate process.
- Add compact Base and Small downloads, with pinned Hugging Face files and integrity checks. Preserve existing models.
- Review the evidence behind speaker suggestions, use an alternate speaker model and optionally save chosen slide snapshots on this Mac.
- See the [release notes](docs/releases/1.6.0.md) and [whisper test limits](scripts/benchmarks/cafe-whispers.md).

## [1.5.10] — Quiet phrases and clearer Hinglish

- Listen for quiet continuations after confirmed speech. Use a high-pass filter on a detector copy and keep source timing intact.
- Check isolated words from long stretches of room noise and brief, recovered sounds from ticks or machinery before insertion.
- Match decoder padding in replay and live recognition. Ignore that silence when checking for a real reply.
- In Hindi–English meetings, keep clear English phrases, check disputed ordinals and flag translations that invent long sentences from brief fragments.
- Add opt-in Whisper, memory and timing comparisons to the long-recording replay tests.

## [1.5.8] — Quiet voices in busy rooms

- Move meter updates off the recording thread. Drop stale visual updates when a window is busy and reserve a larger bounded buffer for audio.

- Check long, faint dictations against the number of words recovered. Hold isolated words and sparse chatter for review when most audio came from the secondary detector.
- Bound the size of each Parakeet dictation pass even when a long recording includes louder speech.

- Check for a distant loudspeaker throughout a take. The microphone can change the balance of bass and treble compared with the source file. Send uncertain results to All dictations for review.
- Buffer short bursts of small microphone callbacks while checking quiet speech. Retain the exact release boundary and report genuine gaps.

## [1.5.5] — Speech preview (prerelease)

- Listen again for soft syllables behind sustained noise. Require changing speech bands and independent detector confidence before recovering a missed interval.
- Check for background playback and isolated false starts in long dictations. Keep uncertain text in All dictations for review before inserting it anywhere.
- Split long, faint Parakeet dictations near pauses and join the timestamps. Preserve single-pass recognition for ordinary takes.
- Extend quiet-speech recovery to meeting previews and the recognition copy of a meeting or import. Preserve the source recording.
- Catch runaway word and phrase loops before insertion or translation. Keep the affected meeting passage available for review at its original timestamp.

## [1.5.2] — Quiet speech and Hinglish

- Recover quieter replies and clauses in voice typing. Check changes in frequency and level to distinguish speech from a steady or surging fan.
- Level quiet microphone and call audio independently for meeting recognition. Keep playback and source timing intact.
- Check Hinglish decisions one clause at a time. Recheck selected ambiguous dates and conditions against the audio, protect names and flag conflicting translations.
- Retry malformed output once for independent local speech and translation stages. Respect cancellation and leave draft generation alone.

## [1.5.1] — Mac microphone and spelling fixes

- Handle invalid device latency when starting voice typing.
- Keep the native editing target alive during opt-in spelling checks.
- Store the dictionary fingerprint key with the local profile. Suggestions no longer require Keychain access.
- Flag dropped weekdays and conflicting future decisions during English translation.

[Release notes](docs/releases/1.5.1.md)

## [1.5.0] — Quiet speech and your dictionary

- Voice typing can start another take while the previous one finishes. It checks the destination before inserting and keeps the two results in order.
- Quiet speech gets a second check. Meeting transcription can adjust microphone and call levels separately while keeping the original recording for playback.
- Review a spelling after two matching corrections in different passages. You decide whether to save it. Edit or remove words in Settings → Dictionary.
- Voice typing can clean up clear spoken revisions. Meeting transcripts preserve them and keep uncertain passages out of answers until confirmed.
- Mac setup checks language support and available memory for mixed speech. Existing model choices stay in place.

[Release notes](docs/releases/1.5.0.md) · [Test evidence and limits](docs/product/transcription-quality.md)

## [1.4.0] — From a first line to a follow-up

- Write a private note on Welcome and press Return to keep writing at the same cursor position. Explore the sample meeting and pick up an unfinished line from Home.
- Browse the week, upcoming meetings and recent notes on the illustrated Home screen. See your shortcut there when voice typing is ready.
- Keep your place in the note while choosing recording options. Use **Dictate here** to return to your cursor during a meeting.
- Check a follow-up against the speaker’s words, edit a draft and choose whether to copy it or keep it in your notes.
- Fix a Mac startup crash when Core Audio lists microphones and speakers.
- Keep the original line breaks in the dictation bar, including short lists.

[Release notes](docs/releases/1.4.0.md)

## [1.3.8] — A quieter way to dictate

- Simplify the Fn overlay to a recording dot and measured waveform. Keep the meeting timer and pause controls in the separate meeting panel.
- Show an ink stroke during transcription and a text label when motion is paused or reduced.
- Preview the inserted text without a completion heading. Preserve line breaks, allow more reading time for longer results and keep cleanup notices visible.

[Release notes](docs/releases/1.3.8.md)

## [1.3.7] — A clearer mic check

- Use direct microphone input for mic-only recordings to avoid silent files on Macs with voice-processing faults. Keep echo cancellation when recording computer audio.
- Warn in the note and expanded orb after three seconds of all-zero mic samples. Exclude pauses and intentional dictation gaps.
- Reserve the playback controls for finished files and report native panel visibility during focus changes without logging meeting content.

[Release notes](docs/releases/1.3.7.md)

## [1.3.6] — Record right in your note

- Start recording from a prepared note and keep writing. Choose mic only when computer audio is unavailable. Open the relevant Mac privacy pane if access stays off.
- Confirm the first audio write before showing Recording. Keep the timer, measured levels and pause controls visible in the note and the floating orb.
- Keep the floating panel on the active display when recording begins. Preserve it when switching apps.
- Move formatting, filing and advanced recording tools out of the writing area. Keep notes intact if recording fails to start.
- Read the macOS Fn key state directly to handle duplicate shortcut events.

[Release notes](docs/releases/1.3.6.md)

## [1.3.5] — Your first voice postcard

- Start with Welcome and open microphone or Accessibility settings on request. Recover missing access from Home or Voice typing.
- Practice push to talk on an editable postcard. Keep the draft through retries, change a busy Globe shortcut and celebrate the first successful insertion.
- Explore four illustrated lessons. Follow Mira and Devin through a silent meeting, ask four questions and check the highlighted sources. Finish returns to Home.
- Join Teams and Zoom calls from Mac reminders with the matching transcript ready. Recheck links and suppress duplicate joins. Recording remains a separate action.

[Release notes](docs/releases/1.3.5.md)

## [1.3.4] — Edge to edge

- Extend Voice typing setup, practice and shortcut controls to all four edges of the main pane. The layout follows the sidebar when it opens or closes.
- Check the boundaries in compact and large windows, including the transition from setup to practice.

[Release notes](docs/releases/1.3.4.md)

## [1.3.3] — Morning light

- Practice with the current shortcut and a focused text field. The portrait follows recording, hands-free, transcription, success and recovery, even when the floating overlay is hidden.
- Edit the shortcut, mode or microphone under Shortcut & mic. Return to practice with the text intact.
- Open Recent to review dictation history. Keep cloud cleanup visible when enabled.

[Release notes](docs/releases/1.3.3.md)

## [1.3.2] — First light

- Set up voice typing one step at a time on Home and Voice typing. Keep working in the notebook while permissions are pending.
- Follow progress with your saved portrait. It responds to setup checks and celebrates successful completion. Motion preferences apply throughout.
- Preview a labeled turn and link your portrait in Speakers. Rename, merge and undo from Manage speakers.

[Release notes](docs/releases/1.3.2.md)

### Included from the unpublished 1.3.1 build

- Join Teams from a Mac calendar notification. SilkScribe checks that the invitation is current, opens the note and leaves recording off. Notification permission is optional.
- Recover missing voice shortcuts and local model setup on return. Home and the affected screens explain unresolved permissions, devices and folder shortcuts.
- List audio devices independently of dictation permissions, with a refresh action and a timeout.
- Include the cached decoder in Flex setup, prefer installed engines, and show preparation time and combined transfer progress.
- Try a fictional meeting on empty Home and preview your portrait when linking a speaker.

[Release notes](docs/releases/1.3.1.md)

## [1.3.0] — Field Notes

- Home now follows the time of day with eight local paintings, a week strip and a meeting preview. The Mac app has a new illustrated notebook icon.
- Choose a personal portrait in General settings. Link it to a speaker for one meeting and follow identified turns during playback. Live capture keeps microphone and computer audio separate.
- Pause ambient motion or use macOS Reduce Motion. Sidebar illustrations respond to the pointer within their own bounds.
- Meeting setup now explains why a model download can follow an engine download. Existing 1.2.0 engine pins remain unchanged.

[Release notes and screenshot](docs/releases/1.3.0.md)

## [1.2.0] — Smaller Mac downloads

The Apple silicon installer and routine updates now include only the app and native MeetingCore. Select a feature to download its optional engine and models. The app checks the files before installation and reuses compatible engines across updates. See [release notes](docs/releases/1.2.0.md).

## [1.1.1] — Apple silicon release

This Mac release brings the meeting notebook to Apple silicon. The installer and updater now target arm64 only. This build runs on Apple silicon only. Use macOS 15 or later for the local meeting tools.

## [1.1.0] — Meeting notebook

SilkScribe opens on your meetings. Start with a private note, capture a conversation or bring in a transcript. When someone asks what changed, search for their exact words or ask a question and open the supporting passage.

Feature availability depends on distribution, hardware, permissions and installed engines. See the [local testing guide](docs/product/local-testing.md) for a walkthrough and the [verification tracker](docs/product/implementation-todos.md) for outstanding release checks.

### Added

- **Quick search.** Press ⌘J to find meetings, jump to an upcoming invitation or open a person, company, folder or app section. Press Escape to return to your work.
- **Question bar.** Start a weekly recap from Home, check the source count and keep private-note access visible when enabled.
- **Review safeguards.** Redacting a passage preserves unrelated review flags. Summary checks catch additional changes in negation.

- **Meeting navigation.** Step between days with meetings, prepare a page for the invitation date and return to the same row on Home. File several recent meetings together.
- **Focused writing.** Type `/` on an empty line for formatting or six meeting outlines. Copy the whole transcript or selected passages with speaker labels while keeping personal notes private.

- **Graphite and Signal.** Follow macOS appearance or choose light or dark. Jump to saved meetings and folders from the sidebar. During dictation, a compact timer and waveform replace the previous GPU canvas.
- **Meetings first.** Open Home straight from the welcome screen. Voice typing setup stays in the sidebar and requests permission only when you choose that workflow. Find a passage with ⌘F in a transcript and use ⇧⌘F to search the library.
- **Lighter startup.** The voice engine catalog loads when you open Voice typing or Dictation settings. A downloaded model alone no longer starts warmup. On Mac, memory pressure can defer warmup even after a recent dictation.

- **Recording controls.** Measured microphone and computer levels drive the recorder light. Paused, gated, stale and saving states stop responding to old samples. The audio player now tracks native media events.
- **Meeting navigation.** Switch from upcoming calls to a calendar week, jump to a section of a long note and preview favorite or recent recipes before running them. Add line breaks in questions with Shift+Enter. Email drafts retain their review and copy checks.
- **Model progress.** See the current processing step, download progress and verification. Pack download notifications are throttled during transfers.
- **Interactive demo.** Replay a fictional meeting on the website, check the budget against the transcript and compare drafts. The sample needs no microphone or account. See the [interface delivery log](docs/product/rare-ui-delivery.md) and [Rare UI credit and terms](src/ui/rare/LICENSE).

- **Meeting Home.** See upcoming calls, work in progress and recent meetings. Open notes before joining a call. Start a blank note, paste a transcript or import recordings without connecting a calendar.
- **Optional calendars.** Choose calendars from this Mac where supported, connect Google or Microsoft accounts in configured builds, or use calendar files and subscription feeds. Manage sources independently and return to setup later.
- **Your notes.** Type alongside the live transcript, organize checklists, paste private images and review suggested rewrites. Keep personal writing separate from shared output.
- **Recording controls.** Choose a microphone, include computer audio or target a supported call app. Pause, resume and return to the editor from the meeting orb. A recording notice and the record of copying it help you remember to ask participants.
- **Hindi–English meetings.** On supported direct builds for Apple silicon with macOS 15 or later, choose Indic-Transcribe Flex, Maya Transcribe or Trelis Whisper Hinglish. Flex is the recommended starting point. Nemotron 3 separates speaker turns before final recognition and English translation. Live preview uses the dictation engine.
- **Screen context.** With permission, analyze a selected Zoom, Google Meet or Teams window for visible text and active-speaker cues. Discard captured frames after local analysis and retain timestamped evidence. Optional local vision can help interpret a presentation.
- **Speaker review.** Edit meeting-specific speaker labels, correct names and review evidence. Strong, repeated agreement with audio can supply a name. Botijo avatars distinguish speakers visually. Ruido cues provide optional interaction feedback.
- **English notes with sources.** Choose General, 1:1, Standup, Customer call, Interview or Lecture. Review generated sections, follow citations back to the transcript and play the relevant audio where available. Compare a second transcript before replacing the accepted copy.
- **Library and Chat.** Search meetings, imported files and dictations. Organize by folder, browse people and companies, and return to related calls. Use ⌘K or Ctrl+K to ask a question. Review the selected sources and cited passages.
- **Recipes.** Choose from 53 built-in recipes or write your own. Trace a decision, review a week, prepare for the next call or draft a follow-up. Review and share the result yourself.
- **Sharing and storage.** Preview exports, opt in separately to include private material where offered, and control audio retention. Export supported material as text, Markdown, JSON or timed subtitles. Open the system share menu on Mac.
- **Optional read-only access.** Enable `silkscribe --mcp` in Privacy & storage to let an external client search and read library content, including typed notes. It starts disabled.
- **Voice typing.** Dictate where you write, tap for hands-free recording or use a spoken command to revise selected text on Mac. Save vocabulary, replacements and snippets. Optional AI cleanup supports app-specific writing styles and can use Apple Intelligence where available or a configured provider.

### Changed

- The sidebar puts Home, Chat, Library, Folders, People, Companies and Recipes together. Voice typing has its own destination. Settings groups capture, engine and privacy controls separately.
- Meeting setup explains presets and required downloads. The progress display distinguishes model preparation, speaker separation, transcription and translation. Inactive workers yield memory under pressure.
- Importing 16 kHz audio avoids unnecessary resampling. Supported recordings can reuse their normalized mix. The planner groups short quiet gaps while preserving pauses, interruptions and speaker changes. Flex supports an optional cached decoder.
- Live preview, the accepted transcript and a comparison result are separate. Transcription and note retries preserve recoverable work. A review list points to uncertain details without saving rejected generated prose.
- Generated answers, drafts and exports are tied to their sources. Check the preview again after editing a transcript or private note.
- AI cleanup identifies the configured cloud provider. Sending nearby text requires separate permission. Dictation keeps the original text available when cleanup fails.
- Preview interface languages are identified in settings. Existing language choices are preserved. The translation checks validate placeholders and plural forms.

### Fixed

- Timing, speaker and claim checks now catch more uncertain names, changed amounts, missing negations, shifted commitments and unsupported assignments. Review important statements against the recording.
- Screen observations from separate calls no longer count toward the same speaker identity. Pausing or losing access invalidates pending observations.
- Recovery keeps the longer microphone or computer audio track. Mixing now preserves differences between loud overlapping peaks.
- Folder moves, calendar joins and interrupted imports preserve pending edits or expose a recovery path. Redaction clears dependent evidence.
- Clipboard restoration accounts for slow paste targets and sensitive items. Shortcut handling waits for modifiers to lift before simulating a copy or paste.
- The recording indicator warns about silence. Keyboard focus follows transcript edits and evidence review. Reduced motion and long labels are covered in presentation checks.

### Developer and release tooling

- Added worker and browser checks, binding verification and cross-platform compilation to CI. Release staging checks signatures, updater metadata and installers before upload.
- Added a [paired synthetic speech benchmark](scripts/local-models/QUALIFICATION.md), [opt-in app timing](scripts/local-models/APP-TIMING.md) and a dictation timing report in `scripts/dictation-latency.ts`. The experimental offline diarizer remains a benchmark option.

## [0.3.0] - 2025-07-11

### Added

- **Translate to English** setting: Added automatic translation of speech to English
- Settings refactored into React hooks for better state management
- Audio device switching capability
- Hysteresis to VAD (Voice Activity Detection) for more stable recording

### Changed

- Major audio backend refactor for improved performance and reliability
- Moved audio toolkit into src-tauri directory for better permissions handling
- Model files no longer need to be downloaded separately for releases
- Updated settings components and transcription logic

### Fixed

- Audio toolkit permissions issues
- Various stability improvements

## [0.2.3] - 2025-07-03

### Fixed

- Keycode bug that was causing input issues
- Whisper model optimization: switched to unquantized Whisper Turbo, updated Whisper Medium quantization to 4_1

## [0.2.2] - 2025-07-02

### Fixed

- Removed 50ms delay feature flag for Windows (now applies to all platforms for consistency)

## [0.2.1] - 2025-07-01

### Added

- Ctrl+Space key binding for Windows platform

### Fixed

- Windows crash issue
- Model loading on startup when available
- Windows paste functionality bug

## [0.2.0] - 2025-06-30

### Added

- **Microphone activation on demand**: More efficient resource usage
- Less permissive VAD settings for better accuracy

### Changed

- Improved microphone management and activation system

## [0.1.6] - 2025-06-30

### Added

- **Multiple models support**: Users can now select from different transcription models
- Model selection onboarding flow
- Cleanup and refactoring of model management

### Changed

- Enhanced user experience with model selection interface
- Better language and UI tweaks

## [0.1.5] - 2025-06-27

### Added

- **Different start and stop recording sounds**: Enhanced audio feedback
- Recording sound samples for better user experience

## [0.1.4] - 2025-06-27

### Fixed

- Build issues
- Auto-update functionality improvements

## [0.1.3] - 2025-06-26

### Fixed

- Paste functionality using enigo library for better cross-platform compatibility

## [0.1.2] - 2025-06-26

### Added

- **Auto-update functionality**: Application can now automatically update itself
- Footer displaying current version
- Improved menu system

### Changed

- Better user interface for version management
- Enhanced update workflow

## [0.1.1] - 2025-06-25

### Added

- **Comprehensive build system**: Support for Windows, macOS, and Linux
- Windows code signing for trusted installation
- Ubuntu/Linux build support with Vulkan
- Model file download and packaging for releases
- GitHub Actions CI/CD workflow

### Changed

- Improved build process and release workflow
- Better cross-platform compatibility

### Fixed

- Various build-related issues across platforms

## [0.1.0] - 2025-05-16

### Added

- **Initial release** of SilkScribe
- Basic speech-to-text transcription functionality
- Voice Activity Detection (VAD) for automatic recording
- Cross-platform support (macOS, Windows, Linux)
- **Tauri-based desktop application** with React frontend
- **Global keyboard shortcuts** for activation
- **Clipboard integration** for automatic text insertion
- **LLM integration** for enhanced transcription processing
- **Configurable settings** including:
  - Custom key bindings
  - Audio device selection
  - Microphone settings
  - Push-to-talk functionality
- **System tray integration** with recording indicators
- **Accessibility permissions** handling for macOS
- **Settings persistence** with unified settings store
- **Background operation** capability
- **Multiple audio format support** with on-the-fly resampling
- **Whisper model integration** for high-quality transcription
- **MIT License** for open-source distribution

### Technical Implementation

- Built with Tauri (Rust backend) and React (TypeScript frontend)
- Audio processing with cpal and whisper-rs
- Real-time transcription with performance optimizations
- Cross-platform keyboard event handling
- Modular architecture with managers for audio, models, and transcription
