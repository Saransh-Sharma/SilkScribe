# Motion and animated avatars

[Field Notes visual direction](field-notes.md) · [Design system](../../SilkDesign.md) · [Repository instructions](../../AGENTS.md)

Use motion to answer three questions in order. What changed? Who is involved? Where am I? A live microphone, a failed insertion or a speaker correction takes priority over a glance, a drifting bird or an entrance. If disabling animation removes information, put the information into the settled state first.

The values below describe working examples in 1.3.5. They are reference points for related work. New timings should follow the content, input and cost of the interaction.

## Refined Field Notes on Mac

The [Welcome valley](field-notes/a1-welcome.jpg) stays fixed. The saved portrait tilts toward the writing line on focus and settles on blur. Opening a lesson removes the portrait and stops the movement. A paused profile or Reduce Motion keeps a still pose and the focused underline. The sample and postcard use scripted timing. Only a verified insertion into the practice field can open the first postcard automatically.

Compare the [voice walkthrough](field-notes/a1-voice.mp4) and [recording walkthrough](field-notes/a1-setup.mp4) with motion off. Both clips use fictional browser fixtures. During a meeting, pause interrupts the live preview and meters. Resume needs new samples. The editor and its cursor stay in place when the audio source changes.

## Choose the clock

| Change | Source of truth | Shape of the movement | How it stops |
| --- | --- | --- | --- |
| Press, hover, panel | Pointer or keyboard and the semantic control state | 90 ms press, 140 ms hover, about 240 ms for state, 340 ms panel | Reverse from the current state. Unblock input immediately. |
| Live speech | Native events, current take and measured energy | Listening pose, actual signal, clear stop control | Silence, cancellation, failure or completion. No fake active samples. |
| Transcript | Playback position and ordered segments | Select a single speaker and emphasize the current words | Pause, gaps, overlaps, seeking, a missing label or another document |
| Lesson | Local elapsed time or an explicit selection | One demonstrative action, a short rest, then its consequence | Pause, seek, user choice, finish or unmount |
| Ambient scene | Local time, visibility and optional pointer position | Multi-second cycles with long still portions | Reduced motion, Pause ambient motion, hidden window or offscreen host |
| Website sequence | Visible scroll position | Layered arrival and a stable reading composition | Scrolling stops, the section leaves view or motion is disabled |

Use independent elements for a parent's entrance, its child's hover response and a grandchild's idle motion. Two animations writing `transform` on the same node will replace each other. Keep layout, hit regions and keyboard order stable. Use transforms, masks and opacity on small layers where possible. Inspect actual paint cost, especially for masks and large translucent backgrounds in WebKit.

## Build a place that changes through the day

[Scenery.tsx](../../src/components/field/Scenery.tsx) owns composition. [light.ts](../../src/components/field/light.ts) chooses the pair of adjacent images. [scenery.css](../../src/components/field/scenery.css) controls layering and motion. [The field art](../../src/assets/field/) supplies the printed plates and cutouts.

**Home.** Render `<Scenery />` for the time-dependent strip. The eight plates in `day.webp` are stacked vertically. The anchors in local time are midnight, 05:00, 06:30, 09:00, 12:30, 16:30, 18:30 and 20:30. Midnight wraps toward the next dawn. Interpolate the top layer using the smooth curve `n²(3 − 2n)`. Keep the lower plate opaque. Both layers must agree on horizon and crop so the distant ridge stays still. Test 23:59 → 00:00, 02:59 → 03:00 and both sides of every anchor.

The sun and moon follow an illustrated arc, with the daytime interval running from 05:42 to 19:27. This is local clock art, independent of geolocation, weather and system appearance. Keep the disc visible against the sky and let it fade at the ends. Changing the app theme should preserve the time of day. The moving scene samples local time every 30 seconds and resynchronizes on focus and visibility changes. Avoid a continuous React clock for this work.

**Working motion references**

