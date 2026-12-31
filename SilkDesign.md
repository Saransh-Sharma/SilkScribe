---
version: "1.4.0"
name: "SilkScribe Product Design"
description: "Field Notes for Mac and the SilkScribe website. A private first line, voice typing and meetings you can trace back to the speaker."
sources:
  theme: "src/theme.css"
  field: "src/components/field/paper.css"
  scenery: "src/components/field/scenery.css"
  avatar: "src/components/field/Portrait.tsx"
  welcome: "src/components/workspace/welcome.css"
  agenda: "src/components/workspace/graphiteAgenda.css"
  practice: "src/components/workspace/morningLight.css"
  voicePaper: "src/components/workspace/voiceStationery.css"
  meetingPaper: "src/components/workspace/meetingPaper.css"
  capture: "src/components/workspace/capture.css"
  lessons: "src/components/workspace/illustrations.css"
  site: "site/src/site.css"
  siteWelcome: "site/src/first-light.css"
  siteVoice: "site/src/voice-tryout.css"
  siteDraft: "site/src/draft.css"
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
    canvas: "#fffbf3"
    sidebar: "#faf2e9"
    surface: "#fffefb"
    ink: "#2c261f"
    secondary: "#6d6155"
    accent: "#9a4025"
    rule: "#dfd8ce"
    sky: "#fff0d4"
    landscape: "src/assets/field/a1-valley.webp"
  dark:
    canvas: "#101e32"
    sidebar: "#132137"
    surface: "#192b42"
    ink: "#fff8ec"
    secondary: "#c0cbd8"
    accent: "#ffb78d"
    rule: "#3f5168"
    sky: "#09203b"
    landscape: "src/assets/field/a1-dusk.webp"
  firstLight:
    paper: "{fieldNotes.light.canvas}"
    darkPaper: "{fieldNotes.dark.canvas}"
  website:
    paper: "#fffaf1"
    ink: "#30251d"
    emphasis: "#a74121"
    download: "#a63f20"
    eveningSky: "#242639"
    eveningEmphasis: "#ffc78d"
    eveningDownload: "#ffd1a1"
  lesson:
    paper: "#fff7e6"
    ink: "#32271a"
typography:
  welcome-title:
    fontFamily: "'Instrument Serif', Georgia, serif"
    fontSize: "clamp(40px, min(8.1vw, 10.6vh), 94px)"
    fontWeight: 400
    lineHeight: 1.04
    letterSpacing: "-0.03em"
  agenda-title:
    fontFamily: "'Instrument Serif', Georgia, serif"
    fontSize: "clamp(34px, 6.5cqi, 58px)"
    fontWeight: 400
    lineHeight: 1.04
    letterSpacing: "-0.026em"
  practice-line:
    fontFamily: "'Instrument Serif', Georgia, serif"
    fontSize: "clamp(25px, 3.7cqi, 33px)"
    fontWeight: 400
    fontStyle: "italic"
    lineHeight: 1.46
    letterSpacing: "-0.008em"
  meeting-title:
    fontFamily: "'Instrument Serif', Georgia, serif"
    fontSize: "clamp(32px, 5.5cqi, 48px)"
    fontWeight: 400
    lineHeight: 1.13
    letterSpacing: "-0.02em"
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
    width: "clamp(190px, 18vw, 212px)"
  agenda:
    backgroundImage: "var(--a1-valley)"
    backgroundPosition: "center 51%"
    minHeight: "clamp(134px, 21cqi, 196px)"
    rounded: "15px"
    padding: "clamp(18px, 4cqi, 36px)"
  home:
    maxWidth: "1000px"
    paddingInline: "clamp(23px, 4.5vw, 62px)"
    paddingBlockStart: "clamp(27px, 4.25vh, 43px)"
  reading:
    maxWidth: "880px"
    captureMaxWidth: "1004px"
    sourceColumn: "clamp(345px, 43%, 405px)"
    stackBelow: "760px"
  onboarding-shell:
    backgroundColor: "var(--ss-bg-canvas)"
    backgroundImage: "var(--a1-valley)"
    borderColor: "transparent"
    rounded: "0"
    shadow: "none"
  welcome-line:
    width: "min(100%, clamp(365px, 41vw, 535px))"
    fontSize: "clamp(16px, 1.5vw, 20px)"
  welcome-action:
    rounded: "40px"
    minHeight: "46px"
    padding: "11px 20px"
  recording-overlay:
    textColor: "var(--ov-ink)"
    borderColor: "var(--ov-rim)"
    rounded: "{rounded.pill}"
    width: "fit-content"
    maxWidth: "min(368px, calc(100vw - 24px))"
    minHeight: "44px"
    shadow: "{shadows.overlay-lift}"
---

# SilkScribe design system

