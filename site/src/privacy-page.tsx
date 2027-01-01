import { Guide } from "./shared";
const sections = [
  {
    id: "website",
    title: "Trying the website",
    paragraphs: [
      "The meetings and voice samples are scripted. Your reminder, checklist and sample draft stay in this tab until you reset the example or reload. The site never asks for your mic, opens your calendar or sends a draft.",
      "The illustrations, fonts and animated participants load with the website. Download links take you to the release on GitHub.",
    ],
  },
  {
    id: "recording",
    title: "Recording and permissions",
    paragraphs: [
      "You decide when to start. A calendar reminder or call alert can open a note without recording. Tell everyone before capturing a call or analyzing its window. Choose the mic and computer audio source carefully. System audio may include other apps.",
      "Microphone permission lets SilkScribe hear you. If you enable the always-on setting for voice typing, the microphone can stay active between dictations. macOS may also ask for screen and system audio access. Accessibility lets voice typing insert text and, when enabled, read nearby text for cleanup. You can change these permissions in System Settings.",
    ],
  },
  {
    id: "screen",
    title: "Meeting windows",
    paragraphs: [
      "When you enable screen context, SilkScribe samples the selected call window. It analyzes frames locally for visible names, active-speaker cues and shared material. Optional visual descriptions use a small on-device model.",
      "By default, SilkScribe discards frames after analysis. Timestamped text, speaker evidence and visual descriptions can remain with the meeting and influence notes. A visible name can be wrong. Check the speaker before sharing. Images you paste into your own notes are stored separately.",
      "The 1.6 candidate adds optional slide snapshots. Turn on Save selected slides and choose Save current slide to keep an individual image with its timestamp on this Mac. Delete slide removes the picture and keeps extracted text. After recording, Remove screen context clears the saved slides and captured evidence. Your writing and audio stay in place. Copies in backups or exports may remain.",
    ],
  },
  {
    id: "library",
    title: "Your local library",
    paragraphs: [
      "Your library can include saved recordings, transcripts and revisions, speaker labels, notes, drafts, search indexes, attachments, calendar details and dictation history. It lives in your Mac user account. Your device backups may contain copies.",
      "Transcription, speaker separation, meeting notes and meeting questions run locally with the appropriate engines. The app stores settings, downloaded models and local performance data. Keep your Mac account and backup destinations private.",
    ],
  },
  {
    id: "dictionary",
    title: "Dictionary and spelling suggestions",
    paragraphs: [
      "Spelling suggestions start off. If you turn them on, a correction in a saved transcript leaves a coded fingerprint and a reference to that passage on your Mac. A separate private file on your Mac holds the key. Spelling suggestions do not use the Keychain. After the same correction in two passages, the dictionary shows both spellings for review.",
      "Edits in other Mac apps require a separate opt-in. For up to ten seconds after voice typing in an empty, supported TextEdit or Mail field, SilkScribe can use Accessibility to check the inserted text for a spelling change. It skips unsupported fields and stops if you switch away.",
      "Pending corrections stay local for up to 30 days. Deleting or redacting a source withdraws its correction. Turn suggestions off or clear pending corrections in Settings → Dictionary. A dismissal keeps a fingerprint until you reset dismissals. Approved words remain until you remove them.",
    ],
  },
  {
    id: "calendars",
    title: "Calendar connections",
    paragraphs: [
      "You can skip calendars, use Mac calendars or import an ICS file. Subscribing to a feed contacts its host for updates. Google and Microsoft connections use the provider’s sign-in page and read access to selected calendars when configured.",
      "Mac meeting notifications are optional. Their content includes the meeting time and provider. Titles are hidden unless you turn them on. The Join Teams meeting action looks up the invitation locally. It never starts recording.",
      "Event information such as the time, title, attendees and join link can be cached locally. Private feed URLs and provider credentials use the Mac Keychain. Joining opens the call provider. Disconnecting a calendar does not erase meeting notes you already made.",
    ],
  },
  {
    id: "network",
    title: "When the app connects",
    paragraphs: [
      "SilkScribe downloads optional meeting engines from GitHub and model files from hosts such as Hugging Face. Direct-download builds can check GitHub for updates. Hosts receive ordinary connection information such as your IP address and the files requested.",
      "AI cleanup for voice typing is optional. A remote provider can receive dictated text, selected text and spoken commands, and nearby context if you allow it. Check the provider and endpoint you chose. Your provider’s policies apply. You can keep cleanup off.",
    ],
  },
  {
    id: "sharing",
    title: "Private notes and sharing",
    paragraphs: [
      "Ordinary sharing excludes your private writing by default. Review exported text, generated drafts and attachments before copying them elsewhere. A personal archive can include private material when you explicitly select it. Recipes prepare drafts. You choose where to send them.",
      "A read-only connection can still expose content. An AI client you configure to use SilkScribe’s local MCP server can search and read your library, including private notes. The client may pass what it reads to a remote service. Only connect clients you trust.",
    ],
  },
  {
    id: "deleting",
    title: "Removing data",
    paragraphs: [
      "Use meeting controls to remove audio or redact sensitive passages. A meeting in Trash can be restored until you permanently delete it. Check the scope shown before confirming deletion. Removing an app bundle alone leaves its data folder behind.",
      "Removing a local item does not recall exported files, backups, copied text or information already shared with a service. Disconnect accounts and revoke provider access separately if needed.",
    ],
  },
  {
    id: "site",
    title: "This website and support",
    paragraphs: [
      "The interactive meeting uses fictional text built into this site. It does not record, request calendar access or send the demo to an AI service. The website host receives ordinary web requests. Links to GitHub and other sites follow their own privacy policies.",
      "When you contact support, we use the details you supply to investigate and respond. Public issue reports are visible to others. Email us if you need help removing information from a support request.",
    ],
  },
];
export const PrivacyPage = () => (
  <Guide
    page="privacy"
    title="Your meetings stay close."
    intro="You can use SilkScribe without an account. Here’s what the app keeps on your Mac, what you can share and which optional features connect to a service. Updated January 1, 2027."
    sections={sections}
  />
);
