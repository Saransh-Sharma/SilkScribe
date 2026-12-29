# Calendar setup and the first meeting

[Meeting experience](./silkscribe-meeting-experience.md) · [Selected Home design](./silkscribe-home.html)

A person can connect Google or Microsoft directly, choose calendars on the Mac, import a calendar or skip setup. They should reach a usable note even if a provider is down, their company blocks sign-in or the meeting has already started. The details below are the proposed experience.

## What first launch should feel like

**First minute.** Imagine a call starts in two minutes. Choose Google, confirm a work calendar and see the next call. Open its note and type a question while the model downloads. If sign-in stalls, choose New note, then attach it to the calendar event later without losing a keystroke.

| Screen | What the person sees | Behavior |
|---|---|---|
| Welcome | “Take notes on this Mac” with a sample agenda, Get started, and Join a meeting now. Voice typing has its own setup link. | Open a writable note immediately on the urgent path. Show recording readiness honestly. Allow audio capture before models are ready when the recording permissions and local storage are available. |
| Add your calendar | “See upcoming calls and prepare notes in advance.” Offer Connect Google Calendar, Connect Microsoft Outlook, Use Calendars on this Mac, Import or subscribe, and Skip for now. | Explain that calendars are optional. Sign-in connects a provider to this Mac. No SilkScribe account. No microphone, screen or accessibility prompt here. |
| Connect | Show the chosen provider and “Finish in your browser.” Keep Cancel, Try again, Choose another method and Continue without calendar visible. | Use the provider's account chooser. Keep any approved model download running with progress. Ignore stale callbacks after cancel. Restore the same setup step on return. |
| Choose calendars | Show the account, calendar names and colors, primary calendar suggested, plus a clear selection count. Group shared calendars separately. | Show names before loading event content. Explain that provider consent may cover more calendars than SilkScribe selects. Ask for confirmation before syncing. Never select newly discovered calendars silently. |
| Check the result | Preview the next two eligible events with date, local time, source and call service. Offer Change calendars, Add another account and Continue. | Zero meetings is valid. Distinguish “No upcoming calls” from “Couldn’t refresh.” Offer the next date, refresh and create note. Provide a clear way to remove an accidental account. |
| Choose reminders | Preview the actual meeting prompt. Offer calendar reminders and detected-call prompts independently. | Ask for system notifications only if needed and chosen. Explain that a reminder never records. Default to one prompt per call. Honor existing choices after an upgrade. |
| Ready | Open Home with the chosen agenda. If setup was skipped, show New note and Import with a dismissible Add calendar link. | A later connection uses the same screens in Settings → Calendars. No repeating onboarding. Keep download state visible without blocking typing. |

**Other permissions.** Ask for the microphone and system audio in the recording flow, with a test and a plain explanation of missing audio. Explain the separate, optional visual analysis step before first use. Show the selected window and a persistent off control. Request Accessibility when setting up dictation into other apps. Calendar access never enables capture, joins calls, sends emails or changes events.

**Accessibility and interruption.** Support keyboard-only setup and VoiceOver. Use text as well as color for providers, warnings and selection. Announce completed stages once. Restore focus after the browser returns. Back and relaunch preserve confirmed choices. An interrupted sign-in requires a fresh attempt. Large type and long account names must leave Skip and Cancel reachable.

## Connection choices

| Source | Setup and limits | Recovery |
|---|---|---|
| Google | Sign in with a personal or Workspace account. Request calendar list and event read scopes. Display the selected account and calendars before sync. | If the user allows only part of the request, show the missing access and retry only as needed. If a policy blocks it, offer an approved alternative or skip. |
| Microsoft | Support personal Outlook and work or school Microsoft 365 accounts. Begin with delegated basic calendar read. Use structured online meeting fields when available. | A link stored only in the event body may be unavailable. Keep Open note available. Explain any extra read request separately. Handle admin approval, guest accounts, unavailable mailboxes and unsupported deployments explicitly. |
| On this Mac | Use EventKit for iCloud, Exchange, CalDAV and other calendars already in Apple Calendar. Explain why macOS asks for Full Access even though SilkScribe only reads events. | For denied or write-only access, show Open System Settings and recheck on return. If the build lacks EventKit, keep other options available. |
| Calendar file | Drop or choose an .ics file. Show source name, dates, event count, skipped records and duplicate count. Confirm Import. | This is a snapshot. Label it as such. Reimporting previews changes and updates matching occurrences. Do not change the file or Apple Calendar. Support single invites and multi-event exports. |
| Subscription | Paste a private HTTPS or webcal feed link. Explain that the address can act like a password, name the host and show the last successful refresh. | Upgrade webcal to HTTPS where supported. Reject unsafe schemes and unsafe redirects. Mask the address and let users replace or remove it. Keep the last good data on transient failure. |

