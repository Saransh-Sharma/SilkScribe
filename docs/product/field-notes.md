# Field Notes · Designing SilkScribe

[Design tokens and controls](../../SilkDesign.md) · [Motion and avatar implementation](motion-and-avatars.md) · [Local test routes](local-testing.md) · [Writing guide](../copy-style-guide.md)

Field Notes is a personal notebook with an illustrated sense of place. Imagine opening the app at 7 am, glancing at a meeting at noon and looking for a promise late that evening. The light in the valley can move all day. The meeting title, its speaker and the place to find the promise should stay familiar.

The Mac app uses the refined A1 direction in 1.4.0. The [design gallery](atelier/README.md) records the alternatives. The screenshots use fictional data. Sections marked **Next experiment** describe proposals. Check the linked code before copying any value into a new component.

## A first line of your own

![Welcome in daylight. The private writing line sits above the valley.](field-notes/a1-welcome.jpg)

Open **Settings → General → Open Welcome** to revisit this page. Returning profiles still open Home. Writing a line and pressing Return saves the private text with its document. The cursor stays where you left it. Choosing **Set up recording** with text opens the same page beside the source controls. With no text it opens setup without creating a note.

An unfinished line stays in memory while you explore a lesson, open voice typing, import audio or visit Home. **Continue your private note** opens it from Home. It disappears when this session ends. The voice practice field has a separate draft.

| What to inspect | Desktop fixture |
| --- | --- |
| Opening and daily use | [Welcome at dusk](field-notes/a1-dusk.jpg) · [Agenda](field-notes/a1-agenda.jpg) · [Agenda at night](field-notes/a1-agenda-night.jpg) |
| Voice typing | [Setup](field-notes/a1-voice.jpg) · [Editable postcard](field-notes/a1-postcard.jpg) · [Practice and delivery](field-notes/a1-voice.mp4) |
| Recording and review | [Choose audio](field-notes/a1-setup.jpg) · [Live writing](field-notes/a1-live.jpg) · [Source and draft](field-notes/a1-source.jpg) · [First line through stop](field-notes/a1-setup.mp4) |

These frames and clips use the React desktop views with fictional data, simulated audio and simulated permissions. The two valley illustrations are original generated artwork included locally. No screen depends on a remote image service.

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
| Home | A thin panorama, dates and the next meeting | Local light changes slowly. Larger participant portraits below the horizon acknowledge hover. Show only applicable setup help. | Calendar selection, event time, title and navigation. Keep the next meeting visible at compact heights. |
| First light | One missing requirement and the action that fixes it | The same guide reacts to a check, waits during work and acknowledges a change. A step label stays readable without color. | Check again, sample and exit. Keep a failed check distinct from denied access. |
| Morning light | Current key, hold or tap instruction and editable line | The landscape reaches the sidebar and fades into paper. The guide follows the actual dictation phase. | Cursor and draft. Avoid a second rectangular focus frame around the whole postcard. Preserve a visible writing line and high-contrast focus. |
| Postcard | The sentence the person just wrote | A single celebration. Mira and Devin arrive beside the saved guide. Offer the meeting first and the illustrated guide second. | Editing remains available. The user initiates the demo. No forced tour, folder creation or blank editor. |
| Speakers and playback | The person speaking and the exact words | Link the user's portrait deliberately. Let only a confidently identified speaker take focus. | Time, seek target and labels. A pause, overlap or unknown voice must read truthfully. |
| Editor, Chat and Library | Personal writing, scoped question or matching result | Put art in the margin. An inline citation can draw attention to one supporting turn. | Text selection, keyboard focus, evidence and the boundary around private writing. |
| Settings | The value, consequence and way to reverse it | Reserve a lively portrait for profile preview. Keep ordinary rows compact. | Saved preferences and validation. A reset of appearance preserves the motion preference. |
| Recording | Whether capture is live, its duration and how to stop | A measured input signal and a legible state. Minimize decorative movement near the timer. | Stop, pause, save and recovery must remain reachable. |
| Public website | See how the app works, then download the verified build | Let scroll reveal a sequence of scenes. Use the real product previews and silent fictional examples. | Normal scroll, readable copy, direct navigation, a working download and a motion control. |

### The public Welcome

![A golden guide, meeting and voice samples, and the Mac download above the morning valley](field-notes/website-welcome.jpg)

[Watch the two samples](field-notes/website-preview.mp4) in a Chromium browser fixture. The website opens on the same valley as the Mac app. The star changes the light. **Explore a meeting** answers “What did I promise?” and opens Sam’s original line. **Try voice typing** writes a thank-you to Mira. The script never listens, sends a message or changes the Mac shortcut.

Keep the download and compatibility line on clear sky. Leave the meeting control over the path at the bottom of the painting. The website uses the default gold star and a fictional cast. It cannot see the visitor’s saved portrait.

### Writing and recording

**Keep writing** or Escape in the audio controls returns to the open editor. A prepared page stays mounted beside setup. At compact widths the audio controls move above it. Before starting capture, flush both private text and title changes. A microphone-only fallback is always explicit. Backing out, a failed start or a missing calendar must leave the writing available.

For an open follow-up, show the speaker and timestamp. Recheck the quoted turn against the saved transcript. If it has changed or needs review, ask the writer to check it again. The draft starts with the source alone. The writer can copy or keep it privately.