| Object | Existing timing | What to watch |
| --- | --- | --- |
| Trees | 1.4 s growth, then 6.7 s alternating sway | Anchor the base. The shared sway ranges from −1.5° to 3°. Avoid a sliding trunk. |
| Flowers | 4 s alternating sway | Stagger phases. Let only a few foreground shapes lean far enough to notice. |
| Sun and water | 4 s dawn entrance, 7 s glint | A glint is invisible for most of the cycle. Keep the bright point away from text. |
| Birds | 35 s flight, 1.8 s alternating wing motion | Separate the path from the wing action. Fade before wrapping across the frame. |
| Evening | 24 s fog, 48 s shooting star | Use long rests between rare details. Let the horizon and high-contrast words stay still. |
| Margin | 600 ms entrance, 17 s paper light, 82 s windmill | A sidebar is peripheral. Its hover should be detectable when sought out. |

**Margins.** `<Scenery scene={index} />` uses the three-column, four-row `margins.webp` atlas. Preserve its cell order. The position is column × 50% and row × 100 / 3%. The [workspace route map](../../src/components/workspace/Workspace.tsx) chooses Home 0, capture 1, reading 2 or 3, Chat 4, people and companies 5, library fallback 6, recipes 7, voice 9 and settings 10. Look for direct consumers of 8 and 11 before editing the atlas. A new crop can affect several routes.

The pointer response in `Picture` normalizes and clamps local coordinates. The horizontal offset is at most 1.5 px either way and the vertical offset at most 1 px. A pool of light can follow the pointer independently. Keep decorative elements hidden from assistive technology. Preserve the navigation click area. Check short windows before adding height to the lower margin.

**An example sequence for a new illustration.** Reserve the final geometry first. Bring the print into view. Let two foreground trees unfold from their roots a fraction of a second apart. Reveal the sun from behind the ridge, then send a flock through the remaining quiet area while the nearest flowers begin to sway. Let it settle. If the visitor scrolls back, map the big movements to the current position. Avoid queueing multiple timed entrances. For reduced motion, show the complete landscape at once. Reserve this sequence for places where users have time to watch it.

## Give the same person the same face

The desktop entry point is [Portrait.tsx](../../src/components/field/Portrait.tsx). It wraps `Botijo` from `botijo-site/react`. The package alias is intentional. Inspect [package.json](../../package.json) and the installed type definitions before using new library features. Keep the wrapper as the owner of gestures, visibility, finish and pointer response.

- **Self.** Pass `mine` and a stable identity. Read `settings.field_profile` through the wrapper. The initial profile is a Butter star in plush. Settings lets the user choose shape, color and finish. Preview changes across the sidebar, setup, lessons, speaker assignment and playback. A pause choice survives an appearance reset. Never seed the user from a meeting name or speaker position.
- **Real guest.** Use a stable local identity already available to that surface. The wrapper deterministically derives a shape, tone and finish. Names may collide and people may rename themselves. A face alone cannot establish who someone is. Keep the label visible, preserve corrections and use the explicit meeting-level “This is me” association. Do not infer that two speakers in different meetings are the same person.
- **Fictional cast.** The onboarding guide uses the saved profile. Mira is a coral plush flower and Devin a sky-blue gloss squircle. The website already has Mira, Dev and Sam in its own sample. Use fixed preview slots only in examples. Never turn a sample into a saved recording, a real task or an identity link.
- **Scale.** In the desktop wrapper, idle animation begins at 40 px. Speaking can activate a smaller face. Eye following and Botijo interaction begin at 42 px when moving. Larger moments are for setup, a featured participant and playback. A dense list should stay calm. The outer accessible button is a separate decision from the Botijo pointer behavior. Give the button an action and name or render a decorative span. Never nest buttons.
- **Shape and finish.** Plush catches the light at the edges and gives the guide a soft silhouette. Gloss reads cleanly at small sizes. Keep both finishes in a group where the cast supports them. Change the pose, emphasis and label on a turn. Preserve the same face throughout.

### Bind a sustained pose and a short reaction separately

A pose follows a condition for as long as it is true. A gesture fires once at an event boundary. Allocate a new reaction object in the event handler and retain it through unrelated renders. The wrapper compares the object with the last reaction. An inline object created during every render can repeatedly interrupt the gesture. Conversely, reusing a single constant object across repeated actions can suppress a legitimate replay.

