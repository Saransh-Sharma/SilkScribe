# What you can do with SilkScribe

SilkScribe keeps your meetings, recordings and working notes together on your Mac. Start with a blank page or bring in a conversation. Open a decision weeks later and jump back to the words behind it.

[Try the app locally](./local-testing.md) · [Walk through a meeting](./silkscribe-meeting-experience.md) · [Check your build](./workspace-implementation-status.md)

## Find the right starting point

| What you want | Where to start | What you get |
| --- | --- | --- |
| Take notes immediately | Home → New note | A private page. No account, calendar, audio permission or model download needed to write. |
| Prepare for a recurring call | Home → Coming up | Open the occurrence, add questions and pull in context from earlier meetings. Join and recording are separate choices. |
| Record a conversation | Record meeting | Select the microphone and computer audio scope. Pause, resume, save for later or stop and transcribe. |
| Capture a bilingual call | Choose Indic-Transcribe Flex | Timestamped English turns for Hindi-English speech, speaker labels and local translation. Compare another engine on the saved audio. |
| Make sense of a screen share | Enable screen context | Inspect timestamped names, speaking cues, shared text and possible visual categories on supported calls. |
| Bring in an existing conversation | Import audio or Paste transcript | Work from a recording, text or timed subtitles without joining a live call. |
| Check a disputed detail | Open Transcript or a source in Notes | Seek to the original audio when available. Correct a speaker, inspect earlier wording or review a particular turn. |
| Follow a decision across calls | Chat → Sources | Ask about selected meetings, a folder, person, company or date range. Check the cited passages. |
| Turn discussion into a deliverable | Recipes | Try one of [53 recipes](./personal-recipes.md), save a copy, or write and test your own. Review drafts before copying. |
| Find or file related work | Library, Folders, People and Companies | Search passages, narrow by date, select several meetings and organize them without duplicating recordings. |
| Fix an interrupted job | Home → Needs attention | Return to the affected meeting, inspect the failed stage and retry with the available recording. |
| Write in another app | Voice typing | Dictate with a shortcut, customize vocabulary and style, and review dictation history separately. |

## Decide what leaves the Mac

- **Meeting inference** runs locally in a build with the required workers and downloaded models. Model installation contacts the configured download hosts. The meeting packs have pinned Hugging Face revisions.
- **Calendar connections** are optional. A file import is a snapshot. Connected providers and subscribed feeds need network access to refresh. Join opens a meeting link in another app.
- **Private writing** can guide your personal recap. Ordinary recipe runs use transcript material. Include private text in a question only when needed. Opting into Notes in a personal archive can include both your writing and generated material.
- **External access** is a separate choice. Check your dictation cleanup provider before sending text to a cloud service. Enabling library access for an external AI client allows that client to read supported content. Treat exported files, pasted text and connected clients as separate copies.

## Go deeper

[Calendar setup](./calendar-onboarding.md) · [Meeting models and memory](./meeting-inference.md) · [Export formats](./transcript-export-schema.md) · [Library recovery](./personal-library-recovery.md) · [Engineering guide](./silkscribe-execution-plan.md)