An empty note should invite typing. Give the title, paper and insertion point the most space. Keep one primary **Record** action beside the source, with filing and export under **More options**, formatting under **Aa** and questions collapsed. The source opens the recording setup for that same note. Keep the date visible and the illustration small enough to leave room for a long title.

In setup, show the microphone and computer audio status before the start button. Put engine, calendar and additional context choices under **Recording options**. Keep enabled screen context visible before capture and let the user review it. If computer audio is unavailable, offer **Record mic only** beside an explanation of what will be missing. When the microphone itself is unavailable, explain how to restore it. At 800 × 540, the recovery or start action should fit on the first screen.

During capture, replace Record with a persistent status bar. Keep Pause or Resume next to the signal and make the stop action distinct. A saved note, a live preview and recorded audio are three independent facts. Preserve private text when a start fails and show the error near the action. See [the signal rules](motion-and-avatars.md#keep-real-capture-honest).

### A composition to reuse

![Voice practice with a landscape flush to the sidebar, an editable writing line and a visible shortcut](../../site/public/voice-light.png)

The landscape belongs to the pane. Put the toolbar in the open sky and keep the horizon below it. In the setup and practice views, let the illustrated background meet all four edges of the available main pane. Constrain the reading measure **inside** it. A centered paper rectangle inside a rounded outer page brings back the double frame the design removed. The small postmark and the ruled writing line are enough to suggest a postcard.

The Home panorama is a different composition. It is a compact agenda element inside a reading column. Its rounded perimeter belongs to that element. Avoid changing a shared selector just to remove a border on one route. Check [the pane-specific rules](../../src/components/workspace/morningLight.css) with the sidebar expanded and collapsed.

### A handoff to reuse

![Devin is larger while speaking. A named active label, caption, elapsed time and pause control tell the same story.](field-notes/turn.jpg)

The active portrait takes up space visually without pushing its neighbor or changing the target for a second click. The name and moving sound marks reinforce the caption. Selecting a speaker seeks in the scripted conversation. In an actual meeting, use the real playback position.

![An answer about ownership with Mira's task expanded and the exact wording highlighted inline](field-notes/source.jpg)

The answer keeps the question in view. The timestamp and person lead to a precise highlighted phrase. Selecting **Ask another** gives focus back to the same question. **Next** names a destination. **Finish** always returns to Home. These two images show why motion has to end in a useful still frame.

## Art direction

- **Paper and ink.** Use warm ivory, brown-black type, thin warm rules and a restrained burnt-orange action. In dark mode use charcoal, cream and peach. Check [the night preview](../../site/public/voice-dark.png). Keep status colors paired with words or icons.
- **Type.** Use Instrument Serif for a human-sized title, date or short quotation. Manrope handles names, explanations, lists, navigation and buttons. Keep dense transcripts in a reading face. Use fallback fonts for scripts outside the bundled Latin range. Check line wrapping with real Spanish, Hindi and mixed-language sentences. Preserve the original wording beside any translation.
- **Shape.** Let a single landscape, short rule, stamp or ink mark establish the surface. Use shadows for an object with a reason to lift, such as a key under a fingertip or a notification preview. Prefer a line and whitespace between adjacent choices. Keep media, file names and timestamps aligned through state changes.
- **Illustration.** Use visible paper grain, simplified painted masses and imperfect printed edges. Compose at three depths. Leave quiet sky for controls, place blue hills and a small inhabited detail at the horizon, then let wheat, poppies or a branch enter from the foreground margins. The valley suggests arrival. The moonlit lake gives a recording a quieter setting. Keep a consistent direction of light across separately moving pieces.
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
| Notes and output | [SectionRail](../../src/ui/rare/SectionRail.tsx), [DraftEnvelope](../../src/ui/rare/DraftEnvelope.tsx), [RecipeReel](../../src/ui/rare/RecipeReel.tsx) | Keep named navigation, preview and review. A motion flourish cannot send a message. |
| Optional reveal | [RevealCard](../../src/ui/rare/RevealCard.tsx), [cited answers](../../src/components/workspace/CitedAnswer.tsx) | A reveal is useful when the reader has a specific question. Keep mandatory setup, the main action and evidence discoverable. |

The [Rare UI review](rare-ui-component-review.md) records the original choices. The [local implementations and license](../../src/ui/rare/) determine what ships. Preserve attribution and inspect the real accessibility and state contract before importing another variant. Extend a fitting primitive before adding another dependency. The website and desktop share a design direction while keeping distinct build targets.

## Next experiments

These are small, reversible ways to deepen Field Notes. Each has a reason to stop.

| Experiment | Try | Keep it only if |
| --- | --- | --- |
| Late return to Home | A single farmhouse window warms as evening settles. Reuse the existing light phase. | A person can still scan the next event without watching the house. A parked window needs no continuous JavaScript. |
| Speaker correction | When a user confirms a label, let the chosen portrait nod once while the corrected name updates in place. | Undo, overlapping voices and rapid relabeling all keep the right identity. No private name enters a sample. |
| Evidence review | Carry the same speaker and a short ink underline from a task to the cited clause. | A keyboard user can reach the source and return to the task. The text and timestamp are equally clear when still. |
| Quiet recording | Lower the visual activity of the sidebar while a real capture is running. | The result reduces distraction and work on the main thread. The live meter and Stop action remain easy to find. |

For a design review, show the current screen and one proposed change at the same size. Include a short silent recording, the settled frame, the reduced-motion version, the next action and one failure case. Label simulated events. Use only fictional material. Keep private transcripts, real names, calendar links and permission databases out of review assets.
