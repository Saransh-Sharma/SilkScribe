---
version: "1.3.5"
name: "SilkScribe Product Design"
description: "A personal meeting notebook for Mac. Warm paper, serif meeting titles, compact controls and a clear path from each decision to its source."
sources:
  theme: "src/theme.css"
  field: "src/components/field/paper.css"
  scenery: "src/components/field/scenery.css"
  avatar: "src/components/field/Portrait.tsx"
  practice: "src/components/workspace/morningLight.css"
  lessons: "src/components/workspace/illustrations.css"
  site: "site/src/site.css"
  notebook: "src/components/workspace/desktop.css"
  meetingLayout: "src/components/workspace/workspace.css"
  personalLayout: "src/components/workspace/personal.css"
  indicator: "src/overlay/RecordingOverlay.css"
colors:
  primitive-green: "#2d705d"
  primitive-copper: "#904520"
  primitive-gold: "#d2a343"
  primitive-red: "#b52a36"
  primitive-sand: "#9a7132"
  neutral-ivory: "#faf9f7"
  neutral-cream: "#f1efeb"
  neutral-mist: "rgba(70, 48, 41, 0.075)"
  neutral-stone: "rgba(70, 48, 41, 0.12)"
  neutral-sand-gray: "rgba(70, 48, 41, 0.22)"
  neutral-umber: "#534a46"
  neutral-ink: "#211b19"
  dark-ink-0: "#262625"
  dark-ink-1: "#323231"
  dark-ink-2: "#313130"
  dark-ink-3: "#3c3b39"
  dark-border-1: "rgba(255, 242, 234, 0.1)"
  dark-border-2: "rgba(255, 242, 234, 0.18)"
  dark-text-1: "#f6f4ef"
  dark-text-2: "#c1bfb9"
  dark-text-3: "#aaa9a3"
  dark-disabled: "#706661"
  canvas: "#faf9f7"
  surface: "#ffffff"
  surface-alt: "rgba(240, 237, 231, 0.7)"
  elevated: "#ffffff"
  text-primary: "#211b19"
  text-secondary: "#534a46"
  text-tertiary: "#6f6561"
  text-inverse: "#fffaf5"
  text-disabled: "#aba19c"
  border-subtle: "rgba(70, 48, 41, 0.075)"
  border-default: "rgba(70, 48, 41, 0.12)"
  border-strong: "rgba(70, 48, 41, 0.22)"
  brand-primary: "#904520"
  on-primary: "#fffaf5"
  brand-secondary: "#904520"
  on-secondary: "#fffaf5"
  brand-highlight: "#d2a343"
  on-highlight: "#211b19"
  success: "#2d705d"
  warning: "#d2a343"
  danger: "#b52a36"
  info: "#9a7132"
  action-primary: "#904520"
  action-primary-hover: "#7a3818"
  action-primary-pressed: "#632d16"
  action-disabled: "rgba(70, 48, 41, 0.22)"
  action-danger: "#b52a36"
  action-danger-hover: "#a80f12"
  action-focus: "#904520"
  accent-selection: "#904520"
  accent-glow: "#d2a343"
  dark-brand-primary: "#ffc396"
  dark-action-primary: "#ffc396"
  dark-action-primary-hover: "#ffd4af"
  dark-action-primary-pressed: "#efad7b"
fieldNotes:
  light:
    canvas: "#faf8f1"
    sidebar: "#f0ecdf"
    surface: "#fffdf8"
    ink: "#302a23"
    secondary: "#625c52"
    accent: "#ad4328"
    rule: "#dfd9cb"
  dark:
    canvas: "#22221f"
    sidebar: "#2b2924"
    surface: "#2d2b27"
    ink: "#faf3df"
    secondary: "#d9cfbe"
    accent: "#ffac86"
    rule: "#514a40"
  firstLight:
    paper: "#fff6e5"
    darkPaper: "#272b2c"
  lesson:
    paper: "#fff7e6"
    ink: "#32271a"
typography:
  agenda-title:
    fontFamily: "'Instrument Serif', Georgia, serif"
    fontSize: "clamp(32px, 3.8vw, 43px)"
    fontWeight: 400
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  meeting-title:
    fontFamily: "'Instrument Serif', Georgia, serif"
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
  overlay-in: "180ms"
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
    backgroundColor: "var(--ss-sidebar)"
    borderColor: "{colors.border-subtle}"
    width: "212px"
  agenda:
    backgroundColor: "{colors.surface}"
    borderColor: "{colors.border-subtle}"
    rounded: "19px"
    padding: "18px 25px"
  home:
    maxWidth: "914px"
    padding: "4px clamp(22px, 4vw, 52px) 0"
  reading:
    maxWidth: "800px"
  onboarding-shell:
    backgroundColor: "{fieldNotes.lesson.paper}"
    borderColor: "transparent"
    rounded: "0"
    shadow: "none"
  recording-overlay:
    textColor: "var(--ov-ink)"
    borderColor: "var(--ov-rim)"
    rounded: "{rounded.pill}"
    width: "191px"
    height: "44px"
    shadow: "{shadows.overlay-lift}"
