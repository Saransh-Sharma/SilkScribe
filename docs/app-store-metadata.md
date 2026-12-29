# SilkScribe for the Mac App Store

Draft for the sandboxed build. Check the [packaging guide](mac-app-store.md) and test the signed package before copying these fields into App Store Connect. The source version describes a build in development. Store availability and pricing depend on the listing.

## Product page

**Name**

```text
SilkScribe
```

**Subtitle**

```text
Meeting notes and voice typing
```

**Promotional text**

```text
Keep your meeting notes, transcripts and dictated ideas together on your Mac. Find the decision you need, check the original wording and pick up where you left off.
```

**Description**

```text
Did we agree to ship on Friday, or just to send the plan? Keep the conversation and your notes together in SilkScribe so you can check before you follow up.

Start with a note
Open a blank note or paste a transcript. Type the points you want to remember, turn a line into a checklist and come back to it from Home.

Find the exact words
Search your personal Library for a phrase and open the matching passage. Group related conversations in folders so the next meeting starts with the last decision in reach.

Speak where you write
Use a shortcut to dictate a reply, a new idea or a longer draft. Choose your microphone and shortcut, add unfamiliar names to your dictionary and use snippets for text you repeat. Find recent dictations in your Library.

Choose what to share
Review the text before you copy it. Keep your own writing separate from a transcript you plan to share.

Start without a SilkScribe account. Your library lives on your Mac. Local dictation needs a downloaded speech engine. Internet access is required for downloads and connected services. If you enable a cloud provider for AI cleanup, text is sent to that provider. Features depend on your Mac, installed engines and granted permissions.
```

**Keywords**

```text
transcript,dictation,speech to text,checklist,search,offline,private,writing,library,dictionary
```

| Field     | Candidate value                                                                      |
| --------- | ------------------------------------------------------------------------------------ |
| Category  | Productivity                                                                         |
| Price     | Free, confirm on the listing                                                         |
| Copyright | 2026 Saransh Sharma                                                                  |
| Version   | Read `CFBundleShortVersionString` from the submitted app and match it to the listing |
| Support   | [SilkScribe support](https://saransh-sharma.github.io/SilkScribe/support/)           |
| Marketing | [SilkScribe](https://saransh-sharma.github.io/SilkScribe/)                           |
| Privacy   | [Privacy policy](https://saransh-sharma.github.io/SilkScribe/privacy/)               |

## What this listing covers

The full local meeting pipeline has separate requirements. Keep the Store description within the capabilities of the signed sandboxed build.

| Capability                                                | Check before publishing                                                                                                                                                              |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Home, notes, pasted transcripts, Library and voice typing | Complete each described journey on a clean account with the signed package. Include permission denial and restart.                                                                   |
| Hindi–English meetings                                    | The [runtime check](../src-tauri/src/workspace/hinglish.rs) excludes the Store build. Keep Flex, Maya, Trelis and their speaker and translation pipeline out of Store promises.      |
| Calendar                                                  | [Native Mac calendar reads](../src-tauri/src/calendar/mac.rs) are disabled for this channel. Test configured provider sign-in, feeds and file access separately before listing them. |
| Recording, imports and export                             | Verify microphone, computer audio, screen capture and access to user-selected files in the sandbox. A visible control alone does not establish availability.                         |
| Notes, Chat, Recipes and optional visual descriptions     | Verify the exact signed worker, downloadable weights, model terms, memory requirements and offline behavior before advertising each feature.                                         |
| Updates and automation                                    | The Store configuration disables the self-updater, private window API and external script paste. Verify ordinary paste and its clipboard fallback in a second app.                   |

See the [Store configuration](../src-tauri/tauri.mas.conf.json) and [entitlements](../src-tauri/Entitlements.mas.plist). The deployment target in the bundle does not establish compatibility with every model or capture feature.

## Screenshot plan

Use only the submitted build with fictional material. Show one continuous story across five images.

1. **Your next conversation starts here** — Home with a recent “Product pilot” note.
2. **Write down the open question** — a personal checklist with “Confirm the launch date”.
3. **Check what changed** — a search result for “Friday” opened in the pasted transcript. Keep the correction to Monday in view.
4. **Keep the project together** — two related meetings filed in the same Library folder.
5. **Speak your reply** — the voice typing indicator above a sample document.

Make the app legible at thumbnail size. Remove personal calendar entries, device names, file paths, account information and desktop notifications. Check accepted dimensions in the submission form.

## Reviewer walkthrough

```text
No SilkScribe account is needed for the following checks. From Home, choose New note, type a checklist item and reopen it from Recent. Paste a short fictional transcript, then search for a phrase from it in Library.

For dictation, choose Voice typing, complete speech engine setup and allow microphone access. Follow the permission prompts for shortcuts and insertion, then dictate into an editable field in another app. Local speech recognition uses downloaded model files. The App Store build has no in-app updater.

AI cleanup is optional. A configured cloud provider can receive dictated text and, when separately allowed, nearby text. Calendar connections and read-only access for external AI clients are separate choices. Only use fictional content during review.
```

Adapt this walkthrough to the exact submission, including any additional permissions or credentials required by features exposed in that build. Check that the actual network behavior, support and privacy pages, privacy declarations, encryption settings and listing agree. Reconfirm age rating, region eligibility and pricing in App Store Connect. Never attach credentials or a real meeting to review notes.