```tsx
const [reaction, setReaction] = useState<{ gesture: Gesture }>();

<Portrait
  identity="self"
  mine
  size={96}
  pose={checking ? "thinking" : "idle"}
  reaction={reaction}
/>

// After the check resolves for the current request
setReaction({ gesture: confirmed ? "nod" : "shake" });
```

Use the typed `State` and `Gesture` from `botijo-site/react`. Provide text and focus behavior independently. Ignore a superseded response. Clear delayed cues on navigation, a new take, pause or unmount. Never delay a repair button until a face has finished moving.

| Event | Example reaction | What the person needs to see |
| --- | --- | --- |
| Focus enters the practice line | Listening and a nod | A visible caret and the saved shortcut. Focus alone cannot claim recording. |
| Native recording starts | Listening and nod | A recording label, level and release instruction |
| Hands-free locks | Listening and hop | The new way to stop |
| Transcribing or processing | Thinking and stretch, then working and shine | A status matched to the native phase |
| No speech, error, cancellation | Confused and doubletake, error and shake, idle and bow respectively | An honest outcome, intact text and a safe retry |
| First real insertion | Cheer, then the dance | An editable sentence and an optional invitation |
| Speaker handoff | New speaker speaks, previous speaker listens and acknowledges | Name, caption, state and timestamp change together |
| Evidence opened | Emphasize the cited speaker and acknowledge the choice | Exact words and timestamp attached to the selected claim |

[MorningLight.tsx](../../src/components/workspace/MorningLight.tsx) starts a take only when the practice field owns focus. Require both a native success and changed, nonempty text. The current grace period is 800 ms for insertion to arrive. A clipboard-only success, a typed sentence, an empty result or a sample must never trigger onboarding success. Moving focus elsewhere must not pull the cursor back. Preserve the draft in the workspace through the tour. Keep it in session state until the user chooses to save it.

[IllustratedLessons.tsx](../../src/components/workspace/IllustratedLessons.tsx) starts the postcard celebration after 180 ms. The guide cheers, then the wrapper schedules wiggle at 830 ms, spin at 1,560 ms, hop at 2,380 ms and bow at 3,050 ms relative to the cheer. Mira and Devin hop into the scene. Let editing, Back, the meeting invitation and Home work throughout. The celebration belongs to the first successful take in this journey. Reopening the card, replaying a lesson and checking a permission are separate events.

## Direct a silent conversation

The lesson is a short, local script. After a deliberate invitation, play once. At 0:00 Mira suggests Friday. At 0:05 Devin explains Legal's review. At 0:10 Mira chooses Monday and offers to send the draft. At 0:15 show questions. Keep the three time targets, pause and skip reachable throughout. Clamp progress and handle hidden documents. Test a backwards jump while the current speaker is moving.

- Use the existing 0.70 listener scale and 1.07 active scale on the inner figure as a starting point. Keep the container and label anchored. The source view can emphasize the cited figure at 1.22. A citation is evidence and should not look like new speech.
- The active words light over about the first 3.35 seconds of each five-second turn. Leave time to read. Announce a complete sentence with its speaker. Keep decorative bars out of the accessibility tree.
- Stagger the four questions by 65 ms. Keep the selected question present, then reveal the short answer, explanation and sources. The current answer entrance takes 540 ms with an 80 ms delay. Sources follow with a 410 ms delay. The six source actions across the four questions should each expand the right phrase. Keep an inference qualified and an unknown approval unresolved.
- The short lessons have three parts each. The reply takes 8.1 seconds, transcription 9.9 seconds and the calendar has a 7.5-second timeline with a deliberate wait on the notification. Keep the illustrated hold key operable by pointer and keyboard. A chosen transcript line pauses on the speaker. The calendar waits for **Join Teams** or **Join huddle**, then shows the call beside the transcript. **Start sample** only changes the demonstration.
- The illustration uses Teams and Slack. Native reminders use the checked invitation for Teams or Zoom. Real notification actions revalidate the event, open the correct meeting and prepare transcription. The recording decision remains explicit.

### Keep real capture honest

