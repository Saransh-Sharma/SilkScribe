---
version: "alpha"
name: "SilkScribe Product Design"
description: "A personal meeting notebook for Mac. Warm paper, serif meeting titles, compact controls and a clear path from each decision to its source."
sources:
  theme: "src/theme.css"
  meetingLayout: "src/components/workspace/workspace.css"
  personalLayout: "src/components/workspace/personal.css"
  indicator: "src/overlay/RecordingOverlay.css"
colors:
  primitive-green: "#2d705d"
  primitive-pink: "#a51f48"
  primitive-gold: "#d2a343"
  primitive-red: "#b52a36"
  primitive-sand: "#9a7132"
  neutral-ivory: "#f7f5f1"
  neutral-cream: "#f0ede7"
  neutral-mist: "rgba(70, 48, 41, 0.075)"
  neutral-stone: "rgba(70, 48, 41, 0.12)"
  neutral-sand-gray: "rgba(70, 48, 41, 0.22)"
  neutral-umber: "#534a46"
  neutral-ink: "#211b19"
  dark-ink-0: "#121010"
  dark-ink-1: "rgba(30, 26, 25, 0.84)"
  dark-ink-2: "rgba(43, 37, 35, 0.76)"
  dark-ink-3: "rgba(55, 47, 44, 0.92)"
  dark-border-1: "rgba(255, 242, 234, 0.1)"
  dark-border-2: "rgba(255, 242, 234, 0.18)"
  dark-text-1: "#f7f1ed"
  dark-text-2: "#d8ceca"
  dark-text-3: "#9d918c"
  dark-disabled: "#706661"
  canvas: "#f7f5f1"
  surface: "rgba(255, 255, 255, 0.72)"
  surface-alt: "rgba(240, 237, 231, 0.7)"
  elevated: "rgba(255, 255, 255, 0.9)"
  text-primary: "#211b19"
  text-secondary: "#534a46"
  text-tertiary: "#6f6561"
  text-inverse: "#fffaf5"
  text-disabled: "#aba19c"
  border-subtle: "rgba(70, 48, 41, 0.075)"
  border-default: "rgba(70, 48, 41, 0.12)"
  border-strong: "rgba(70, 48, 41, 0.22)"
  brand-primary: "#a51f48"
  on-primary: "#fffaf5"
  brand-secondary: "#a51f48"
  on-secondary: "#fffaf5"
  brand-highlight: "#d2a343"
  on-highlight: "#211b19"
  success: "#2d705d"
  warning: "#d2a343"
  danger: "#b52a36"
  info: "#9a7132"
  action-primary: "#a51f48"
  action-primary-hover: "#90193d"
  action-primary-pressed: "#771333"
  action-disabled: "rgba(70, 48, 41, 0.22)"
  action-danger: "#b52a36"
  action-danger-hover: "#a80f12"
  action-focus: "#a51f48"
  accent-selection: "#a51f48"
  accent-glow: "#d2a343"
  dark-brand-primary: "#d94d75"
  dark-action-primary: "#c83b66"
  dark-action-primary-hover: "#da4c76"
  dark-action-primary-pressed: "#ad2c54"
typography:
  agenda-title:
    fontFamily: "ui-serif, Georgia, serif"
    fontSize: "26px"
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: "-0.72px"
  meeting-title:
    fontFamily: "ui-serif, Georgia, serif"
    fontSize: "31px"
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: "-0.65px"
  display-lg:
    fontFamily: "Manrope, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', sans-serif"
    fontSize: "36px"
    fontWeight: 600
    lineHeight: 0.94
    letterSpacing: "-0.03em"
  display-md:
    fontFamily: "Manrope, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', sans-serif"
    fontSize: "32px"
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: "-0.03em"
  title-lg:
    fontFamily: "Manrope, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "0"
  title-md:
    fontFamily: "Manrope, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "0.01em"
  body-md:
    fontFamily: "Manrope, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', sans-serif"
    fontSize: "15px"
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: "0"
  body-sm:
    fontFamily: "Manrope, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: "0"
  label-sm:
    fontFamily: "Manrope, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', sans-serif"
    fontSize: "11px"
    fontWeight: 700
    lineHeight: 1.4
    letterSpacing: "0.22em"
    textTransform: "uppercase"
  caption:
    fontFamily: "Manrope, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.45
    letterSpacing: "0"
  button:
    fontFamily: "Manrope, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.01em"
  mono:
    fontFamily: "'SF Mono', 'JetBrains Mono', ui-monospace, 'SFMono-Regular', monospace"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.45
    letterSpacing: "0"
rounded:
  sm: "13px"
  md: "16px"
  lg: "22px"
  xl: "28px"
  window: "32px"
  onboarding-card: "36px"
  pill: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "8": "32px"
  "10": "40px"
shadows:
  card: "var(--ss-shadow-card)"
  lift: "var(--ss-shadow-lift)"
  overlay-lift: "var(--ov-shadow)"
