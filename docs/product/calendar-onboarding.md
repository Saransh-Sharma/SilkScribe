# Bring your next meeting to Home

An invitation can open the same page before, during and after the call. Write down a question in the morning, join from the agenda and keep the answer with your notes. Connect only the calendars you want. No SilkScribe account is required.

[First meeting](./silkscribe-meeting-experience.md) · [Test locally](./local-testing.md) · [Provider configuration](../calendar-release.md)

## Choose a path on first launch

- **You have a call now.** Choose **Start a private note**. This shortcut opens a note immediately. Use the invitation you already have to join the actual call. You can set up recording or a calendar later.
- **You have a few minutes.** Choose **Get started**. Select a source below, review what it offers, choose calendars and reminders, then check the next event in **Coming up**. The example agenda on the welcome screen uses fictional meetings.
- **You prefer to keep a manual schedule.** Choose **Open Home** to skip calendar setup and reminders. Start from Home with a blank note or existing audio. Come back through **Calendars** on Home or **Settings → Meetings & notes** whenever you like.
- **You only need dictation today.** Choose **Open Home → Voice typing → Finish setup**. The voice shortcut has its own setup.

## Join a Teams meeting from a notification

Choose **Allow notifications** on the reminders screen or under **Settings → Meetings & notes**. Confirm the Mac prompt. Leave reminders enabled and SilkScribe running. About a minute before a meeting with a supported Teams link, expand the notification and choose **Join Teams meeting**. The notification body opens the app. The Join action opens the matching note, checks that the invitation is still current and opens the link without starting a recording.

Choose whether to show titles. With titles hidden, the alert shows only generic text, time and provider. If you declined notifications, use **Open Notifications** in reminder settings. An in-app prompt remains available when Mac alerts are unavailable. If the event was moved or its link changed, review it on Home before joining.

## Choose how to bring in events

| Source                | Setup                                                                                                                                                                             | When the schedule changes                                                                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Calendars on this Mac | Allow macOS calendar access, then select individual calendars. macOS may call this Full Access. SilkScribe reads the calendars you select.                                        | Refresh the source after the Mac receives changes.                                                                                                                |
| Google                | Choose the Google connection in a configured build. Sign in through the system browser, review the requested calendar access and return to SilkScribe.                            | Use Refresh now for recent changes or Reconnect after access expires.                                                                                             |
| Microsoft             | Choose Microsoft and authorize the calendar read request. A work account may require administrator approval.                                                                      | A revoked account can be reconnected without deleting your notes.                                                                                                 |
| Calendar file         | Choose **Import or subscribe** and select an iCalendar `.ics` file. Review the preview before accepting it. The parser limits file size to 4 MiB and bounds recurrence expansion. | An imported file is a snapshot. Use **Reimport** with a new export.                                                                                               |
| Subscription          | Enter an HTTPS or webcal address. A private link can grant access to anyone who knows it. Keep it out of screenshots and support logs.                                            | Refresh the feed or replace a rotated address. The importer requires a public destination, upgrades webcal to HTTPS and rejects redirects and embedded usernames. |

Direct Google and Microsoft connections require desktop OAuth clients in the build. If a connection says **Unavailable in this build**, use a Mac calendar or a file instead. Full Mac calendar integration requires a compatible desktop build. A successful file import does not test provider sign-in.

## From invitation to meeting

1. Choose what appears on the agenda. Timed events with guests or a meeting link qualify automatically. **Include solo events** adds timed personal appointments. All-day events stay out of normal meeting prompts.
2. Choose whether to see reminders and whether they show titles. You can mute reminders without removing the source. Avoid displaying sensitive titles on a shared screen.
3. Open a meeting to add private questions. **Join** opens its validated link and brings up the prepared note. If there is no usable link, you can still take notes. Joining does not authorize recording.
4. If several calls overlap, choose the right occurrence. A new occurrence of a recurring call gets its own page. Use recurring folder rules to keep the series together. A guest count is not evidence of attendance or speaker identity.
5. After a reschedule, refresh before joining. Check the time and URL. Editing a meeting's personal date changes its place in the library without editing the provider's event.

## Fix a connection

| Symptom                             | What to check                                                                                                                                                                                                   |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The agenda is empty                 | Check selected calendars, paused connections, the last successful refresh and the solo-event preference. Try a timed test invitation with a guest or a supported link.                                          |
| macOS granted write-only access     | In **System Settings → Privacy & Security → Calendars**, grant Full Access if you want this connection. Return and choose **Check again**.                                                                      |
| The browser was closed or timed out | Retry from SilkScribe to get a fresh sign-in request. Check the account and requested permissions in the browser.                                                                                               |
| The same invitation appears twice   | Compare the source, occurrence time and calendar selection. Independently created events can have distinct IDs even with identical titles. Deselect an unwanted duplicate calendar if appropriate.              |
| The wrong call would open           | Stop and refresh the active source. An old file can be out of date. SilkScribe rechecks the occurrence and link before opening it.                                                                              |
| One account stops refreshing        | Check that source's status, connectivity and Keychain access. Reconnect the affected account. Other sources and authored notes remain independent.                                                              |
| You no longer want a connection     | **Pause** temporarily or choose **Disconnect** to remove its credentials and cached events from this Mac. Your notes and independently connected copies stay. Revoke provider-side access separately if needed. |

## How the local agenda works

[Native calendar code](../../src-tauri/src/calendar.rs) shares normalized events between Home, reminders and recording setup. The working window spans seven days back and 30 days ahead. The [store](../../src-tauri/src/calendar/store.rs) keeps confirmed sources and bounded event data in `calendar-v1.json`. Matching occurrences collapse into one entry. An enabled direct source can supersede a stale file copy. Current-meeting matching looks up to five minutes ahead and abstains when more than one event qualifies.

[Provider sign-in](../../src-tauri/src/calendar/providers.rs) uses an authorization code, PKCE, state validation and a temporary loopback listener. Google requests calendar list and event read scopes. Microsoft requests offline access and `Calendars.ReadBasic`. The Mac Keychain holds refresh credentials and private feed addresses. The [React flow](../../src/components/workspace/CalendarFlow.tsx) displays connection state. A calendar refresh needs no language model.

For a release test, exercise consent, decline, cancellation, revocation and reconnection with authorized test accounts. Import the same recurring invitation through two sources, move one occurrence across a daylight-saving change, test a stale reminder and remove one source. Check the prepared note, active URL, reminder count and remaining source. See the [manual checklist](./manual-end-to-end-checklist.md).