**Field Notes · 1.4.0** · [Screens](docs/product/field-notes.md) · [Motion](docs/product/motion-and-avatars.md) · [Copy](docs/copy-style-guide.md) · [Review checklist](docs/ui-ux-overhaul-execution-plan.md)

The first useful thing someone can do in SilkScribe is write a question. They can leave to try the sample, come back to the same words and decide later whether to record.

![Mac Welcome with the private writing line, voice and recording choices, and sample meeting](docs/product/field-notes/a1-welcome.jpg)

## First run and everyday use

| Moment | Action | What must survive |
| --- | --- | --- |
| First launch | Write on **Welcome** and press Return. | One private note and the original insertion point. A failed save leaves the line available to retry. |
| Trying the app | Follow **Explore a meeting** to **Finish**. | An unfinished line is available from Home for this session. A sample creates no meeting. |
| First dictation | Choose **Try voice typing** and use the saved shortcut in the practice field. | Show the editable postcard once a successful take inserts words there. Keep the practice draft separate from the Welcome line. |
| Recording | Choose **Set up recording** with a line already written. | Keep the page open and editable. **Keep writing** or Escape returns to the same cursor. With an empty line, setup alone creates no page. |
| After the call | Choose **Check source**, then **Draft follow-up** on a verified turn. | The quote, speaker and available time stay visible. Private thoughts stay out of the initial draft. |
| Tomorrow | Open **Home**. Revisit **Settings → General → Open Welcome** if needed. | Returning profiles still start on Home. Preserve the selected day and the person’s saved shortcut. |

