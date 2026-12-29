# Calendar release checks

SilkScribe uses the system browser and an ephemeral IPv4 loopback callback. No SilkScribe backend handles credentials. The Mac Keychain holds the provider refresh token or private subscription URL under `app.silkscribe.calendar.v1`. The local application data directory holds `calendar-v1.json`, an atomic cache of selected calendar metadata and normalized events including join links. Treat the cache as private. The workspace database separately holds opaque event links, series keys, occurrence times and folder rules for notes the person has opened.

## Test without provider credentials

Start in onboarding or calendar settings. Skip connection to verify that private notes and unscheduled meetings still work. For a local test, create an `.ics` snapshot with a fictional title, a start time today, a recurring event and a single exception. Import it and open one occurrence. Write a note, change the invitation time in the same file and reimport it. Check that the prepared note survives. Reopen it after disconnecting the calendar.

On Mac, also exercise an HTTPS subscription with a test feed and Apple Calendar in the direct build. A file is a snapshot. A subscription can refresh. A private feed URL can grant calendar access, so keep it out of screenshots, logs and checked-in fixtures. Opening a meeting link and starting capture are separate actions. Follow [the calendar walkthrough](product/calendar-onboarding.md) for the user journeys.

## Direct sign-in

Google and Microsoft connections use the macOS provider implementation. Set the following variables in the Rust build environment before starting Tauri or packaging the app. For the tagged macOS release workflow, supply the two client IDs as GitHub repository variables and the optional desktop exchange value as a repository secret with the names below. Rebuild after changing them. Without a client ID, that provider is shown as unavailable and local calendar setup stays usable. Never use a web application's confidential client secret in a desktop binary.

| Build variable                             | Registration                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SILKSCRIBE_GOOGLE_CALENDAR_CLIENT_ID`     | [Google desktop client](https://developers.google.com/identity/protocols/oauth2/native-app) with the Calendar API enabled. Configure consent for [calendar list and events read access](https://developers.google.com/workspace/calendar/api/auth) and check verification requirements before distribution.                                                                                                                                                                                                                       |
| `SILKSCRIBE_GOOGLE_CALENDAR_CLIENT_SECRET` | Only the installed desktop client's token-exchange value if required by Google. Desktop binaries cannot protect this value.                                                                                                                                                                                                                                                                                                                                                                                                       |
| `SILKSCRIBE_MICROSOFT_CALENDAR_CLIENT_ID`  | [Microsoft public client](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) supporting organizational and personal accounts. Configure [loopback redirects](https://learn.microsoft.com/en-us/entra/identity-platform/reply-url) for `http://127.0.0.1/calendar/callback` with an ephemeral port. Test [Calendars.ReadBasic](https://learn.microsoft.com/en-us/graph/api/user-list-calendars?view=graph-rest-1.0) and offline access. The implementation uses global Microsoft Graph endpoints. |

The callback must match the generated local port, path and one-time state. The browser flow times out after three minutes. Authentication fetches calendar names first. Events are requested after confirmation. No mail, contacts or calendar writes are requested.

## What to verify on a signed Mac build

1. Use test accounts to exercise Google consent, missing scopes, Microsoft personal and corporate policies, canceled sign-in, revocation, reauthentication and an unavailable mailbox. Check that reconnecting with a different identity does not expose old events.
2. Test [EventKit access](https://developer.apple.com/documentation/eventkit/accessing-the-event-store) on upgrade and fresh install. Apple Calendar requires Full Access for reads. The App Store build excludes this bridge. Test denied and write-only states and return from System Settings.
3. Open a note for the same invitation in a provider, Apple Calendar and a file. Move a recurring occurrence across daylight saving time, then disconnect a source. Verify the prepared note survives. Check Microsoft recurring identifiers and EventKit external identifiers separately. Some servers expose different identifiers for the same invitation.
4. Verify one reminder, two simultaneous choices, dismissal, snooze, joining without recording, and a detected call while a reminder is visible. Confirm hidden titles remain hidden until the person acts.
5. Test sleep, account removal during refresh, Keychain denial, VoiceOver navigation and a locked-down network. Disconnecting removes local credentials. Provider-side access can also be revoked from [Google connections](https://myaccount.google.com/connections) or the Microsoft account's application permissions.

## Boundaries

The syncing window is seven days back and thirty days ahead. File imports retain a bounded additional year on each side. Feeds use HTTPS with validators, public DNS destinations and no redirects. The parser accepts files up to 4 MB and limits recurrence generation to daily or less frequent rules, a maximum of 1,000 occurrences per series and 10,000 events per calendar. Use standard IANA time zones. Custom VTIMEZONE definitions are not evaluated. Reimport the same file path to replace a snapshot.

A series rule adds a folder label on explicit opt-in and when later occurrences are opened. Stopping the rule keeps existing labels. Preparing a meeting retrieves up to three earlier, completed notes in that series with links to their source notes, decisions and undone tasks. It does not load a model or change the note.

## Automated checks

Run from the repository root after [setting up the checkout](../BUILD.md). The browser fixtures simulate native commands. These tests skip direct sign-in, real calendars and the ignored Keychain case.

```sh
bunx playwright test tests/calendar.spec.ts tests/calendarJoin.spec.ts --workers=1
(
  cd src-tauri
  TAURI_CONFIG='{"bundle":{"resources":[]}}' CMAKE_POLICY_VERSION_MINIMUM=3.5 \
    cargo test --lib -- calendar:: workspace::personal call_watch::
)
```

On a test Mac, the following **opt-in** check writes, rotates and removes a synthetic credential under a fresh random QA account in the actual login Keychain. It does not exercise a provider.

```sh
(
  cd src-tauri
  TAURI_CONFIG='{"bundle":{"resources":[]}}' CMAKE_POLICY_VERSION_MINIMUM=3.5 \
    cargo test --lib temporary_calendar_credential_can_rotate_and_disconnect -- --ignored
)
```
