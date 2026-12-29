import { renderToBuffer } from "@anaarsonist/ruido";
import { invoke } from "@tauri-apps/api/core";

// WebKit renders Ruido offline. Only the native mixer may play it, so a
// disconnected headset can never redirect meeting feedback to the speakers.
type Cue = "open" | "select";
const rendered = new Map<Cue, Promise<string>>();
let generation = 0;

async function render(cue: Cue): Promise<string> {
  const audio = await renderToBuffer(cue, { sampleRate: 24000 });
  const left = audio.getChannelData(0);
  const right = audio.getChannelData(1);
  const bytes = new Uint8Array(audio.length * 4);
  const view = new DataView(bytes.buffer);
  const sample = (x: number) =>
    Math.round(32767 * Math.min(1, Math.max(-1, x)));
  for (let i = 0; i < audio.length; i++) {
    view.setInt16(i * 4, sample(left[i]), true);
    view.setInt16(i * 4 + 2, sample(right[i]), true);
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

export function play(cue: Cue) {
  const ticket = ++generation;
  const buffer = rendered.get(cue) ?? render(cue);
  rendered.set(cue, buffer);
  void buffer
    .then((pcm) => {
      if (ticket === generation) return invoke("workspace_cue", { pcm });
    })
    .catch(() => {
      // Feedback is optional. Retry on the next gesture without a web fallback.
      rendered.delete(cue);
    });
}

export function stopAll() {
  generation++;
  void invoke("workspace_cue", { pcm: null }).catch(() => {});
}
