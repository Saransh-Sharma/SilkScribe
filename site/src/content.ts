const github = "https://github.com/Saransh-Sharma/SilkScribe";
const store = import.meta.env.VITE_SITE_APP_STORE_URL?.trim();
// Pin downloads to the verified public release, even during a source preview.
export const macVersion = "1.5.10";
// Decimal MB. Leave this unset until the staged DMG matches the public asset.
export const installerBytes: number | null = 32_094_239;
export const links = {
  github,
  issues: github + "/issues",
  releaseNotes: `${github}/releases/tag/v${macVersion}`,
  installer: `${github}/releases/download/v${macVersion}/SilkScribe_${macVersion}_aarch64.dmg`,
  guide: github + "/blob/main/docs/product/local-testing.md",
  models: github + "/blob/main/docs/product/model-guide.md",
  email: "mailto:contact@silkscribe.app",
  store: store && /^https:\/\/apps\.apple\.com\//.test(store) ? store : null,
};

// Fictional, fixed examples. The preview never requests a mic or an account.
export const passages = [
  {
    who: "Mira",
    time: "04:18",
    text: "Let’s move the launch from Friday to Monday. That gives us the weekend to finish testing.",
    note: "Move the launch to Monday to allow more time for testing.",
  },
  {
    who: "Dev",
    time: "06:42",
    text: "The budget hasn’t been approved yet. We’re waiting for the final estimate.",
    note: "Budget approval is still pending.",
  },
  {
    who: "Sam",
    time: "09:05",
    text: "I’ll send the revised plan to everyone by Thursday.",
    note: "Sam will send the updated plan by Thursday.",
  },
];

export const recipes = [
  {
    title: "Draft a follow-up email",
    scope: "Launch review",
    result:
      "Thanks for today’s conversation. We’ll launch on Monday to allow more time for testing. Sam will share the revised plan by Thursday. Budget approval is still pending.",
    source: "04:18 · 06:42 · 09:05",
  },
  {
    title: "List outstanding items",
    scope: "Launch review",
    result:
      "Sam will send the revised plan by Thursday. The final estimate is still open, and the meeting didn’t establish who will provide it.",
    source: "06:42 · 09:05",
  },
  {
    title: "Prep next meeting",
    scope: "Launch review",
    result:
      "Has everyone received Sam’s revised plan? Who can get the final estimate, and when can we expect a budget decision?",
    source: "06:42 · 09:05",
  },
  {
    title: "Trace decision history",
    scope: "Launch review",
    result:
      "The original target was Friday. Mira moved the launch to Monday to give the team the weekend to finish testing.",
    source: "04:18",
  },
];

export const conversations = [
  {
    label: "English + Spanish",
    lines: [
      { name: "Mira", lang: "en", text: "Are we still launching Friday?" },
      {
        name: "Dev",
        lang: "es",
        text: "No, lo pasamos al lunes.",
        english: "We need the weekend for testing.",
      },
    ],
    note: "Launch moved to Monday to allow weekend testing.",
  },
  {
    label: "English + French",
    lines: [
      { name: "Sam", lang: "en", text: "Can I tell the team it’s approved?" },
      {
        name: "Dev",
        lang: "fr",
        text: "Pas encore.",
        english: "We’re waiting for the final estimate.",
      },
    ],
    note: "Budget approval is pending. The team is waiting for the final estimate.",
  },
  {
    label: "Hindi + English",
    lines: [
      { name: "Mira", lang: "hi-Latn", text: "Budget approve ho gaya?" },
      {
        name: "Dev",
        lang: "hi-Latn",
        text: "Abhi nahi.",
        english: "We’re still waiting for the estimate.",
      },
    ],
    note: "Budget approval is pending. The estimate hasn’t arrived yet.",
  },
  {
    label: "Spanish + Portuguese",
    lines: [
      {
        name: "Mira",
        lang: "es",
        text: "¿Quién va a enviar el plan actualizado?",
      },
      { name: "Sam", lang: "pt", text: "Eu envio até quinta-feira." },
    ],
    note: "Sam will send the revised plan by Thursday.",
  },
];
export const prompts = [
  {
    question: "When are we launching?",
    answer: "Monday. The team needs the weekend to finish testing.",
    source: 0,
  },
  {
    question: "Is the budget approved?",
    answer: "Not yet. The team is still waiting for the final estimate.",
    source: 1,
  },
  {
    question: "Who’s sending the plan?",
    answer: "Sam will send the revised plan by Thursday.",
    source: 2,
  },
];