Never offer a password field for provider sign-in. A subscriber may instead add a feed in Apple Calendar and select it through the Mac path. A file or feed is untrusted data. Limit file size, recurrence expansion and time spent parsing. Ignore alarms, scripts, remote attachments and instructions in event text. Do not fetch linked resources.

## From the agenda to the note

- **Preparing.** Group by local day in Coming up. Use a provider mark, calendar color, time, title and attendee count. Show Join only for a supported, validated meeting link. Open note is always available. Choose a template, add private bullets or ask for a brief with citations to earlier local notes. Avoid creating empty notes for unused invitations.
- **What qualifies.** Start with timed calls containing another attendee or a meeting link. Keep in-person meetings with guests. Exclude canceled, declined, all-day and focus blocks from prompts. Let users include solo events, mute a series or select an unlisted event manually. Hide sensitive titles in notifications by default. Treat private and free/busy-only events as unavailable for enrichment unless permitted.
- **Duplicate invitations.** A Meet invitation arrives through Google, Mac Calendar and an .ics file. Show a single occurrence, one reminder and the same prepared note. Show contributing sources in details. Never merge on a title or recurring room URL alone. If unsure, keep separate and offer Link or Undo. Two real calls at the same time require a chooser with a New note option.
- **At the start.** Offer Join, Open note and Start recording as separate actions. If detection follows a reminder, update the existing prompt. Snooze, dismiss for this occurrence or mute this calendar. Never interrupt an active recording with a new recording. Queue the next call quietly. A late join still finds the right occurrence.
- **During.** Calendar invitees are candidate names. Distinguish invited, visible and heard. Repeated active-speaker evidence plus audio can identify a speaker within the meeting. Do not infer attendance from an invitation. An off-calendar call can be linked, unlinked or reassigned without changing text.
- **After.** Preserve the user's title and notes. Show follow-ups as editable drafts inside SilkScribe. An invitation draft cannot create an event or notify anyone. Recurring meetings can suggest a folder and template but each occurrence gets a distinct note. A canceled event with a draft leaves that draft accessible.
- **Changes.** When an event moves, move the reminder and keep the draft. On a series exception use the original occurrence identity. Show changes to the time or link while preserving the user's edits. Apply time zone and daylight-saving changes without duplicating or shifting all-day events.

## Settings, privacy and failure states

Give each connection an account label, provider, selected calendars, refresh status, last success time, Refresh now, Pause, Reconnect and Disconnect. Manage visibility and reminders per calendar. Provide a private notification mode. Preserve working accounts if another fails. Keep private calendars outside search, chat and recipes unless selected and in scope.

| State | Expected result |
|---|---|
| User signs in twice or chooses the wrong account | Reopen the existing connection by stable account ID. Reconnecting with a different identity requires an explicit add or switch. Never attach the old account's meetings automatically. |
| No network, Mac sleeps or provider throttles | Render the local agenda immediately with a freshness label. Retry with backoff, respect retry hints and refresh on wake. Avoid replaying stale reminders. Never block recording. |
| Access revoked or account removed | Stop refresh and reminders for that source. Hide restricted data. Show Reconnect or Remove for that account. Keep user-created notes. |
| User disconnects | Explain exactly what stays. Remove local credentials, pending work, source events, invitee suggestions and reminders. Retain independently connected copies and authored notes. Offer provider revocation instructions separately. |
| User changes calendars | Stop reading deselected calendars and remove their cached entries. Confirm the next event. Offer a way to inspect hidden events and fix a wrong association. |
| No provider setup at release | Do not expose a broken sign-in button. Explain availability, keep local options usable and treat missing direct sign-in as an unresolved release requirement. |

