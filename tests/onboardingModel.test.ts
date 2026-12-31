import { describe, expect, test } from "bun:test";
import type { ModelInfo } from "../src/bindings";
import { selectOnboardingModel } from "../src/lib/utils/onboardingModel";

const createModel = (
  id: string,
  options: Partial<ModelInfo> = {},
): ModelInfo => ({
  id,
  name: id,
  description: `${id} description`,
  filename: `${id}.bin`,
  url: null,
  size_mb: 100,
  is_downloaded: false,
  is_downloading: false,
  partial_size: 0,
  is_directory: false,
  engine_type: "Whisper",
  accuracy_score: 0.5,
  speed_score: 0.5,
  supports_translation: false,
  supports_language_selection: false,
  is_recommended: false,
  supported_languages: [],
  is_custom: false,
  ...options,
});

describe("selectOnboardingModel", () => {
  const mac = { osType: "macos", arch: "arm64" } as const;
  const small = createModel("small", {
    supported_languages: ["hi", "en"],
    supports_translation: true,
  });
  const parakeet = createModel("parakeet-tdt-0.6b-v3", {
    engine_type: "Parakeet",
    supported_languages: ["en", "fr"],
    is_downloaded: true,
  });

  test("preserves a manual selection including a model awaiting repair", () => {
    for (const selected of [parakeet, small]) {
      expect(
        selectOnboardingModel([small, parakeet], selected.id, "hi-IN", mac),
      ).toBe(selected);
    }
  });

  test("chooses a bilingual English-output recommendation for Hindi and auto", () => {
    const candidates = [
      parakeet,
      small,
      {
        ...small,
        id: "turbo",
        supports_translation: false,
        is_downloaded: true,
      },
    ];
    expect(selectOnboardingModel(candidates, "", "hi-IN", mac)).toBe(small);
    expect(
      selectOnboardingModel(candidates, "", "en-US", {
        ...mac,
        inputLanguage: "auto",
      }),
    ).toBe(small);
    expect(selectOnboardingModel([parakeet], "", "hi-IN", mac)).toBeNull();
  });

  test("ranks compatible local options before downloads regardless of catalog order", () => {
    const medium = { ...small, id: "medium", is_downloaded: true };
    const large = { ...medium, id: "large" };
    const models = [large, parakeet, medium, small];
    for (const order of [models, [...models].reverse()]) {
      expect(selectOnboardingModel(order, "", "hi-IN", mac)).toBe(medium);
    }
    expect(
      selectOnboardingModel(models, "", "hi-IN", {
        ...mac,
        inputLanguage: "en",
      }),
    ).toBe(parakeet);
  });

  test("honors native memory limits without bypassing them with a smaller ID", () => {
    const context = { ...mac, inputLanguage: "auto", memoryScreened: true };
    const compact = { ...small, is_downloaded: true };
    const medium = { ...compact, id: "medium", is_recommended: true };
    expect(selectOnboardingModel([compact, medium], "", "en-US", context)).toBe(
      medium,
    );
    expect(selectOnboardingModel([compact], "", "en-US", context)).toBeNull();
    expect(selectOnboardingModel([compact], "small", "en-US", context)).toBe(
      compact,
    );
  });

  test("preserves existing English behavior on non-macOS", () => {
    const small = createModel("small", {
      supported_languages: ["en"],
    });
    const parakeetV2 = createModel("parakeet-tdt-0.6b-v2", {
      engine_type: "Parakeet",
      supported_languages: ["en"],
    });
    const parakeetV3 = createModel("parakeet-tdt-0.6b-v3", {
      engine_type: "Parakeet",
      supported_languages: ["en", "fr"],
    });

    const model = selectOnboardingModel(
      [small, parakeetV2, parakeetV3],
      "",
      "en-US",
      { osType: "windows" },
    );

    expect(model?.id).toBe("parakeet-tdt-0.6b-v2");
  });

  test("preserves existing locale-specific behavior on non-macOS", () => {
    const small = createModel("small", {
      supported_languages: ["zh", "en"],
    });
    const senseVoice = createModel("sense-voice-int8", {
      engine_type: "SenseVoice",
      supported_languages: ["zh", "yue", "ja", "ko"],
    });
    const parakeetV3 = createModel("parakeet-tdt-0.6b-v3", {
      engine_type: "Parakeet",
      supported_languages: ["en", "fr"],
    });

    const model = selectOnboardingModel(
      [small, senseVoice, parakeetV3],
      "",
      "ja-JP",
      { osType: "linux" },
    );

    expect(model?.id).toBe("sense-voice-int8");
  });
});
