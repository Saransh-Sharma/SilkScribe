# Export a meeting

Open the personal archive preview to choose the text and format. **The default includes the edited transcript and speaker labels. Notes starts off each time.** Turning on Notes can include your own private writing as well as generated material. An enhanced recap may reflect ideas from your notebook. Read the entire preview before saving or sharing a copy.

| Format | Use it for | Details to check |
| --- | --- | --- |
| Markdown | A readable meeting record | Can include your writing, generated notes and footnotes with source excerpts. |
| JSON | Structured processing | Carries available timing, source revisions and selected metadata. Check the selected wording and evidence independently. |
| TXT | A plain transcript | Includes start times where available. An opted-in export can include private text. Structured recap sections require Markdown or JSON. |
| SRT and WebVTT | Subtitles | Require real timing. Exported cues preserve overlaps and do not include the private notebook. |

A notes-only Markdown or JSON export can retain the short passages behind the recap. Excluding speaker labels removes structured assignments and overlap provenance. Names spoken aloud or written into the text may still appear. Choosing edited wording hides discarded transcript text from the segment payload. A previously saved citation can still quote an earlier revision when Notes is enabled.

The [renderer](../../src-tauri/src/workspace/export.rs) rebuilds the output and compares its SHA-256 digest with the reviewed preview before writing. If the content changed, inspect a fresh preview. Exports omit managed audio paths, images, raw frames, runtime options, checkpoints and unaccepted note candidates. A saved file is independent of later library edits and deletions. For disaster recovery, follow the [library guide](./personal-library-recovery.md).

## JSON field reference

Transcript documents use `schema: "silkscribe.transcript"` and `version: 1`. A writing-only document exported without a transcript or generated recap can contain just `title` and `user_notes`. Handle that case before checking the schema.

| Field | Interpretation |
| --- | --- |
| `title`, `source`, `created_at`, `duration` | Recording metadata. Creation uses Unix seconds. Duration uses seconds. |
| `segments` | Selected turns with ID, start and end in seconds, selected text and nullable speaker ID. The original selection can include `original_text`. Edited segments omit that field. No word timing is implied. |
| `text_version` | Either `original` or `edited`. This choice does not change the saved excerpts supporting notes. |
| `speakers` | Per-meeting IDs and editable names. |
| `overlapping_turns`, `original_overlapping_turns` | Current overlap assignments and provenance before corrections when available. |
| `notes`, `notes_outdated` | Saved summary, decisions, actions and template sections when selected. The outdated flag indicates whether the notes predate the current transcript revision. |
| `user_notes` | Private writing included only with the Notes option when present. |
| `evidence` | Saved excerpts with transcript segment ID, text, timestamps and revision. Speaker IDs are null because an excerpt does not establish historical speaker identity. |
| `timing` | Either `segments` or `unavailable`. Legacy dictation has null evidence timestamps. Respect this field even if a segment contains placeholder numbers. |
| `consent` | Capture scope and reminder activity. Can be null for imports, dictation and older recordings. |

### Read a note and its sources

Each item carries `sources` containing segment IDs and `evidence` containing the exact saved excerpts. Each excerpt has a `segment_id`, text, nullable start and end, and nullable `transcript_revision`. The same segment can appear at multiple revisions across sections. Use the item's own excerpts to resolve the revision. Legacy notes may use the current transcript with a null revision where original provenance is unknown.

Owners and due dates may be null. An item with `origin: "user"` came from private writing retained during enhancement and may have no sources. AI items cite the transcript. The `reviewed` state records explicit review and clears when notes or transcript evidence change.

General notes omit `template` and `sections`. Other templates identify the type, such as `standup`, and supply ordered sections with `id`, an English `title` and `items` shaped like summary items. The decisions list can be empty.

### Interpret capture metadata

The `capture` object uses `{"kind":"microphone"}`, `{"kind":"all_audio"}` or an app identity such as `{"kind":"app","bundle_id":"us.zoom.xos"}`. The `reminder_shown_at` field contains Unix seconds or null. The `heads_up_copied_at` list records each copy in Unix seconds. Markdown can include the same record in a quoted line. A copy action cannot establish that participants received the message or agreed.

## Timing and subtitle compatibility

Markdown uses source footnotes containing supporting excerpts and actual timestamps when available. TXT includes segment start timestamps. SRT and VTT use preserved segment boundaries, omit empty/zero-duration turns, and are unavailable for legacy dictation without timestamps. Millisecond formatting is serialization precision, not a claim of millisecond alignment accuracy.

Subtitle cues are stably ordered by start time while retaining overlaps. Invalid negative/non-finite/reversed timing is rejected. Intervals that collapse to zero at millisecond serialization precision are omitted without extending their end time. WebVTT escapes literal markup characters according to the [WebVTT specification](https://www.w3.org/TR/webvtt1/). An opt-in Rust acceptance test writes both real export formats and checks their parsed timestamps and durations using development-only ffprobe.

```sh
CMAKE_POLICY_VERSION_MINIMUM=3.5 cargo test --manifest-path src-tauri/Cargo.toml --lib subtitle_outputs_parse_with_independent_ffprobe -- --ignored
```
