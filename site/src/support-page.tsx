import { Guide } from "./shared";
const sections = [
  {
    id: "install",
    title: "Install or update SilkScribe",
    paragraphs: [
      "Choose Apple menu → About This Mac. Look for an Apple M-series chip and macOS 15 or later. The current download does not run on Intel Macs.",
      "Open the DMG, drag SilkScribe into Applications and eject the disk image. Launch the app from Applications. Add local models in meeting setup when you need them.",
      "Moving from an early preview? Quit SilkScribe first. If the built-in updater cannot verify this version, download the signed DMG from the website and replace the app in Applications. Keep your existing library.",
    ],
  },
  {
    id: "start",
    title: "Try a first meeting",
    paragraphs: [
      "Open Home and choose New note. Write a private reminder, go back and reopen the note. You can start without a calendar, microphone or AI model.",
      "For a recording, let the participants know first. Choose Record meeting, check your input and computer audio, then start. Finish with Stop and transcribe. The live preview may change when SilkScribe processes the recording.",
      "To test without recording, choose Paste transcript, paste a short exchange and select Import transcript. Use Import audio if you have a recording. Text alone has no audio to replay.",
    ],
  },
  {
    id: "models",
    title: "Downloads and memory",
    paragraphs: [
      "The Mac download includes the meeting tools. Model files download separately so you can choose which languages and features to install.",
      "Check the models requested in meeting setup. Speech, speaker separation, translation, vision and notes use separate downloads. Allow space for temporary files. Once installed, weights can stay on disk while inactive engines release memory.",
      "If memory runs low, save the recording and close other heavy apps. Retry the failed stage, or choose a smaller supported notes model. A first run may need extra time to prepare the model.",
    ],
  },
  {
    id: "languages",
    title: "Meetings in more than one language",
    paragraphs: [
      "Choose a speech model that covers the languages you use. Try a short recording first. Listen back at each language switch and check names, dates and words such as “not” before sharing.",
      "The website’s sample conversations are written illustrations. Recognizing two languages separately does not guarantee that a model can translate a conversation that switches between them. You can also paste a transcript and add your own notes.",
    ],
  },
  {
    id: "hinglish",
    title: "Hindi and English together",
    paragraphs: [
      "In recording or import setup, choose Indic-Transcribe Flex for mixed Hindi and English speech. Install Nemotron 3, the speech model and English translation when prompted. Add a local notes model for summaries.",
      "The final pass separates speakers first and produces English text. The live preview uses the voice typing engine. Names, numbers, overlapping speech and long stretches of English deserve another listen. Try Maya Transcribe or Trelis Whisper Hinglish for comparison.",
    ],
  },
  {
    id: "microphone",
    title: "Missing voices or audio",
    paragraphs: [
      "In System Settings → Privacy & Security, check Microphone and Screen & System Audio Recording. The wording varies by macOS version. Restart SilkScribe if prompted.",
      "Check the microphone selected in SilkScribe. If you only hear yourself, make sure computer audio is enabled and the selected app is the one carrying the call. Use headphones to reduce echo.",
    ],
  },
  {
    id: "speakers",
    title: "Speakers and screen context",
    paragraphs: [
      "Turn on screen context only with permission. If multiple call windows are visible, select the intended Zoom, Teams or Google Meet window. Check the selected target again after changing tabs or windows.",
      "SilkScribe needs repeated audio and visual agreement before suggesting a name automatically. Pinned video and a calendar invitation alone are insufficient. Edit numbered speakers in the transcript. The optional SmolVLM pack adds broad descriptions of shared visuals. Verify exact figures yourself.",
    ],
  },
  {
    id: "calendar",
    title: "Calendar setup",
    paragraphs: [
      "Open Calendars from Home. Choose Mac calendar access, import an ICS file for a snapshot, or subscribe to a feed for updates. Treat a private feed link like a password.",
      "This release does not include direct Google or Microsoft sign-in. To use those events, sync the account with Apple Calendar first or import an ICS file. Check calendar selection and time zone if an invitation is missing. Joining and recording are separate actions.",
    ],
  },
  {
    id: "history",
    title: "Review and recovery",
    paragraphs: [
      "Open a source in Notes to check the original passage. Use Needs review to inspect a flagged turn. Keep the recorded wording when it is accurate or edit the transcript. Check dates, owners and conditions before regenerating notes.",
      "Search Library by a phrase from the conversation. Clear date and folder filters if it is missing, then check Trash. For an interrupted import, look for the resume option before importing it again.",
    ],
  },
  {
    id: "accessibility",
    title: "Voice typing and shortcuts",
    paragraphs: [
      "Choose Voice typing, install a speech engine and test your shortcut in an empty text field. Check Accessibility in System Settings → Privacy & Security if you can see a transcript but it never reaches the field.",
      "Keep the destination focused until the result appears. If the shortcut never starts, choose another combination that your system or launcher does not already use.",
    ],
  },
  {
    id: "faq",
    title: "Drafts and private notes",
    paragraphs: [
      "To write a follow-up, open Recipes, choose Draft a follow-up email and check its sources. If the answer lacks evidence, check that you selected the right meetings and that the relevant turns have been reviewed.",
      "SilkScribe prepares text for you to review. It does not send mail or create a ticket for you. Preview the export and check for sensitive details before sharing.",
    ],
  },
];
export const SupportPage = () => (
  <Guide
    page="support"
    title="Get ready for your next call."
    intro="Start with a note, check your audio or bring in a recording. You can add calendars and local models when you need them."
    sections={sections}
  />
);