motion:
  press: "90ms"
  hover: "140ms"
  state: "240ms"
  panel: "340ms"
  overlay-in: "360ms"
  overlay-out: "240ms"
  ease-out-quart: "cubic-bezier(0.25, 1, 0.5, 1)"
  ease-out-quint: "cubic-bezier(0.22, 1, 0.36, 1)"
  ease-out-expo: "cubic-bezier(0.16, 1, 0.3, 1)"
components:
  button-primary:
    backgroundColor: "{colors.action-primary}"
    textColor: "{colors.on-primary}"
    borderColor: "{colors.action-primary}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    minHeight: "40px"
    padding: "0 16px"
    shadow: "{shadows.card}"
  button-secondary:
    backgroundColor: "{colors.surface-alt}"
    textColor: "{colors.text-primary}"
    borderColor: "{colors.border-default}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    minHeight: "40px"
    padding: "0 16px"
  settings-group:
    backgroundColor: "{colors.surface}"
    borderColor: "{colors.border-subtle}"
    rounded: "{rounded.lg}"
    shadow: "{shadows.card}"
  setting-row:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-primary}"
    borderColor: "{colors.border-subtle}"
    rounded: "{rounded.lg}"
    minHeight: "48px"
    padding: "12px 14px"
  input:
    backgroundColor: "{colors.elevated}"
    textColor: "{colors.text-primary}"
    borderColor: "{colors.border-default}"
    rounded: "{rounded.md}"
    minHeight: "44px"
    padding: "10px 14px"
  toggle:
    backgroundColor: "{colors.elevated}"
    activeBackgroundColor: "{colors.action-primary}"
    borderColor: "{colors.border-default}"
    rounded: "{rounded.pill}"
    width: "52px"
    height: "28px"
  sidebar:
    backgroundColor: "color-mix(in srgb, var(--paper), #bda680 7%)"
    borderColor: "{colors.border-subtle}"
    width: "192px"
  agenda:
    backgroundColor: "{colors.surface}"
    borderColor: "{colors.border-subtle}"
    rounded: "15px"
    padding: "12px 16px"
  home:
    maxWidth: "700px"
    padding: "20px 44px 0"
  reading:
    maxWidth: "800px"
  onboarding-shell:
    backgroundColor: "rgba(255, 255, 255, 0.9)"
    borderColor: "{colors.border-default}"
    rounded: "{rounded.onboarding-card}"
    shadow: "{shadows.lift}"
  recording-overlay:
    textColor: "var(--ov-ink)"
    borderColor: "var(--ov-rim)"
    rounded: "{rounded.pill}"
    width: "220px"
    height: "62px"
    shadow: "{shadows.overlay-lift}"
---

# SilkScribe design system

A person opens SilkScribe to prepare for a conversation, remember a decision or work out what to do next. Give the words room. Keep the tools that record, explain and share them close at hand.

A good test of a design is whether someone can find “the launch moved to Monday”, check who said it and draft a reply while keeping their own doubts private.

## Start with the meeting

Home puts the upcoming agenda and recent meetings in a single reading column. A separate action opens each meeting note so a person can prepare before joining. A question box at the bottom connects the current agenda to earlier conversations.

| Surface      | First thing to find                   | Keep nearby                                                               |
| ------------ | ------------------------------------- | ------------------------------------------------------------------------- |
| Home         | The next event or a recent note       | Record meeting, Import audio, Paste transcript, New note, Search meetings |
| Editor       | The title and the person’s writing    | Saved state, transcript, notes, filing, evidence and playback             |
| Transcript   | Speaker, timestamp and exact words    | Review, edit, compare and source controls                                 |
| Notes        | The decision and any commitments      | Supporting passages and section review                                    |
| Chat         | The question and selected sources     | Citations, scope and privacy choice                                       |
| Recipes      | The draft someone wants to produce    | Example, required inputs, scope, review and copy                          |
| Library      | A meeting title, date or search match | Folders, People, Companies, Trash and recovery                            |
| Voice typing | Shortcut, engine and readiness        | Microphone, dictionary, cleanup and recent dictations                     |

Keep visible text and underlying scope in sync. A recipe about this week must signal when the week is empty. A draft that uses private notes needs a different sharing decision from a transcript-only answer.

## Layout and rhythm

[Workspace CSS](src/components/workspace/workspace.css) sets the base. [Personal layout](src/components/workspace/personal.css) applies the meeting-specific overrides. Use those files and the [theme](src/theme.css) as the implementation reference.

- **Navigation.** A warm tinted rail holds the wordmark, Record meeting, Import audio, navigation and settings. Its desktop width is 192 px. The personal layout reduces it to 165 px at 820 px and 132 px at 610 px. Let labels wrap and keep keyboard names meaningful when a control becomes compact.
- **Home.** The centered column has a 700 px maximum width and 44 px side padding on a wide window. Group events by local day. Give the title the flexible track and let time wrap before dropping an action.
- **Reading.** Use an 800 px maximum width. Keep the title prominent and filing controls compact. Allow folder names and toolbar controls to wrap. Preserve the cursor and scroll position through saves, evidence review and background processing.
- **Density.** Use the shared spacing steps of 4, 8, 12, 16, 20, 24, 32 and 40 px. A thin divider separates adjacent rows. Reserve a filled panel for items that share a purpose, such as an agenda or a group of preferences.
- **Depth.** Keep permanent content flat. Reserve stronger shadows for menus, tooltips and dialogs that sit above the current task.

