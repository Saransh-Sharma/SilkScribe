/**
 * Summarise dictation latency from SilkScribe's log files.
 *
 * V2 records stage durations for all attempts. Earlier records were cumulative
 * and only covered successful dispatch. Keep the two groups distinct. Actual
 * text and insertion correctness must be verified in a controlled editor.
 *
 * Usage: bun scripts/dictation-latency.ts [log files or folders...] [--json]
 * Default: the app's log folder (~/Library/Logs/com.silkscribe.app on macOS).
 */
import fs from "fs";
import os from "os";
import path from "path";

const STAGES = [
  "stop_ms",
  "asr_ms",
  "text_ms",
  "paste_ms",
  "total_ms",
] as const;
type Stage = (typeof STAGES)[number];

interface Sample {
  outcome?: string;
  durations?: Record<string, number>;
  engine: string;
  /** Live text was on ("on"/"off"); older logs have no field ("off"). */
  partials: string;
  cleanup: string;
  audio_ms: number;
  values: Record<Stage, number>;
}

function defaultLogDirs(): string[] {
  const home = os.homedir();
  switch (process.platform) {
    case "darwin":
      return [path.join(home, "Library", "Logs", "com.silkscribe.app")];
    case "win32":
      return [
        path.join(
          process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local"),
          "com.silkscribe.app",
          "logs",
        ),
      ];
    default:
      return [
        path.join(
          process.env.XDG_DATA_HOME ?? path.join(home, ".local", "share"),
          "com.silkscribe.app",
          "logs",
        ),
      ];
  }
}

function logFiles(inputs: string[]): string[] {
  return inputs.flatMap((input) => {
    if (!fs.existsSync(input)) return [];
    if (fs.statSync(input).isDirectory()) {
      return fs
        .readdirSync(input)
        .filter((name) => name.endsWith(".log"))
        .map((name) => path.join(input, name));
    }
    return [input];
  });
}

export function parseLine(line: string): Sample | null {
  if (!line.includes("dictation_timing")) return null;
  const fields = new Map<string, string>();
  for (const match of line.matchAll(/(\w+)=(\S+)/g)) {
    fields.set(match[1], match[2]);
  }
  const values = {} as Record<Stage, number>;
  for (const stage of STAGES) {
    const value = Number(fields.get(stage));
    if (!Number.isFinite(value)) return null;
    values[stage] = value;
  }
  return {
    engine: fields.get("engine") ?? "unknown",
    partials: fields.get("partials") ?? "off",
    cleanup: fields.get("cleanup") ?? "unknown",
    audio_ms: Number(fields.get("audio_ms") ?? NaN),
    ...(fields.has("outcome")
      ? {
          outcome: fields.get("outcome"),
          durations: Object.fromEntries(
            [
              "queue_ms",
              "start_ms",
              "retained_ms",
              "padding_ms",
              "recovered_ms",
            ].flatMap((name) => {
              const n = Number(fields.get(name));
              return Number.isFinite(n) ? [[name, n]] : [];
            }),
          ),
        }
      : {}),
    values,
  };
}

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[index];
}

export function summarise(samples: Sample[]) {
  const byEngine = new Map<string, Sample[]>();
  for (const sample of samples) {
    const key = `${sample.engine} (cleanup: ${sample.cleanup}, partials: ${sample.partials}, ${sample.outcome ? "durations" : "legacy milestones"})`;
    const group = byEngine.get(key) ?? [];
    group.push(sample);
    byEngine.set(key, group);
  }
  return [...byEngine.entries()].map(([group, items]) => {
    const outcomes: Record<string, number> = {};
    const dispatched = items.filter((s) => {
      const outcome = s.outcome ?? "legacy";
      outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
      return !s.outcome || s.outcome === "dispatched";
    });
    const keys = new Set<string>([
      ...STAGES,
      ...dispatched.flatMap((s) => Object.keys(s.durations ?? {})),
    ]);
    return {
      group,
      count: items.length,
      outcomes,
      dispatched: dispatched.length,
      dispatchedUnderSecond: dispatched.filter((s) => s.values.total_ms < 1000)
        .length,
      stages: Object.fromEntries(
        [...keys].map((stage) => {
          const sorted = dispatched
            .map((s) => s.values[stage as Stage] ?? s.durations?.[stage])
            .filter(
              (n): n is number => typeof n === "number" && Number.isFinite(n),
            )
            .sort((a, b) => a - b);
          return [
            stage,
            { p50: percentile(sorted, 50), p95: percentile(sorted, 95) },
          ];
        }),
      ),
    };
  });
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const inputs = args.filter((arg) => !arg.startsWith("--"));
  const files = logFiles(inputs.length ? inputs : defaultLogDirs());
  const samples = files.flatMap((file) =>
    fs
      .readFileSync(file, "utf8")
      .split("\n")
      .map(parseLine)
      .filter((sample): sample is Sample => sample !== null),
  );

  if (samples.length === 0) {
    console.error(
      `No dictation_timing lines found in ${files.length ? files.join(", ") : "the default log folder"}.`,
    );
    process.exit(1);
  }

  const summary = summarise(samples);
  if (json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    for (const {
      group,
      count,
      stages,
      outcomes,
      dispatched,
      dispatchedUnderSecond,
    } of summary) {
      console.log(`\n${group} — ${count} dictation${count === 1 ? "" : "s"}`);
      console.log(
        `  Outcomes ${JSON.stringify(outcomes)}. Dispatched under 1s ${dispatchedUnderSecond}/${count}.`,
      );
      if (!dispatched) continue;
      console.log("  dispatch timings (ms)              p50     p95");
      for (const [stage, { p50, p95 }] of Object.entries(stages)) {
        console.log(
          `  ${stage.padEnd(33)}${String(p50).padStart(6)}  ${String(p95).padStart(6)}`,
        );
      }
    }
  }
}