The [website](https://saransh-sharma.github.io/SilkScribe/) opens with “Look up from your notes.” Its [two silent samples](docs/product/field-notes.md#the-public-welcome) use scripted words. The Mac app opens with “What’s on your mind?” and accepts real writing. The [nine directions](docs/product/atelier/README.md) remain available for comparison.

## Start with the meeting

Home puts the upcoming agenda and recent meetings in a single reading column. A separate action opens each meeting note so a person can prepare before joining. A question box at the bottom connects the current agenda to earlier conversations.

| Surface      | First thing to find                   | Keep nearby                                                               |
| ------------ | ------------------------------------- | ------------------------------------------------------------------------- |
| Home         | The next event or a recent note       | New note, Try voice typing, Record, Paste transcript, Import audio |
| Editor       | The title and the person’s writing    | Saved state, transcript, notes, filing, evidence and playback             |
| Transcript   | Speaker, timestamp and exact words    | Review, edit, compare and source controls                                 |
| Notes        | The decision and any commitments      | Supporting passages and section review                                    |
| Chat         | The question and selected sources     | Citations, scope and privacy choice                                       |
| Recipes      | The draft someone wants to produce    | Example, required inputs, scope, review and copy                          |
| Library      | A meeting title, date or search match | Folders, People, Companies, Trash and recovery                            |
| Voice typing | Shortcut, engine and readiness        | Microphone, dictionary, cleanup and recent dictations                     |

Keep visible text and underlying scope in sync. A recipe about this week must signal when the week is empty. A draft that uses private notes needs a different sharing decision from a transcript-only answer.

## Layout and rhythm

[Workspace CSS](src/components/workspace/workspace.css) and [personal layout](src/components/workspace/personal.css) set the base. Check the scoped rules below before changing a shared value. Container units such as `cqi` follow the available pane as the sidebar opens or closes.

- **Welcome.** [Welcome CSS](src/components/workspace/welcome.css) fills the window. At 530 px wide or less the header wraps and the two main actions use a 40 px minimum height. The [voice pages](src/components/workspace/voiceStationery.css) fill the pane beside the sidebar. The writing column has up to 632 px inside its margins.
- **Navigation.** The [signature mark](src/assets/silkscribe.svg) sits beside an italic serif wordmark. Keep Record and Import audio together. Show up to three saved meetings and four folder shortcuts. The section headings open the full collections. The [desktop layout](src/components/workspace/desktop.css) uses 190–212 px on wide screens, 168 px at 980 px and 140 px at 680 px. Let labels wrap and keep keyboard names meaningful when a control becomes compact.
- **Home.** The [agenda](src/components/workspace/graphiteAgenda.css) sits in a column up to 1,000 px wide. At window heights up to 720 px, top padding drops to 18 px and the panorama uses `clamp(108px, 19vh, 135px)`. Keep the next meeting and Join action in view.
- **Reading.** The [meeting page](src/components/workspace/meetingPaper.css) grows from an 880 px maximum to 1,004 px during setup or live writing. At a paper width below 760 px, move source controls above the editor. Keep the same editor mounted across that change.
- **Density.** Use the shared spacing steps of 4, 8, 12, 16, 20, 24, 32 and 40 px. A thin divider separates adjacent rows. Reserve a filled panel for items that share a purpose, such as an agenda or a group of preferences.
- **Depth.** Keep permanent content flat. Reserve stronger shadows for menus, tooltips and dialogs that sit above the current task.

## Type and color

Use Instrument Serif for the Welcome question, Home greeting, editable meeting title and quotes. The practice line uses its italic face. Manrope carries controls and dates. Keep shortcuts, paths and diagnostics easy to scan.

| Role | Size | Line height |
| --- | --- | --- |
| Welcome question | 40–94 px | 1.04 |
| Home greeting | 34–58 px | 1.04 |
| Meeting title | 32–48 px | 1.13 |
| Voice practice line | 25–33 px | 1.46 |
| Workspace body | 13 px | 1.55 |
| Home date | 13 px | Inherited |

Use `fieldNotes.light` and `fieldNotes.dark` for the Mac workspace. [Paper](src/components/field/paper.css) sets warm ivory and copper in light mode, deep blue and peach in dark mode. The [website](site/src/first-light.css) has its own palette. The base theme below applies outside those overrides.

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

**Capture.** The [shared signal](src/meeting-orb/recordingSignal.ts) drives the recording bar and orb. Wait for a successful write after Start and Resume. A silent buffer can be saved. A warning about mic signal must leave Pause and Stop available. A permission prompt should say which input it enables. Name the selected screen target and allow the person to change or stop analysis. Never put captured participant images into the speaker list.

**People.** Use the [Botijo portrait wrapper](src/components/field/Portrait.tsx) alongside an editable speaker label. A 30 px avatar gives a turn a visual anchor. Its identity should survive a rename. Keep the name readable without animation and show only supported speaker cues.

**Review.** Keep original text, personal writing and generated claims visually distinct. A citation opens the matching passage with enough context to judge it. Restore focus on close. In **Needs review**, a choice for one passage must leave unrelated items intact. Offer a timestamp jump only when source audio is available.

**Engine setup.** Show the engine name, current stage and one useful next step. Show measured download bytes, elapsed loading time, duration for speaker separation or completed turns for recognition and translation. A first load has no reliable completion estimate. Keep typing available while work proceeds.

**Inputs and actions.** Shared [buttons](src/components/ui/Button.tsx) use 36, 40 and 44 px minimum heights by size. The sidebar uses compact 42 px create actions. Use the shared focus treatment and a specific accessible name for each icon. Keep a visible label near selectors for input device, engine, template and export format.

**Settings.** Group related preferences in rows. A setting’s label names the behavior and its explanation describes the consequence. Keep a clear path back to an unfinished meeting setup after installing a missing engine.

## Sound and motion

Three kinds of movement share a screen. The user's action gets the shortest feedback. The current speaker or guide takes the eye through a change. The painted scene gives a sense of time over seconds or minutes. Let the first two interrupt the third. On playback, derive the active identity from the transcript clock. On a real microphone, show measured energy. In lessons, label simulated activity and keep it silent.

Use [the timing and gesture tables](docs/product/motion-and-avatars.md) when adding a transition. Keep poses tied to state and gestures tied to individual events. Preserve the saved profile across every surface, including corrections and playback. A gaze, a change in scale and a short reaction can carry a turn without moving the label. Keep any claim of success in text.

Use short feedback for a completed gesture. [Meeting cues](src/components/workspace/meetingCues.ts) render Ruido audio locally and delegate playback to the native mixer. Respect the configured output, cancellation and recording state. Keep all important outcomes visible when audio is muted.

The [voice typing indicator](src/overlay/RecordingOverlay.css) fits its content inside a [400 × 116 pt native window](src-tauri/src/overlay.rs). Keep this surface click-through and avatar-free. A terracotta dot sits above a small crop of the day illustration. The microphone animates 30 bars in [one SVG path](src/overlay/SignalWave.tsx) at most 20 times per second. A pen stroke replaces the bars on release. Paused or reduced motion uses plain state labels. Show the final inserted words alone, without a timer, title, quotation marks or success badge. Preserve actionable notices when something goes wrong.

The [meeting orb](src/meeting-orb/MeetingOrb.tsx) is a separate window for a running call and its controls.

Use the theme’s 90 ms press and 140 ms hover timings for shared controls. Transitions that communicate a change of state may use 240 ms. Under reduced motion, disable nonessential animation, keep speaker states legible and make navigation immediate.

## Check a change

Read the [meeting walkthrough](docs/presentation-overhaul.md), [copy guide](docs/copy-style-guide.md) and [UX acceptance checklist](docs/ui-ux-overhaul-execution-plan.md). Test with long names, a missing engine, a silent microphone, a disconnected calendar, an unconfirmed speaker and a private note. Verify the experience with a keyboard, a screen reader and reduced motion. Use fictional content for design captures.