**One signal in two places.** The [note bar](../../src/components/workspace/RecordingBar.tsx) and [floating orb](../../src/meeting-orb/MeetingOrb.tsx) share [the same state calculation](../../src/meeting-orb/recordingSignal.ts). Start the panel on the active display, keep it there during hover, expansion and drag, and avoid taking focus from the call. The in-app bar must remain usable even if the panel fails. Keep the portrait stable and let the meter carry the signal.

| Observation | Visible response |
| --- | --- |
| Start or Resume accepted, first mic write pending | Show Starting and zero the meter. Wait for the writer before indicating capture. |
| A buffer has been written | Show Recording and elapsed time. A silent buffer is valid. Only measured peaks should change the glow. Hide the computer meter in mic-only mode. |
| Three seconds of consecutive all-zero mic samples | Warn in the note and expanded orb. Keep time and controls available. Clear the warning on real input. Pause and deliberate mic gating reset this count. |
| Dictation borrows the mic | Explain the gap. Exclude the gated mic from the glow. Computer audio may still contribute if enabled. |
| Pause confirmed | Hold elapsed time, zero the meters, show Paused and offer Resume. Exclude audio received during the pause. |
| No status update for 3.1 seconds | Show Checking recording and reconcile with native status. A mic stall detected by the writer or a failed write needs an explicit warning. |
| Stop in flight | Show Saving audio. Leave note autosave independent of the audio and transcription result. |