---

# SilkScribe design system

**Field Notes** · [Illustrated screen guide](docs/product/field-notes.md) · [Motion, avatar states and review](docs/product/motion-and-avatars.md) · [Agent instructions](AGENTS.md#field-notes-design-contract)

Use the `fieldNotes` palette above for the workspace. The general `colors` section describes the underlying theme. Resolve styles in the actual component and appearance before changing a shared token. The website has a separate stylesheet and build.

## First run and everyday use

A new installation opens an illustrated Welcome. Voice typing leads to the missing checks, then straight to a writing line. On the first successful insertion, the saved portrait celebrates once and introduces Mira and Devin. Their meeting, cited answers and the remaining lessons are optional. Finish restores Home without creating a note.

![First light with the microphone step and the alternative sample route](site/public/setup-light.png)

First light and Morning light fill the pane beside the sidebar. Constrain the toolbar and text inside the art. Preserve the full landscape through loading, permission repair, listening, insertion, retry and success. The thin, contained panorama belongs on Home. Keep an agenda row, its guests and its time readable while the background changes.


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

- **Navigation.** The [signature mark](src/assets/silkscribe.svg) sits beside an italic serif wordmark. Keep Record and Import audio together. Show up to three saved meetings and four folder shortcuts. The section headings open the full collections. The [desktop layout](src/components/workspace/desktop.css) uses 190–212 px on wide screens, 168 px at 980 px and 140 px at 680 px. Let labels wrap and keep keyboard names meaningful when a control becomes compact.
- **Home.** The centered column has a 914 px maximum width and up to 52 px side padding on a wide window. Group events by local day. Give the title the flexible track and let time wrap before dropping an action.
- **Reading.** Use an 800 px maximum width. Keep the title prominent and filing controls compact. Allow folder names and toolbar controls to wrap. Preserve the cursor and scroll position through saves, evidence review and background processing.
- **Density.** Use the shared spacing steps of 4, 8, 12, 16, 20, 24, 32 and 40 px. A thin divider separates adjacent rows. Reserve a filled panel for items that share a purpose, such as an agenda or a group of preferences.
- **Depth.** Keep permanent content flat. Reserve stronger shadows for menus, tooltips and dialogs that sit above the current task.

## Type and color

Serif headings make a meeting read like a document. Use Instrument Serif for the agenda with Georgia and serif fallbacks. The rest of the interface uses bundled Manrope and platform fallbacks. Use monospace for paths, shortcuts and diagnostics.

| Role                      | Reference                               | Reason                                              |
| ------------------------- | --------------------------------------- | --------------------------------------------------- |
| Meeting title             | 26–36 px, 500, 1.25 line height         | Keeps the document recognizable during edits        |
| Agenda heading            | 32–43 px, 400, 1.15 line height            | Sets the day’s reading rhythm                       |
| Workspace body            | 13 px, 1.55 line height at the shell    | Fits a full conversation without crowding labels    |
| General interface         | 15 px, 500, 1.5 line height at the root | Gives settings and onboarding room for explanations |
| Secondary time and status | 12 px where the layout calls for it     | Helps a reader scan dates, progress and provenance  |

Use semantic tokens in components. Field Notes inherits the system appearance by default. Light uses warm paper and copper. Dark uses charcoal and peach. Keep green for success and red for errors. The following table describes the base theme before the scoped paper overrides. CSS resolves appearance, translucency and interaction states.

| Token                  | Light     | Dark      | Use                              |
| ---------------------- | --------- | --------- | -------------------------------- |
| `--ss-bg-canvas`       | `#faf9f7` | `#262625` | Page                             |
| `--ss-text-primary`    | `#211b19` | `#f6f4ef` | Text and titles                  |
| `--ss-text-secondary`  | `#534a46` | `#c1bfb9` | Explanations                     |
| `--ss-text-tertiary`   | `#6f6561` | `#aaa9a3` | Timestamps and quiet labels      |
| `--ss-brand-primary`   | `#904520` | `#ffc396` | Meeting actions, links and focus |
| `--ss-action-primary`  | `#904520` | `#ffc396` | Notebook primary controls        |
| `--ss-state-success`   | `#2d705d` | `#8bcbb0` | Ready and complete               |
| `--ss-brand-highlight` | `#d2a343` | `#edc775` | Small highlights and progress    |

The active navigation row uses a quiet tinted background and stronger type. Pair error and review colors with plain text or a named icon. Check contrast on the composited background, including a dark window over a light desktop.

## Controls and states

**Home and meeting pages.** Reveal the same actions on hover and keyboard focus. Keep the title still as the avatar changes to a selection control. Separate preparing a note, joining a call and recording. Use the invitation date for a new page. Preserve any later date edits. Collapse navigation when opening the page and restore the previous day, scroll position and focus on return.

**Writing.** Put the cursor in the private editor on an empty page. Offer commands at the start of an empty line. Keep typing, filtering and undo in the editor. Escape closes the list and keeps the typed text. Leave enough room below the last line for the question bar.

**Capture.** Give recording, paused and stopped states distinct labels. A permission prompt should say which input it enables. Name the selected screen target and allow the person to change or stop analysis. Never put captured participant images into the speaker list.

**People.** Use the [Botijo avatar component](src/components/workspace/Personal.tsx) alongside an editable speaker label. A 30 px avatar gives a turn a visual anchor. Its identity should survive a rename. Keep the name readable without animation and show only supported speaker cues.

**Review.** Keep original text, personal writing and generated claims visually distinct. A citation opens the matching passage with enough context to judge it. Restore focus on close. In **Needs review**, a choice for one passage must leave unrelated items intact. Offer a timestamp jump only when source audio is available.

**Engine setup.** Show the engine name, current stage and one useful next step. Show measured download bytes, elapsed loading time, duration for speaker separation or completed turns for recognition and translation. A first load has no reliable completion estimate. Keep typing available while work proceeds.

**Inputs and actions.** Shared [buttons](src/components/ui/Button.tsx) use 36, 40 and 44 px minimum heights by size. The sidebar uses compact 42 px create actions. Use the shared focus treatment and a specific accessible name for each icon. Keep a visible label near selectors for input device, engine, template and export format.

**Settings.** Group related preferences in rows. A setting’s label names the behavior and its explanation describes the consequence. Keep a clear path back to an unfinished meeting setup after installing a missing engine.

## Sound and motion

Three kinds of movement share a screen. The user's action gets the shortest feedback. The current speaker or guide takes the eye through a change. The painted scene gives a sense of time over seconds or minutes. Let the first two interrupt the third. On playback, derive the active identity from the transcript clock. On a real microphone, show measured energy. In lessons, label simulated activity and keep it silent.

Use [the timing and gesture tables](docs/product/motion-and-avatars.md) when adding a transition. Keep poses tied to state and gestures tied to individual events. Preserve the saved profile across every surface, including corrections and playback. A gaze, a change in scale and a short reaction can carry a turn without moving the label. Keep any claim of success in text.


Use short feedback for a completed gesture. [Meeting cues](src/components/workspace/meetingCues.ts) render Ruido audio locally and delegate playback to the native mixer. Respect the configured output, cancellation and recording state. Keep all important outcomes visible when audio is muted.

The [voice typing indicator](src/overlay/RecordingOverlay.css) starts at 191 × 44 pt in a [400 × 116 pt native window](src-tauri/src/overlay.rs). Keep this surface click-through and avatar-free. A terracotta dot sits above a small crop of the Home landscape. The microphone animates 30 bars in [one SVG path](src/overlay/SignalWave.tsx) at most 20 times per second. A pen stroke replaces the bars on release. Paused or reduced motion uses plain state labels. Show the final inserted words alone, without a timer, title, quotation marks or success badge. Preserve actionable notices when something goes wrong.

The [meeting orb](src/meeting-orb/MeetingOrb.tsx) is a separate window for a running call and its controls.

Use the theme’s 90 ms press and 140 ms hover timings for shared controls. Transitions that communicate a change of state may use 240 ms. Under reduced motion, disable nonessential animation, keep speaker states legible and make navigation immediate.

## Check a change

Read the [meeting walkthrough](docs/presentation-overhaul.md), [copy guide](docs/copy-style-guide.md) and [UX acceptance checklist](docs/ui-ux-overhaul-execution-plan.md). Test with long names, a missing engine, a silent microphone, a disconnected calendar, an unconfirmed speaker and a private note. Verify the experience with a keyboard, a screen reader and reduced motion. Use fictional content for design captures.