## Technical design to validate

**Existing behavior.** [App.tsx](../../src/App.tsx) currently moves through dictation permissions, setup, shortcut and practice. [CalendarSettings](../../src/components/workspace/CalendarSettings.tsx) uses one connection flag. [Swift](../../src-tauri/swift/calendar.swift) reads all EventKit calendars, counts invitees and keys events partly by their current time. [Rust](../../src-tauri/src/calendar.rs) returns up to four events in 24 hours and chooses the latest start on overlap. Its reminder loop can mark several events as handled while displaying one. [Call detection](../../src-tauri/src/call_watch.rs) prompts independently.

**Proposed boundaries.** Keep the existing local connection on upgrade without asking for access again. Add independent account, selected calendar, source event, canonical occurrence and note-link records in local storage. Let the native process own authentication and refresh. Give Home, search, reminders and recipes the same filtered calendar view. Avoid querying providers directly from a UI timer. Include the selected occurrence ID in [orb actions](../../src-tauri/src/meeting_orb.rs) and recording requests.

**Direct sign-in.** Register desktop OAuth clients for each provider. Use the system browser, authorization code with PKCE, request state validation, exact redirect handling and single-use attempts. Store refresh credentials and private feed URLs in macOS Keychain. Keep tokens out of the webview, logs, crash reports, exports and model prompts. No backend relay is needed for this design. Verify provider registration, consent requirements and signed builds before promising availability. See [Google desktop OAuth](https://developers.google.com/identity/protocols/oauth2/native-app), [Microsoft authorization flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) and [native app redirects](https://www.rfc-editor.org/rfc/rfc8252).

**Least access.** For Google use [calendar.calendarlist.readonly and calendar.events.readonly](https://developers.google.com/workspace/calendar/api/auth). For Microsoft test [Calendars.ReadBasic](https://learn.microsoft.com/en-us/graph/permissions-reference#calendarsreadbasic) on [calendarView](https://learn.microsoft.com/en-us/graph/api/calendar-list-calendarview?view=graph-rest-1.0), including Teams links, attendees, account types and shared calendar limitations. Ask for ongoing sign-in only for continued sync. Do not request mail, contacts or write access on this path. Verify [EventKit authorization](https://developer.apple.com/documentation/eventkit/accessing-the-event-store) separately for direct and App Store builds.

**Sync and memory.** Propose a rolling seven days back and 30 days ahead, with older history fetched on request. Page through selected calendars, publish only complete updates and persist changes atomically. Rebuild just the affected source if a cursor expires. Use [Google sync](https://developers.google.com/workspace/calendar/api/guides/sync) with compatible query parameters or bounded refreshes and [Microsoft delta](https://learn.microsoft.com/en-us/graph/delta-query-events) where supported for the fixed date range. Renew windows as time advances. Honor feed validators. Use local timers for reminders and no always-on server.

**Identity.** Retain provider IDs and source aliases. Reconcile recurring instances using series identity and the original occurrence time with zone information. Use [iCalendar UID and RECURRENCE-ID](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.8.4.4) where available. The same UID can represent many dates. Account for exceptions, postponed occurrences, exclusions and cancellations. Test each provider's identifiers against moved events before trusting cross-source matches.

**Resource use.** Calendar sync requires no language model. A calendar entry alone must never load transcription or vision models. A requested brief can load the notes model with progress. When someone joins a call, protect capture and the existing live preview first. Release an idle briefing model under pressure. Calendar sync and recipe generation must yield to audio capture.

## Acceptance walkthrough

Connect a test Google account, add a Microsoft account and select a Mac calendar that mirrors one of them. Import one invitation twice. Move a recurring call across a daylight-saving boundary. Confirm one agenda row, one prompt, one prepared note and the correct link. Disconnect the duplicate source, reconnect after revocation, then finish a call offline. Check that no personal text reached a provider and that starting without calendar access worked throughout.

Repeat on a fresh install, an upgrade, a locked-down work account and with VoiceOver. Test expired sign-in, a canceled browser flow, a broken feed, an empty week, two simultaneous calls, a late cancellation and a user who never enables any integration. These are proposed tests. No accounts have been connected for this plan.