Test with reduced motion and a silent room. The label, elapsed time, source and controls should still explain what happened. Check [physical Fn and the floating panel](local-testing.md#check-recording-and-push-to-talk-separately) separately from the fixture.

[Speaker lookup](../../src/components/field/speaker.ts) expects time-ordered transcript segments. Its prefix index supports a backwards seek. It returns no speaker in gaps and overlaps. Test an exact end boundary, one turn nested within a longer turn, unknown labels, an edited name and an undone self assignment. Rebuild the lookup when the underlying segments change. Do not reuse the demo's alternating speakers for recorded material.

### Voice typing over another app

Reserve the portrait for onboarding, practice and the notebook. The [Fn overlay](../../src/overlay/RecordingOverlay.tsx) is a small, click-through signal. Keep it on the same screen edge throughout the take. Do not add an avatar or elapsed time here. Meeting controls and their timer belong to the separate meeting panel.

- **Hold.** Keep the recording dot steady against the edge of the printed valley. [SignalWave](../../src/overlay/SignalWave.tsx) draws 30 bars in one SVG path. Use measured peaks at most every 50 ms, clear stale input after 300 ms and warn after three seconds of silence. Do not replay the lesson equalizer here. A lock transition preserves the current take.
- **Release.** Replace the waveform with an ink stroke in the same footprint. Use a text label for reduced motion or the app’s motion pause. Keep relevant command and cleanup context. Retire the signal listener for the previous waveform.
- **Insertion.** Show the delivered words without a heading or checkmark. Preserve punctuation, direction and line breaks. Keep up to three lines on screen for 1.5–3.6 seconds, depending on length. A skipped cleanup retains the words plus a short notice. Never silently turn on a provider to populate the preview.
- **Interruptions.** Starting another take cancels the prior dismissal. Test stale input, failure, a new press during the result, long unbroken text and both themes at 400 × 116. The fixture uses sample data. Check real Fn insertion separately on a Mac.

## On the website

[Welcome](../../site/src/Welcome.tsx) holds the title and actions still while the guide cheers and the evening valley fades in over 520 ms. Selecting morning removes that layer immediately. The meeting sheet opens over the current light. Escape restores focus. Following the note moves directly to Sam’s line, skipping the scroll-driven speaker changes.

The [voice example](../../site/src/VoiceTryout.tsx) uses a fixed button and a scripted thank-you. A press moves the keycap. Release writes a word every 89 ms. Escape, losing focus or leaving the scene cancels an unfinished hold and preserves the previous reply. Once released, leaving the scene settles the line. Pause and reduced motion reveal it immediately. Check the [still](field-notes/website-welcome.jpg) and [silent browser recording](field-notes/website-preview.mp4) for framing. These samples do not test hardware.

[Cast](../../site/src/cast.tsx) owns the public characters and motion preference. Its watchers look toward the current speaker, acknowledge at 490 ms or 820 ms and release gaze after 1,850 ms. A new turn or cleanup cancels pending cues and clears the gaze target. Dev stays glossy. Larger portraits of the other characters use plush at 54 px and above. Moving faces below 40 px use a slower rate. The website has its own motion policy. Avoid copying these thresholds into the desktop wrapper.

[Scenery](../../site/src/scenery.tsx) measures a visible scene once per scheduled animation frame. Travel is the clamped ratio of viewport height minus scene top to viewport height plus scene height. This lets a trackpad, wheel, keyboard jump or reverse scroll reach the same pose. The paper moves from plane to boat to letter during the crossing. [Story](../../site/src/story.tsx) coordinates the narrative. Respect manual selection, browser history, resize and a mid-page entry. Do not force a person to finish an animation before following a download link.

## Accessibility, performance and review

1. **Check the settled screen first.** Disable animation. Read the title, named controls, selected state, reason for failure and path forward. Verify the order with Tab and Shift-Tab. Space or Return should operate native buttons. Escape should preserve drafts and never compete with composition or a focused editor.
2. **Test motion independently.** [useMovement](../../src/components/field/movement.ts) combines component eligibility, intersection, document visibility, the saved pause preference and the OS media query. Detach listeners and timers on cleanup. Test Reduce Motion, Pause ambient motion and a hidden window separately. The silent meeting's elapsed time and a paused decorative layer are different controls. Keep pause, replay, manual steps and skip usable even when the illustration is still.
3. **Inspect the edge cases.** Compare light and dark at 820 × 640 and 1160 × 740, then check the app's supported minimum. Collapse the sidebar. Increase text size. Try long names, mixed scripts, RTL and a disconnected microphone. Verify focus, drawer edges, footer actions and portrait clipping in WebKit as well as Chromium. Check the real Mac window for a first-paint flash.
4. **Profile the expensive part.** Compare idle, an active turn, rapid seek, a long list and the hidden screen. Inspect frame time, paint regions, layout shifts, JS wakeups, memory after repeated mount/unmount and audio continuity. A hidden decorative loop should have no recurring visual work. Record the device and measurement method before claiming improvement.
5. **Exercise real boundaries.** Start a fresh profile with no grants. Check the prompt-free zero state, retry, revocation and re-entry. With permission, hold the actual shortcut, speak, release and confirm one insertion in the active field. Repeat in another app, then cancel a take. Distinguish a simulated phase, a software key event, a physical key press and a live microphone in the report.

### Reproduce the design review

Run the following from the repository root. A running Vite instance can serve the browser fixture on port 1420. Use one server per port. To run the whole desktop suite against a separate fixture on port 1439 in Chromium and WebKit, run `bunx playwright test --config=playwright.mac.config.ts --workers=2`.

```sh
bun run dev
# In another terminal
bunx playwright test tests/a1Home.spec.ts tests/a1Integration.spec.ts tests/a1Review.spec.ts tests/field.spec.ts tests/postcard.spec.ts tests/workspace.spec.ts tests/calendarJoin.spec.ts --workers=1
bun run lint
bun run build
bun run check:translations
bun run build:site
bun run test:site
```

Use [fresh Welcome](http://localhost:1420/playwright/workspace-fixture.html?startup=fresh&empty=1&dictation=ready&fn) for the fictional meeting and [returning Home](http://localhost:1420/playwright/workspace-fixture.html?startup=returning&dictation=ready) for recovery. The fixture simulates native commands. See [postcard tests](../../tests/postcard.spec.ts), [portrait tests](../../tests/field.spec.ts) and [website tests](../../site/tests/pages.spec.ts) for stable controls. For a visual comparison, fix local time before navigation, wait for fonts and compare the same turn. Keep at least one normal-motion run to catch interrupted transitions and one still run to verify the endpoint.

Record each change with the surface, state, trigger, previous behavior, new behavior, reduced-motion result, failure recovery, tests, observed performance and unverified assumptions. Keep fictional screenshots free of account data. Update this guide whenever a timing, identity rule or navigation destination changes.
