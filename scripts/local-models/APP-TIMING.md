# Timing full notes in the Mac app

Use a [development build](../../BUILD.md) with [native workers and verified packs](README.md) installed. Choose a transcription engine and a notes model. Keep the main webview visible with no other jobs running. Use the same 600-second recording, template and settings for paired runs. Record hardware, build, model choices, recording duration and pressure separately. The diagnostic stores none of those details.

1. For a cold trial, quit and reopen the app before recording or importing. For a warm trial, repeat on the same running app after a successful run. The labels describe the test protocol. They do not prove that a model remained resident or the OS file cache was cold.
2. In the main webview inspector, arm one run. Substitute `warm` for `cold` when applicable.

   ```js
   sessionStorage.setItem("silkscribe.meetingTiming.next", "cold");
   ```

3. For a meeting, open its editor during recording, then use **Stop and transcribe** in the main window. Keep that meeting open. The orb and **Stop and save audio** do not start a sample. For an import, submit one new audio file. During an armed trial only, SilkScribe opens that file and its notes automatically. File copying is included.
4. Read the last result from the same inspector. Substitute `import` for `stop` or `warm` for `cold` as appropriate.

   ```js
   JSON.parse(sessionStorage.getItem("silkscribe.meetingTiming.stop.cold"));
   ```

Only `outcome === "rendered"` counts as a success. `elapsed_ms` starts at the button handler and includes queueing, processing, the persisted document returning to React, and two animation frames with the complete notes panel mounted at the end. This measures a browser rendering opportunity. The physical display may refresh later. `saved_seen_ms` is the first observation of the complete saved revision in the editor, after native storage and IPC. It cannot isolate database write time. Use `elapsed_ms < 60000` for a successful subminute trial. Retain failures in the run count. Check accuracy separately.

## What counts as complete

The [timing guard](../../src/components/workspace/meetingTiming.ts) checks the current attempt, transcript revision and template. It excludes pending review passages, translation warnings, stage failures, partial notes, replacement candidates and missing requested speaker assignments. At least one generated point must cite the current transcript. All generated points need valid references. User-written points may be uncited. These checks measure structural completeness. Review accuracy separately with [the evaluation rubric](EVALUATION.md).

Run five cold and five warm trials for **each** entry point on an idle machine. Record each result before starting another with the same label. Include timeouts, incomplete results and failures. Compare medians for successful runs alongside completion counts. Finishing ten minutes of audio in under one minute exceeds 10× real time. A tenfold improvement over a prior build requires separate paired measurements on that build.

## Reset

A missing result means the trial is pending or did not run. Reloading the editor abandons the sample. Closing the webview clears its session. New runs clear the matching previous result. No content, paths, IDs or time of day are stored. To disarm and remove these diagnostic values only, run the following in the same webview.

```js
Object.keys(sessionStorage)
  .filter((key) => key.startsWith("silkscribe.meetingTiming."))
  .forEach((key) => sessionStorage.removeItem(key));
```
