# Writing for SilkScribe

SilkScribe is a personal meeting notebook for Mac. Lead with the moment someone wants to recover. “Did the launch move to Monday?” gives a reader a reason to open a citation. “AI-powered insights” gives them little to check.

## A story to use across surfaces

Use a fictional product pilot to demonstrate the difference between a proposal and a commitment.

| Surface         | Example                                                                                   |
| --------------- | ----------------------------------------------------------------------------------------- |
| Home            | Product pilot · Today, 10 AM                                                              |
| Your notes      | Ask whether Finance needs a revised estimate.                                             |
| Transcript      | Sam · 0:06 · “We moved the launch from Friday to Monday. I’ll send the plan by Thursday.” |
| Decision        | Launch moved from Friday to Monday.                                                       |
| Action          | Sam will send the plan by Thursday.                                                       |
| Chat            | “What changed since the last call?”                                                       |
| Follow-up draft | “We’re aiming for Monday. Sam will send the plan by Thursday.”                            |

Link the decision and action to Sam’s turn. Keep the question about Finance in personal writing. Use the same dates across screenshots and demos. Label fictional examples as samples where a reader could mistake them for measured results.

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

Keep **Join**, **Open note** and **Record meeting** distinct. A calendar connection supplies event information. Joining a call or copying a recording notice does not establish consent.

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
| First visit | “Start with a note”                                       | Give a path that works without connecting a calendar.           |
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
