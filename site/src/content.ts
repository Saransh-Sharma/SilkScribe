const github = "https://github.com/Saransh-Sharma/SilkScribe";
const store = import.meta.env.VITE_SITE_APP_STORE_URL?.trim();
// Pin downloads to the verified public release, even during a source preview.
export const macVersion = "1.1.1";
export const links = {
  github,
  issues: github + "/issues",
  releaseNotes: `${github}/releases/tag/v${macVersion}`,
  installer: `${github}/releases/download/v${macVersion}/SilkScribe_${macVersion}_aarch64.dmg`,
  guide: github + "/blob/main/docs/product/local-testing.md",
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
