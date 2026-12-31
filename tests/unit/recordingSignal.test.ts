import { test, expect } from "bun:test";
import { recordingSignal } from "../../src/meeting-orb/recordingSignal";
import type { RecordingStatus } from "../../src/bindings";

const active: RecordingStatus = {
  document_id: "meeting-a",
  seconds: 154,
  paused: false,
  error: null,
  microphone_level: 0.92,
  system_level: 0.37,
  mic_gated: false,
};

test("mic gate excludes the microphone before combining source levels", () => {
  expect(recordingSignal({ ...active, mic_gated: true }, null, false)).toEqual({
    noMicSignal: false,
    state: "recording",
    microphone: 0,
    computer: 0.37,
    level: 0.37,
  });
  expect(
    recordingSignal(
      { ...active, mic_gated: true, system_level: 0 },
      null,
      false,
    ).level,
  ).toBe(0);
  expect(recordingSignal(active, null, false).level).toBe(0.92);
});

test("untrusted or absent input cannot synthesize speech", () => {
  for (const microphone_level of [NaN, Infinity, -1, 0]) {
    const signal = recordingSignal(
      { ...active, microphone_level, system_level: NaN },
      null,
      false,
    );
    expect(signal.level).toBe(0);
    expect(signal.state).toBe("recording");
  }
  expect(
    recordingSignal({ ...active, microphone_level: 1.2 }, null, false).level,
  ).toBe(1);
});

test("a stale read, missing document or pending operation never carries meter energy", () => {
  expect(recordingSignal(active, null, true)).toMatchObject({
    state: "idle",
    level: 0,
  });
  expect(
    recordingSignal({ ...active, document_id: null }, null, false),
  ).toMatchObject({ state: "idle", level: 0 });
  expect(
    recordingSignal({ ...active, paused: true }, null, false),
  ).toMatchObject({ state: "paused", microphone: 0, computer: 0 });
  for (const action of ["stop", "save", "pause", "resume"] as const) {
    expect(recordingSignal(active, action, false).level).toBe(0);
  }
  expect(recordingSignal(active, "save", true).state).toBe("saving");
  expect(
    recordingSignal({ ...active, error: "Recording paused" }, "stop", false),
  ).toMatchObject({ state: "error", level: 0 });
});

test("the orb waits for written audio and a mic-only session ignores computer peaks", () => {
  const starting = { ...active, waiting_for_audio: true };
  expect(recordingSignal(starting, null, false)).toMatchObject({
    state: "idle",
    level: 0,
  });
  expect(
    recordingSignal({ ...starting, paused: true }, null, false).state,
  ).toBe("paused");
  expect(
    recordingSignal(
      { ...active, microphone_level: 0, microphone_only: true },
      null,
      false,
    ),
  ).toEqual({
    noMicSignal: false,
    state: "recording",
    microphone: 0,
    computer: 0,
    level: 0,
  });
});

test("the no-signal warning respects pause, dictation and stale status", () => {
  const silent = { ...active, mic_silent: true, microphone_level: 0 };
  expect(recordingSignal(silent, null, false).noMicSignal).toBe(true);
  expect(
    recordingSignal({ ...silent, paused: true }, null, false).noMicSignal,
  ).toBe(false);
  expect(
    recordingSignal({ ...silent, mic_gated: true }, null, false).noMicSignal,
  ).toBe(false);
  expect(recordingSignal(silent, null, true).noMicSignal).toBe(false);
  expect(recordingSignal(silent, "stop", false).noMicSignal).toBe(false);
});
