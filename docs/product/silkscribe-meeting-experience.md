# SilkScribe’s Granola-style meeting experience

Design SilkScribe for one person on their Mac. Use Granola’s personal experience from preparing for a call through writing notes, checking what someone said and following up. Someone speaking Hindi and English in the same sentence should get a timestamped English transcript and English meeting notes.

[Detailed execution plan](./silkscribe-execution-plan.md) · [Home design](./silkscribe-home.html) · [Calendar onboarding](./calendar-onboarding.md) · [53 recipes](./personal-recipes.md)

## In scope

- Keep recording, inference, notes, personal history and search on the Mac. No SilkScribe account, team setup, shared workspace or hosted note links are required.
- Offer personal chat, recipes, folders, search and follow-ups. Prepare drafts locally and stop at review. Keep calendar sign-in read-only.
- Open Home to upcoming meetings, recent meeting notes and imports. Keep dictation history in Voice typing. Use Granola as the main design reference throughout.
- Let people connect Google and Microsoft calendars in onboarding, use calendars already on the Mac or import a calendar. Calendar sign-in is optional and separate from using SilkScribe.
- Cover all 53 distinct recipes found in Granola Discover. Support discovering, running, saving, creating, testing and remixing recipes locally.
- Use [Ruido](https://ruido.ana.sh/) for app sounds and [Botijo](https://zamarrowski.github.io/botijo/) for speaker avatars. Both must work offline.
- Default new meetings to Indic-Transcribe Flex and Nemotron 3 Diarization after setup. Offer Maya Transcribe and Trelis Whisper Hinglish. Support imported audio without changing import defaults.
- Keep the quick live preview. Translate final speaker turns into English locally with a compact model. Make every generated meeting note English. Keep the larger notes model an independent download.
- After one-time enablement, identify Zoom, Google Meet and Teams windows and shared presentations automatically. Ask for a window only when the target is unclear.
- Sample the meeting window during recording. Use repeated active-speaker cues and audio to match editable names within each meeting. Keep uncertain speakers numbered.
- Use local text recognition and a very small vision model to relate slides, charts and demos to the discussion. Keep timestamped evidence for citations and discard screenshots after analysis.
- Load models just before use. Reuse them for nearby work, unload them when idle or under memory pressure and show real progress without interrupting recording or dictation.

## Personal experience

The [Granola feature map](./granola-personal-feature-map.md) records observations from the installed Mac app, documented features and proposed changes to [SilkScribe](./workspace-implementation-status.md).

**Meeting flow.** Open an upcoming meeting and type a question. Keep that same note open during the call. Review the English recap, jump from a claim to its source and draft a follow-up in place.

### Meetings first

[Open the selected Home design](./silkscribe-home.html) and switch between Home and Voice typing. The names and meetings are examples. Home keeps the agenda above recent notes grouped by date, with chat close at hand. A burst of dictation must never push a meeting off the list.

**Calendar setup.** Offer Google, Microsoft, calendars on this Mac and other import methods alongside Skip for now. Show which calendars feed the agenda and reminders. Keep recording, screen analysis and calendar access separate. See the [onboarding flow, sync rules and recovery cases](./calendar-onboarding.md).

**Recipes.** Bring Granola’s Discover and My recipes into the sidebar and make the same library available with / in chat. Keep one recipe across all relevant meeting stages. Let the user read the prompt, choose sources, test a variation and keep a personal copy. See the [complete recipe inventory and proposed behavior](./personal-recipes.md).

### Speaker avatars and sound

**Speaker avatars.** Give each speaker a distinct Botijo beside their editable label. If Speaker 2 becomes Priya, keep the same face in the speaker list, transcript, citations and playback. Use a local speaker ID scoped to that meeting. Never send names to an avatar service or use a matching face as evidence of identity across calls.

**Proposed motion.** Keep history still. Animate only the speaker whose turn is playing or whose live activity is clear. While identity is uncertain, keep the numbered label. Use a visible text cue for active speech, honor Reduce Motion and stop animations offscreen. A new turn must never trigger a sound.

**Proposed sound design.** Offer Ruido’s Glass theme by default for new installs. Keep existing sound choices, mute, volume and output device settings. Use a subtle cue for selecting a template, a success cue when the finished note is ready and an error cue when the user needs to act. Show model loading visually. Stay silent during calls and capture, including when an earlier job finishes. Drop suppressed cues instead of playing them later.

SilkScribe’s [native player](../../src-tauri/src/audio_feedback.rs) already plays WAV files when the main window is closed. Test rendering a short set of Ruido cues at build time for that player. Use a single playback path to avoid double sounds. Verify muted, background, headset and speaker playback, and check that no cue appears in recorded audio. Bundle both libraries’ [Ruido](https://github.com/AnaArsonist/ruido) and [Botijo](https://github.com/zamarrowski/botijo) MIT notices. The design still needs testing in the packaged Mac app.

### Private thoughts stay private

Use personal writing in the recap on this Mac. Exclude the writing and conclusions drawn solely from it when preparing anything for someone else. Apply this to Share, follow-up drafts and recipes that prepare messages, tickets or invitations.

For example, the meeting confirms a Friday target. The user privately writes that the deadline seems unrealistic. A follow-up may mention the Friday target. It must leave out the user's doubts, even when the personal recap paraphrases them.

**Proposed safeguard.** Build outgoing text on demand from meeting evidence with a fresh model context. Keep personal notes, private chats and the personal recap out of the request. Preview the exact outgoing text and let the user edit it. If evidence is missing, omit the point. Never fall back to the private recap. Keep a full personal export clearly separate.

## Model downloads

See [local inference, screen evidence and memory management](./meeting-inference.md) for the adapter choices, download estimates, scheduling policy and quality tests. The recommended Core ML path targets macOS 15 and later. The base meeting components with vision are estimated at 1.82 GB before runtime files and optional notes.

Use direct Hugging Face downloads for public model packs. The user does not need to host weights. Show the source, download size and licence before installation. Check each file against a pinned revision and checksum. Model downloads never include meeting content. Verify the full workflow offline once installed.

Public repositories checked for the proposed Mac packages include [Flex](https://huggingface.co/simple-voice/indic-transcribe-flex-coreml), [Nemotron](https://huggingface.co/FluidInference/nemotron-3-diarization-coreml), [Maya](https://huggingface.co/maya-research/maya-transcribe), [Trelis](https://huggingface.co/Trelis/whisper-hinglish-preview), [SmolVLM](https://huggingface.co/mlx-community/SmolVLM-256M-Instruct-4bit), [Indic Chat Translator](https://huggingface.co/altslate/indic-chat-mt-small) and [Qwen notes](https://huggingface.co/mlx-community/Qwen3.5-9B-4bit). Each reported public access without a gate. The Flex and Nemotron packages are community conversions. Packaged inference and accuracy remain unverified.

## Proposed defaults for review

- Preserve the existing local audio retention policy for meetings and imports. Remove redundant processing files after the final result is safe. Keep one playable recording until the user deletes it. Offer optional expiry for future recordings. Leave dictation retention separate.
- Keep text correction reversible. Offer a distinct Redact action with a preview of the affected time range, audio, screen evidence and derived text. Preserve user-owned original imports.
- Validate the new meeting pipeline first in the directly distributed Apple Silicon Mac app. Preserve existing capabilities in other builds.

## Deferred

Direct actions are deferred. Email, calendar, Linear and other follow-up recipes finish with editable local drafts. Do not send, schedule, publish, prepare a remote draft or open an external composer. Revisit write permissions only in a future plan for direct actions.
