# Writing for SilkScribe

SilkScribe is a personal meeting notebook for Mac. Lead with the moment someone wants to recover. “Did the launch move to Monday?” gives a reader a reason to open a citation. “AI-powered insights” gives them little to check.

## A story to use across surfaces

Anchor the public samples in the [launch review transcript](product/examples/launch-review.vtt). Each claim should lead back to the person who said it.

| Speaker | What they said | What we can write |
| --- | --- | --- |
| Mira · 04:18 | “Let’s move the launch from Friday to Monday.” | The launch moved to Monday to allow more testing. |
| Dev · 06:42 | “The budget hasn’t been approved yet.” | Approval is pending. The estimate has no named owner. |
| Sam · 09:05 | “I’ll send the revised plan to everyone by Thursday.” | Sam will send the plan by Thursday. |

On the website the visitor plays Sam. “What did I promise?” can use “you” in the answer. A shared note should name Sam. Keep a personal question like “Can we really make Monday?” out of the follow-up.

The Mac lesson is a different 15-second script with Mira and Devin. Use its own captions and timings. The [product design review fixture](../tests/a1Review.spec.ts) has a separate promise about revised screens.

## First impressions

| Where | Shipped words | Purpose |
| --- | --- | --- |
| [Website](../site/src/Welcome.tsx) | “Look up from your notes.” | Open with the relief of listening. The next line explains transcription and voice typing on Mac. |
| [Mac Welcome](../src/components/workspace/IllustratedLessons.tsx) | “What’s on your mind?” | Put “Start a private note…” directly under the question. Let the person answer before setup. |
| [Voice sample](../site/src/VoiceTryout.tsx) | “Thanks for staying on after everyone left. I needed that today.” | Give the reply a recipient and a reason. “Your mic stays off.” explains the sample. |
| Recording setup | “What should we record?” | Name the inputs. Make the action reflect the scope, such as **Record mic only**. |
| Source review | **Check source** → **Draft follow-up** | Make it easy to check the promise before writing back. |

Keep the heading to one thought. If a button answers it, cut the explanation. Give a failure one useful next action and say what happened to the person’s work.

## Product language

| Say             | Meaning                                                                                                   |
| --------------- | --------------------------------------------------------------------------------------------------------- |
| Home            | Upcoming meetings, recent work and a place to ask a question.                                             |
| Your notes      | The person’s own writing. Preserve it through generation and review.                                      |
| Live transcript | A preview during recording. Speaker assignments and wording can change after processing.                  |
| Transcript      | Editable speech or supplied text. A timestamp is available only with source timing.                       |
| Speaker 1       | A label for this meeting. Use a person’s name only when supported or confirmed.                           |
| Screen context  | Optional observations from a selected call or presentation window.                                        |
| Needs review    | A passage where a translation or generated detail needs a human check.                                    |
| Template        | The structure of a meeting’s notes, such as Standup or Customer call.                                     |
| Recipe          | A reusable instruction for producing a draft from selected material.                                      |
| Chat            | Questions about a chosen set of sources. Name the scope near the question.                                |
| Library         | Meetings, imports and dictations, with search and filing tools.                                           |
| Voice typing    | The place to set up dictation. Use “dictate” for the action.                                              |
| Engine          | A speech or notes engine people can download and select. Use exact model names in technical instructions. |
| AI cleanup      | An optional change to dictated text. Identify a connected provider when relevant.                         |

Keep **Join**, **Open note**, **Set up recording** and **Record** distinct. A calendar connection supplies event information. Joining a call or copying a recording notice does not establish consent.

## Promises and limits

- Explain local processing by naming the operation. “Transcribe on your Mac after installing the engine” is useful. Avoid blanket claims about every network request.
- Mention model downloads, optional connected calendars, external cleanup providers, sharing destinations and read-only MCP access where relevant. An authorized MCP client can read typed notes. Ordinary share previews have separate controls.
- For Hindi–English meetings, describe switching languages naturally and reviewing English output. Keep the technical prompt setting in setup instructions. A mixed-language transcript example for users should use Latin script.
- Explain that enabling screen analysis can retain timestamped text and speaker evidence after frames are discarded. An image deliberately pasted into a private note is a separate attachment.
- Let the person make commitments. Prefer **Draft a follow-up email** and **Review draft**. A recipe prepares text for review. It never sends a message or creates a ticket on its own.
- Keep the speaker’s level of certainty. “Needs an estimate” does not assign the work. “Waiting on approval” does not imply a yes. Preserve conditions, changed dates, amounts, units and attribution. If the source is unclear, offer review.
- Describe performance only with the measured build, hardware, input length, engine, start and end points. A diarization run measures one stage. Leave synthetic examples and release claims clearly separated.

## Interaction copy

Use sentence case and short verbs. Repeat the object when a button must stand alone, including in an accessible name. Use the system’s spelling for **System Settings**, **Privacy & Security**, **Microphone** and **Accessibility**.

| State       | Example copy                                              | Detail to keep                                                  |
| ----------- | --------------------------------------------------------- | --------------------------------------------------------------- |
| First visit | “What’s on your mind?”                                       | Give a path that works without connecting a calendar.           |
| Download    | “Downloading Indic-Transcribe Flex”                       | Show measured bytes or progress when available.                 |
| Loading     | “Preparing the notes engine…”                             | Show elapsed time instead of a guessed percentage.              |
| Low memory  | “Your recording is saved. Close some apps and try again.” | Confirm the recording is durable before saying this.            |
| Review      | “Check this passage against the audio.”                   | Show timestamp, edit and keep options appropriate to the issue. |
| Delete      | “Delete transcript?”                                      | Explain what is removed and whether recovery is available.      |

Use the single ellipsis character for a continuing action. Keep periods for full sentences. Use a short translated error title and a separate actionable detail. Exclude paths, credentials and meeting content from public diagnostics. State the effect of enabling optional access before the person confirms it.

## Editing and verification

1. Edit the [English catalog](../src/i18n/locales/en/translation.json). Use i18next plural keys, named placeholders and the shared shortcut formatter. Keep visible labels and accessible names consistent.
2. Review other locale catalogs for changed meanings. If using `bun scripts/prune-locale-keys.ts`, inspect the diff for removed translations. Run `bun run check:translations`.
3. Check narrow windows, long names, right-to-left text, keyboard focus and a screen reader. Announce stage changes without reading every elapsed second.
4. For website copy, check the homepage, support, privacy policy and social previews together. Use [Store-specific copy](app-store-metadata.md) for the sandboxed distribution.
