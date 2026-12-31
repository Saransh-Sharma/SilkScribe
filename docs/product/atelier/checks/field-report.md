# A1 · Field Notes, second edition

[Try it](../A1.html) · [Compare both editions](../index.html#/compare/Previous/A1/welcome) · [Walkthrough](../evidence/a1-walkthrough.mp4)

| Moment | First edition | Second edition |
| --- | --- | --- |
| [First minute](../evidence/a1-editions.jpg) | A small button over the artwork led to a sample meeting title. | Type a private line on Welcome. Return keeps the same words and cursor. |
| [Practice](../evidence/a1-postcard.jpg) | The next step was Mail or a lesson. | Edit the postcard and choose a note or Mail. In Mail you decide where to insert it. |
| [A call starts](../evidence/a1-recording.jpg) | Setup pushed the writing area down. | At desktop widths the source picker sits beside the note. The microphone and computer have separate controls. Recording waits for a simulated write. |
| [A private thought](../evidence/a1-dictating.jpg) | The dictation example opened Mail. | Dictate at the note’s cursor. The meeting recorder drops the mic during the take. Mute your call separately. |
| [Review](../evidence/a1-review.jpg) | The reference to Sam’s promise was a hint. | Jump to his words from the saved recording, search result or recap. Prepare a reply without private notes. |
| [Return](../evidence/a1-home.jpg) | The same meeting could appear twice. | Upcoming calls and recent work have separate rows. A blank profile stays blank. |

## What to watch

The [valley](../art/README.md) stays still. The star tips toward the writing line on focus. A successful practice take stamps the postcard. In a call the active speaker moves, with names and words available in the still view. Reduced motion keeps these cues without the gesture. Switch appearance while writing to see [the same place after dark](../evidence/a1-dusk.jpg).

## What passed

- [Nine additional checks](field-notes.json) in four browser configurations. All 36 passed. These include a denied microphone, Escape, note recovery after a failed insertion and independent comparison panes.
- [Layout](layout.mjs) covered 18 stages at four sizes in Chromium and WebKit. All 144 layouts passed. [Log](field-log.txt)
- [Workday](workday.mjs) passed in both browsers from first launch through a second dictation, interrupted resume, saved transcript and unsent reply.
- Both browser engines opened the package with external requests blocked. The [offline check](offline.mjs) also loads both A1 editions at all 18 starting points.

The first pass exposed competing Resume and Compare links in a test, and a focus issue after mouse clicks in WebKit. Both were fixed. Tests use the Mac shortcut Command–Right Arrow to move to the end of a line.

These are interactive simulations with fictional content. No microphone, actual call, native permission, physical Fn key, local model or delivery service was exercised. Recording time runs in seconds. Transcript times refer to the longer sample call. The [first round](run-log.txt) and [audit of 1.3.8](../audit.html) are separate evidence.
