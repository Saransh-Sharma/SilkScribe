# SilkScribe design review

The second edition of A1 became the direction for Mac 1.4.0. See the [implemented screens](../field-notes.md) and [current tokens](../../../SilkDesign.md) for the shipping design. This gallery preserves the original comparisons, scripted interactions and 1.3.8 baseline.

Open [index.html](index.html) in a browser. Keep this folder together. The prototypes work offline, with no install or microphone access.

- [Review guide](guide.html) has 16 goals. Try one before opening its hints.
- [Product audit](audit.html) covers SilkScribe 1.3.8, with screenshots and 12 findings. Each finding links to a comparison.
- [Recommendation](recommendation.html) gives a pick for each workflow, tradeoffs, source links and the [results](recommendation.html#checks).

## A1 · Second edition

[Open Field Notes](A1.html) · [Compare both editions](index.html#/compare/Previous/A1/welcome) · [Watch the walkthrough](evidence/a1-walkthrough.mp4)

- Type a question on [Welcome](index.html#/A1/welcome) and press Return. Open recording setup and press Escape. You can keep writing in the same spot.
- [Try a line](index.html#/A1/practice) with the on-screen key. Edit it, keep it as a note or try it in Mail. The next press inserts it.
- In [Live recording](index.html#/A1/recording), put the cursor in your notes and choose **Dictate here**. Hold the on-screen key. The meeting mic drops out of the recording. The call itself stays live.
- [Open the recap](index.html#/A1/review). Check Thursday against Sam’s words at 09:05. **Draft follow-up** leaves private notes out by default.
- [Return to Home](index.html#/A1/home). The moon in the toolbar switches the valley to evening. In narrow windows, choose **Switch appearance** in the menu.

[First page](evidence/a1-welcome.jpg) · [Night](evidence/a1-dusk.jpg) · [Postcard](evidence/a1-postcard.jpg) · [Home](evidence/a1-home.jpg) · [Recording](evidence/a1-recording.jpg) · [Recap](evidence/a1-review.jpg)

The first edition is a frozen browser build in the three `a1-first` files. It runs independently in the comparison. The 1.3.8 reference remains a still image. The other eight directions are unchanged.

## Nine ways in

| Familiar | Field Notes, pushed further | Rethought |
| --- | --- | --- |
| [A1 · Field Notes](A1.html) | [B1 · Daybook](B1.html) | [C1 · Invisible Assistant](C1.html) |
| [A2 · Native Mac](A2.html) | [B2 · Conversation Notebook](B2.html) | [C2 · Timeline](C2.html) |
| [A3 · Expressive Guide](A3.html) | [B3 · Writing Desk](B3.html) | [C3 · Intelligent Workspace](C3.html) |

## Compare

Try [A1 and B3](index.html#/compare/A1/B3/welcome) with a call about to start. For repeat use, try [C1 and A2 in Mail](index.html#/compare/C1/A2/dictate). During a meeting, compare [the floating controls](index.html#/compare/A1/C2/call).

Choose a checkpoint to start both panes at the same moment. Switch to **Independent** for different starting points. The current product panel uses a related screenshot, which may show a different sample or a related failure.

In a full-size prototype, the sliders in the top bar simulate conditions. Try a reminder, a quiet mic or a failed write. Use the on-screen key for voice typing. The words and processing delays are scripted. You can change the sample phrase. Call time is condensed and the transcript has fixed example timestamps.

The heart saves a direction and checkpoint. In [Shortlist](index.html#/favorites), mark each entry **Keep**, **Change** or **Drop**, jot down why and export your choices. Visit order, drafts and choices stay in this browser. Use fictional text. Storage may be unavailable in private browsing.

**Resume** continues the last session for a direction. Opening a checkpoint or restarting replaces that direction’s active session. The shortlist stays intact. Close and reopen a recording through Resume to try interrupted capture. No real audio is saved.

## Examples

[All nine designs](evidence/gallery.jpg) · [Opening comparison](evidence/first-launch.jpg) · [Before and after saving](evidence/save-comparison.jpg)

[Voice typing in Mail](evidence/voice-demo.mp4) · [Record, pause and finish](evidence/meeting-demo.mp4) · [1.3.8 baseline](audit.html#motion) · [Art and prompts](art/README.md)

## Evidence

The [A1 checks](checks/field-notes.json) cover the second edition. [Test notes](checks/field-report.md) describe what changed. The original review follows.

See the [task matrix](checks/results.json), [continuous sessions](checks/workday.json), [returning users](checks/return.json) [baseline log](evidence/verification.txt) and [simulation log](checks/run-log.txt). A pass means a scripted browser check met its assertions. No user study or device qualification was performed.

The audit uses a separate snapshot of 99a5775. The working tree was at e6efe4e. The prototypes live here and share local components with the checkout. They do not write to the installed app, call Tauri, join meetings or send messages.

## Rebuild from the repository

The compiled gallery is included. For development, use the repository dependencies and run the following from its root.

```sh
node docs/product/atelier/build.mjs
node_modules/.bin/tsc -p docs/product/atelier
python3 -m http.server 4389 --bind 127.0.0.1 --directory docs/product/atelier
```

With the gallery running, use a second terminal. Browser checks need Playwright Chromium and WebKit. The optional clip generator needs FFmpeg.

```sh
cd docs/product/atelier
node checks/previews.mjs
STILLS=1 node checks/field-notes.mjs
node checks/field-clips.mjs
node checks/clips.mjs
node checks/screens.mjs
for engine in chromium webkit; do
  for check in gallery sample review meeting; do
    BROWSER="$engine" node "checks/$check.mjs"
  done
  for width in 820 1360; do
    BROWSER="$engine" WIDTH="$width" node checks/voice.mjs
  done
done
node checks/return.mjs
node checks/workday.mjs
node checks/layout.mjs
node checks/decision.mjs
node checks/offline.mjs
```

[Gallery](src/main.tsx) · [Scenario data](src/model.ts) · [Welcome](src/Welcome.tsx) · [Voice](src/Voice.tsx) · [Recording](src/Meeting.tsx) · [Review](src/Review.tsx) · [Lesson](src/Sample.tsx)

Controls adapted from [Rare UI](https://rareui.com). See the [license](licenses/RareUI.txt) and [other notices](licenses/). The gallery uses Botijo portraits, Lucide icons and local copies of Instrument Serif and Manrope.