## Type and color

Serif headings make a meeting read like a document. Use the system serif stack with Georgia as fallback for the agenda and reading title. The rest of the interface uses bundled Manrope and platform fallbacks. Use monospace for paths, shortcuts and diagnostics.

| Role                      | Reference                               | Reason                                              |
| ------------------------- | --------------------------------------- | --------------------------------------------------- |
| Meeting title             | 31 px, 500, 1.2 line height             | Keeps the document recognizable during edits        |
| Agenda heading            | 26 px, 500, 1.25 line height            | Sets the day’s reading rhythm                       |
| Workspace body            | 13 px, 1.55 line height at the shell    | Fits a full conversation without crowding labels    |
| General interface         | 15 px, 500, 1.5 line height at the root | Gives settings and onboarding room for explanations |
| Secondary time and status | 12 px where the layout calls for it     | Helps a reader scan dates, progress and provenance  |

Use semantic tokens in components. The front matter records the visual vocabulary. CSS resolves appearance, translucency and interaction states.

| Token                  | Light     | Dark      | Use                              |
| ---------------------- | --------- | --------- | -------------------------------- |
| `--ss-bg-canvas`       | `#f7f5f1` | `#121010` | Page                             |
| `--ss-text-primary`    | `#211b19` | `#f7f1ed` | Text and titles                  |
| `--ss-text-secondary`  | `#534a46` | `#d8ceca` | Explanations                     |
| `--ss-text-tertiary`   | `#6f6561` | `#9d918c` | Timestamps and quiet labels      |
| `--ss-brand-primary`   | `#a51f48` | `#d94d75` | Meeting actions, links and focus |
| `--ss-action-primary`  | `#a51f48` | `#c83b66` | Shared primary controls          |
| `--ss-state-success`   | `#2d705d` | `#62a68d` | Ready and complete               |
| `--ss-brand-highlight` | `#d2a343` | `#d2a343` | Small highlights and progress    |

The active navigation row uses a quiet tinted background and stronger type. Pair error and review colors with plain text or a named icon. Check contrast on the composited background, including a dark window over a light desktop.

## Controls and states

**Capture.** Give recording, paused and stopped states distinct labels. A permission prompt should say which input it enables. Name the selected screen target and allow the person to change or stop analysis. Never put captured participant images into the speaker list.

**People.** Use the [Botijo avatar component](src/components/workspace/Personal.tsx) alongside an editable speaker label. A 30 px avatar gives a turn a visual anchor. Its identity should survive a rename. Keep the name readable without animation and show only supported speaker cues.

**Review.** Keep original text, personal writing and generated claims visually distinct. A citation opens the matching passage with enough context to judge it. Restore focus on close. In **Needs review**, a choice for one passage must leave unrelated items intact. Offer a timestamp jump only when source audio is available.

**Engine setup.** Show the engine name, current stage and one useful next step. Show measured download bytes, elapsed loading time, duration for speaker separation or completed turns for recognition and translation. A first load has no reliable completion estimate. Keep typing available while work proceeds.

**Inputs and actions.** Shared [buttons](src/components/ui/Button.tsx) use 36, 40 and 44 px minimum heights by size. The sidebar uses compact 34 px create actions. Use the shared focus treatment and a specific accessible name for each icon. Keep a visible label near selectors for input device, engine, template and export format.

**Settings.** Group related preferences in rows. A setting’s label names the behavior and its explanation describes the consequence. Keep a clear path back to an unfinished meeting setup after installing a missing engine.

## Sound and motion

Use short feedback for a completed gesture. [Meeting cues](src/components/workspace/meetingCues.ts) render Ruido audio locally and delegate playback to the native mixer. Respect the configured output, cancellation and recording state. Keep all important outcomes visible when audio is muted.

The [voice typing indicator](src/overlay/RecordingOverlay.css) starts with a 220 × 62 px pill inside a [400 × 116 native window](src-tauri/src/overlay.rs). Its painted light and dark surfaces remain visible over a changing desktop. Its size varies with the message. The [meeting orb](src/meeting-orb/MeetingOrb.tsx) is a separate window for a running call and its controls.

Use the theme’s 90 ms press and 140 ms hover timings for shared controls. Transitions that communicate a change of state may use 240 ms. Under reduced motion, disable nonessential animation, keep speaker states legible and make navigation immediate.

## Check a change

Read the [meeting walkthrough](docs/presentation-overhaul.md), [copy guide](docs/copy-style-guide.md) and [UX acceptance checklist](docs/ui-ux-overhaul-execution-plan.md). Test with long names, a missing engine, a silent microphone, a disconnected calendar, an unconfirmed speaker and a private note. Verify the experience with a keyboard, a screen reader and reduced motion. Use fictional content for design captures.
