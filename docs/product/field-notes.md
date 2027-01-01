# Field Notes · Designing SilkScribe

[Design tokens and controls](../../SilkDesign.md) · [Motion and avatar implementation](motion-and-avatars.md) · [Local test routes](local-testing.md) · [Writing guide](../copy-style-guide.md)

**Mac 1.4.0 · Refined A1**

Use the screens here to review the shipping app and [public site](#the-public-welcome). The [gallery](atelier/README.md) preserves the nine prototypes and the earlier audit. The [experiments](#next-experiments) below are open questions.

[First line](#a-first-line-of-your-own) · [Voice setup](#voice-setup-and-recovery) · [Recording](#writing-and-recording) · [Source review](#from-speaker-to-source) · [Art and layout](#one-valley-four-crops)

## A first line of your own

![Welcome in daylight. The private writing line sits above the valley.](field-notes/a1-welcome.jpg)

Type a question and press Return. The app saves one private page with the cursor where you left it. **Set up recording** opens audio choices beside your writing. With a blank line it opens setup without creating a note.

Returning profiles open Home. Choose **Settings → General → Open Welcome** to revisit the first screen.

If you leave before saving, the line stays in memory through lessons, voice setup, import and Home. Choose **Continue your private note** on Home to save it. Closing the session discards an unsaved line. Voice practice has its own draft.

| What to inspect | Desktop fixture |
| --- | --- |
| Opening and daily use | [Welcome at dusk](field-notes/a1-dusk.jpg) · [Agenda](field-notes/a1-agenda.jpg) · [Agenda at night](field-notes/a1-agenda-night.jpg) |
| Voice typing | [Setup](field-notes/a1-voice.jpg) · [Editable postcard](field-notes/a1-postcard.jpg) · [Practice and delivery](field-notes/a1-voice.mp4) |
| Recording and review | [Choose audio](field-notes/a1-setup.jpg) · [Live writing](field-notes/a1-live.jpg) · [Source and draft](field-notes/a1-source.jpg) · [First line through stop](field-notes/a1-setup.mp4) |

The Mac frames and clips use React browser fixtures with fictional data, simulated audio and simulated permissions. See [native test evidence](../releases/1.4.0-checks.md) for the installed app. The two valley illustrations are original generated artwork included locally. No screen depends on a remote image service.

## Decide what should move first

1. Write the visitor's immediate question. On Home it might be “What starts next?” During playback it becomes “Who agreed to send this?” For a permission failure it becomes “What do I need to do?”
2. Put the answer and the next action in the first useful view. Test the layout without artwork and with animation paused. A person should still understand the state, act, recover and leave.
3. Give the illustration one job. It can mark time, show who is talking, demonstrate a gesture or make an unfamiliar step less intimidating. Choose the smallest scene that does the job.
4. Choose the foreground change. When a speaker changes, enlarge one face and follow the words. When an answer opens, let the eye reach its source. Keep the scenery quiet during both.
5. Design the way out before animating the entrance. Preserve the last edit, selection, scroll position or playback time. Let someone take the next step while the animation finishes.

## How the screens fit together

| Where | First useful thing | Illustration and response | Keep steady |
| --- | --- | --- | --- |
| Welcome | Write, try voice typing, choose audio, explore a meeting, import or open Home | The saved guide floats over a wide valley. The local background can paint before settings arrive. | No surprise permission sheet. No empty white window while checking settings. |
| Home | A thin panorama, dates and the next meeting | The greeting follows local time. The valley follows the theme. Guest portraits respond below the horizon. Show only applicable setup help. | Calendar selection, event time, title and navigation. Keep the next meeting visible at compact heights. |
| First light | One missing requirement and the action that fixes it | The same guide reacts to a check, waits during work and acknowledges a change. A step label stays readable without color. | Check again, sample and exit. Keep a failed check distinct from denied access. |
| Morning light | Current key, hold or tap instruction and editable line | The landscape reaches the sidebar and fades into paper. The guide follows the actual dictation phase. | Cursor and draft. Avoid a second rectangular focus frame around the whole postcard. Preserve a visible writing line and high-contrast focus. |
| Postcard | The sentence the person just wrote | A single celebration. Mira and Devin arrive beside the saved guide. Offer the meeting first and the illustrated guide second. | Editing remains available. The user initiates the demo. No forced tour, folder creation or blank editor. |
| Speakers and playback | The person speaking and the exact words | Link the user's portrait deliberately. Let only a confidently identified speaker take focus. | Time, seek target and labels. A pause, overlap or unknown voice must read truthfully. |
| Editor, Chat and Library | Personal writing, scoped question or matching result | Put art in the margin. An inline citation can draw attention to one supporting turn. | Text selection, keyboard focus, evidence and the boundary around private writing. |
| Settings | The value, consequence and way to reverse it | Reserve a lively portrait for profile preview. Keep ordinary rows compact. | Saved preferences and validation. A reset of appearance preserves the motion preference. |
| Recording | Whether capture is live, its duration and how to stop | A measured input signal and a legible state. Minimize decorative movement near the timer. | Stop, pause, save and recovery must remain reachable. |
| Public website | See how the app works, then download the verified build | Let scroll reveal a sequence of scenes. Use the real product previews and silent fictional examples. | Normal scroll, readable copy, direct navigation, a working download and a motion control. |

### Review a spelling

![Dictionary settings showing a suggested spelling after two fictional corrections](field-notes/dictionary-review.png)

[Watch the review](field-notes/dictionary-review.mp4) in the Chromium fixture. **Settings → Dictionary** keeps saved words separate from suggestions. A person can add a name directly, including punctuation. Suggestions start off. With them on, correcting the same spelling in two different saved passages opens a choice here. Edit adjusts the proposal. Approve adds it to future dictation. Dismiss hides the pair until dismissals are reset. **Always replace this phrase** requires a separate choice when adding a term from a dictation.

The first correction stores a keyed fingerprint, passage reference, revision and expiry. The second matching passage lets the reviewer see the two spellings. Removing or reverting evidence withdraws its vote. Pending data expires after 30 days or sooner when cleared. Turning suggestions off preserves saved words. The profile keeps a private local key separate from the database. If local storage is unavailable, suggestions pause and manual entry stays available.

Edits in other apps require a second opt-in in the direct Mac build. Only an empty, supported native text area in TextEdit or Mail can qualify. Verify the focused window, field, UTF-16 range and exact insertion before considering a local change for up to ten seconds. Skip uncertain edits. The fixture uses fictional entries and simulated commands. It does not exercise Accessibility or real editor behavior.

### The public Welcome

![A golden guide, meeting and voice samples, and the Mac download above the morning valley](field-notes/website-welcome.jpg)

[Watch the two samples](field-notes/website-preview.mp4) in a Chromium browser fixture. The website opens on the same valley as the Mac app. The star changes the light. **Explore a meeting** answers “What did I promise?” Select 09:05 to reveal Sam’s exact words. **Try voice typing** writes a thank-you to Mira. The script never listens, sends a message or changes the Mac shortcut.

| First visit | Check a promise | Write back |
| --- | --- | --- |
| ![Phone Welcome with both samples visible](field-notes/web-welcome-phone.jpg) | ![Sam’s original words at 09:05 in the evening view](field-notes/web-promise-phone.jpg) | ![Sam’s thank-you to Mira on the voice postcard](field-notes/web-postcard-phone.jpg) |
| Keep the compatibility line on clear sky and the meeting control near the foot of the painting. | Escape returns to the invitation. **Read the meeting notes** focuses Sam’s row, even in landscape. | Holding or tapping the on-screen key reveals a fixed reply. The finished text can be selected or replayed. |

These frames use WebKit at 390 × 844 with reduced motion. The website uses the gold guide and a fictional cast. On Mac, show the person’s saved portrait and shortcut.

### Voice setup and recovery

![Voice model step with completed permission checks, Download and Not now in a compact window](field-notes/a1-model.jpg)

At 820 × 640 the next action and the way out both fit. Highlight the missing requirement. If the model is missing, let the person choose **Download**, **All engines** or **Not now**. The model details shown here are fixture data. Use [engine downloads](engine-downloads.md) for release sizes.

- **Ready.** Show the actual shortcut and whether to hold or tap. Keep the insertion point in the editable line.
- **Access changes.** Preserve the draft. Show the issue on Home and in Voice typing. Recheck silently on focus. Opening a permission prompt takes a click.
- **First success.** A take must start in practice and insert new text there. Typing, a sample and copying to the clipboard cannot earn the postcard. **Keep as note** saves the edited sentence. **Open blank email** leaves the recipient and message empty.

### Writing and recording

![A disconnected microphone leaves the private question and Keep writing available](field-notes/a1-start-failed.jpg)

In this simulated failure the question is saved. The microphone disconnected before recording began. Show the error next to **Start recording** and leave the editor available. **Keep writing** or Escape puts the cursor back where it was.

| Moment | What the person needs |
| --- | --- |
| Before capture | A prepared page has **Record** beside its source. **Set up recording** opens the choices when access or screen context needs attention. Save the latest title and writing before starting. |
| A source is missing | Offer **Record mic only** if computer audio is unavailable. If the mic is unavailable, show how to reconnect it. Keep enabled screen context and the chosen window visible. |
| During capture | Keep Pause, Resume and Stop in reach. The bar and orb use [the same signal](motion-and-avatars.md#keep-real-capture-honest). **Dictate here** restores the insertion point. Explain any gap while dictation borrows the mic. |
| After capture | Distinguish saved writing, saved audio and the final transcript. If processing fails, show which work survived and what can be retried. |
| Checking a promise | Show the [speaker and passage beside the editable draft](field-notes/a1-source.jpg). Check the current transcript before quoting, copying or keeping the draft. If the source has changed, ask the writer to review it again. |

#### Screen context and speaker review

![In the fictional product review, three Meet cues support the name Sam. The recording has no playback file, so the times are plain text.](field-notes/screen-speaker-review.png)

The [short silent walkthrough](field-notes/screen-review.mp4) uses fictional browser fixtures. The notebook stays editable throughout setup. Screen access is optional. A slow check or denied permission leaves **Record mic only** available when the mic is ready. **Stop screen** in the notebook or floating panel leaves audio running.

The call window can supply speaker cues and shared content independently. Mic-only recording cannot match remote voices. All-computer audio gives suggestions for review. A matching app and call window can support automatic labels. **Why this name?** shows the source and matching times. Play the corresponding audio where available, confirm or correct the name, or restore the numbered speaker. A manual correction takes priority.

A presenter can select a separate shared window. **Save selected slides** enables a button for an individual stable slide. **Save current slide** stores that image on this Mac with its timestamp. **View slide** is the first action that loads the image. Close it with Escape. Deleting one snapshot leaves extracted text intact. After recording, **Remove screen context** asks for confirmation and keeps personal writing and audio.

#### Choosing a model

Recording and file imports keep separate choices. Prefer a complete installed stack. For mixed Hindi and English speech, check Trelis, Maya and Flex in order with local translation and speaker separation. For English, check Parakeet v3 and then Qwen3 ASR with its aligner. Fast128 and Offline are distinct speaker model choices. Quick notes use Qwen3.5 2B and detailed notes use 9B. Keep automatic notes off until selected. Show the active model and explain a ready backup. A manual choice requires **Use once** to switch for the current job. Downloads require an explicit action.

### One valley, four crops

The Mac theme chooses [daylight](../../src/assets/field/a1-valley.webp) or [dusk](../../src/assets/field/a1-dusk.webp). Keep the artwork local. Each screen reserves a different part of the same illustration for reading.

| Surface | Placement | Protect |
| --- | --- | --- |
| [Welcome](../../src/components/workspace/welcome.css) | Lower 63% of the window, centered at 22% vertically | Clear sky behind the question, a single underline and the sample at the foot of the painting. |
| [Voice setup and practice](../../src/components/workspace/voiceStationery.css) | Upper edge of the pane, centered at 58% | The horizon fades into the writing surface. Leave the sidebar usable. |
| [Home](../../src/components/workspace/graphiteAgenda.css) | Contained panorama, centered at 51% | The gradient sits behind the greeting and mirrors for right-to-left text. The week and next call stay below the picture. |
| [Meeting](../../src/components/workspace/meetingPaper.css) | A feathered margin detail, centered at 67% | Let the title take priority. The image is at most 245 px wide. |

### The practice page

![Voice practice with a landscape flush to the sidebar, an editable writing line and a visible shortcut](../../site/public/voice-light.png)

The voice pane itself is the postcard. Keep the toolbar and writing column inside it. Avoid a second frame around the paper. Check the [practice layout](../../src/components/workspace/morningLight.css) and [voice styles](../../src/components/workspace/voiceStationery.css) with the sidebar open and closed.

### From speaker to source

![Devin is larger while speaking. A named active label, caption, elapsed time and pause control tell the same story.](field-notes/turn.jpg)

The active portrait takes up space visually without pushing its neighbor or changing the target for a second click. The name and moving sound marks reinforce the caption. Selecting a speaker seeks in the scripted conversation. In an actual meeting, use the real playback position.

![An answer about ownership with Mira's task expanded and the exact wording highlighted inline](field-notes/source.jpg)

The answer keeps the question in view. The timestamp and person lead to a precise highlighted phrase. Selecting **Ask another** gives focus back to the same question. **Next** names a destination. **Finish** always returns to Home. These two images show why motion has to end in a useful still frame.

## Art direction

- **Paper and ink.** Use warm ivory, brown-black type, thin warm rules and a restrained burnt-orange action. In dark mode use deep blue, cream and peach. Check [the night preview](../../site/public/voice-dark.png). Keep status colors paired with words or icons.
- **Type.** Use Instrument Serif for a human-sized title, date or short quotation. Manrope handles names, explanations, lists, navigation and buttons. Keep dense transcripts in a reading face. Use fallback fonts for scripts outside the bundled Latin range. Check line wrapping with real Spanish, Hindi and mixed-language sentences. Preserve the original wording beside any translation.
- **Shape.** Let a single landscape, short rule, stamp or ink mark establish the surface. Use shadows for an object with a reason to lift, such as a key under a fingertip or a notification preview. Prefer a line and whitespace between adjacent choices. Keep media, file names and timestamps aligned through state changes.
- **Illustration.** Use visible paper grain, simplified painted masses and imperfect printed edges. Compose at three depths. Leave quiet sky for controls, place blue hills and a small inhabited detail at the horizon, then let wheat, poppies or a branch enter from the foreground margins. The valley suggests arrival. The moonlit lake frames the website’s language examples. Keep a consistent direction of light across separately moving pieces.
- **Continuity.** Reuse a place with a changed sky, a lit window or one passing bird. The avatar and the user's words carry the story. Avoid a completely new mascot, palette or layout for every state.
- **Restraint.** If a paragraph is hard to read, simplify the background before adding a blur panel. If the next step is hard to find, remove competing actions before increasing saturation. If every object moves together, stop the largest layer first.

### Brief for a new illustrated lesson

> A wide, grainy printed landscape at the edge of a quiet lake just before sunrise. Distant blue hills and a small stone boathouse occupy the lower third. Reserve the middle of the sky for an expressive portrait and both upper corners for navigation. Keep the water calm behind captions. Warm paper shows through the paint. No baked lettering, interface, faces, moon or moving props. Supply a separate foreground reed cluster with a clean base for pivoting.

First try the existing valley, lake, margin atlas and transparent cutouts. When a new asset is justified, record its source and reuse rights. Inspect actual alpha edges against both papers. Keep essential text, portraits, controls and animated subjects separate from the backdrop. Preview narrow and wide crops at desktop scale and Retina density. Compare compressed bytes, resampling artifacts, baseline load and the app bundle diff. Keep art local for first use and offline operation. Check the app build when changing shared files in `site/public`.

## Use the existing components

| Need | Start here | Design decision |
| --- | --- | --- |
| Theme and paper | [Theme](../../src/theme.css), [paper](../../src/components/field/paper.css), [First light](../../src/components/workspace/firstLight.css), [site](../../site/src/site.css) | Use semantic variables in their existing scope. Sample contrast where the illustration and text actually meet. |
| Date strip and participants | [Personal](../../src/components/workspace/Personal.tsx), [AgendaWeek](../../src/components/workspace/AgendaWeek.tsx), [WeekStrip](../../src/ui/rare/WeekStrip.tsx) | Keep today distinguishable from the selected day. A hover preview must leave date and event controls accessible. |
| Calendar and speech checks | [NotificationAccess](../../src/components/workspace/NotificationAccess.tsx), [voiceAccess](../../src/components/workspace/voiceAccess.ts), [SetupHints](../../src/components/workspace/SetupHints.tsx) | Probes can update readiness silently. The user opens protected settings. Preserve typed work and leave an offline sample route. |
| Progress and recording | [WorkSteps](../../src/ui/rare/WorkSteps.tsx), [GlowOrb](../../src/ui/rare/GlowOrb.tsx), [SignalWave](../../src/overlay/SignalWave.tsx) | Bind progress to the operation. A decorative pulse can never claim that a microphone heard sound. |
| Notes and output | [SectionRail](../../src/ui/rare/SectionRail.tsx), [DraftEnvelope](../../src/ui/rare/DraftEnvelope.tsx), [RecipeReel](../../src/ui/rare/RecipeReel.tsx) | Keep named navigation, preview and review. Only the writer can decide to share a draft. |
| Optional reveal | [RevealCard](../../src/ui/rare/RevealCard.tsx), [cited answers](../../src/components/workspace/CitedAnswer.tsx) | A reveal is useful when the reader has a specific question. Keep mandatory setup, the main action and evidence discoverable. |

The [Rare UI review](rare-ui-component-review.md) records the original choices. The [local implementations and license](../../src/ui/rare/) determine what ships. Preserve attribution and inspect the real accessibility and state contract before importing another variant. Extend a fitting primitive before adding another dependency. The website and desktop share a design direction while keeping distinct build targets.

## Next experiments

These are small, reversible ways to deepen Field Notes. Each has a reason to stop.

| Experiment | Try | Keep it only if |
| --- | --- | --- |
| Late return to Home | Test one warm farmhouse window on the dusk painting. Keep the time and theme independent. | A person can still scan the next event without watching the house. A parked window needs no continuous JavaScript. |
| Speaker correction | When a user confirms a label, let the chosen portrait nod once while the corrected name updates in place. | Undo, overlapping voices and rapid relabeling all keep the right identity. No private name enters a sample. |
| Evidence review | Carry the same speaker and a short ink underline from a task to the cited clause. | A keyboard user can reach the source and return to the task. The text and timestamp are equally clear when still. |
| Quiet recording | Lower the visual activity of the sidebar while a real capture is running. | The result reduces distraction and work on the main thread. The live meter and Stop action remain easy to find. |

For a design review, show the current screen and one proposed change at the same size. Include a short silent recording, the settled frame, the reduced-motion version, the next action and one failure case. Label simulated events. Use only fictional material. Keep private transcripts, real names, calendar links and permission databases out of review assets.
