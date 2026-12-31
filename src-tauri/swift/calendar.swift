import Foundation
import EventKit

// Reads the person's calendar through EventKit, after they connect it: what's
// coming up, for Home, meeting titles and a reminder to take notes. Events are
// only read, never changed, and nothing leaves this Mac.

private let store = EKEventStore()
private let storeLock = NSLock()

private func response(_ object: Any) -> UnsafeMutablePointer<CChar>? {
    guard let data = try? JSONSerialization.data(withJSONObject: object),
          let text = String(data: data, encoding: .utf8) else { return nil }
    return strdup(text)
}

@_cdecl("ss_calendar_free") public func ssCalendarFree(_ pointer: UnsafeMutablePointer<CChar>?) {
    free(pointer)
}

/// 0 not asked yet, 1 denied or restricted, 2 full access, 3 add-only access.
@_cdecl("ss_calendar_access") public func ssCalendarAccess() -> Int32 {
    let status = EKEventStore.authorizationStatus(for: .event)
    if #available(macOS 14.0, *) {
        switch status {
        case .fullAccess: return 2
        case .writeOnly: return 3
        case .notDetermined: return 0
        default: return 1
        }
    }
    switch status.rawValue {
    case 3: return 2 // .authorized before macOS 14
    case 0: return 0
    default: return 1
    }
}

/// Asks for full access (macOS shows its prompt once). Blocks until the person
/// answers, so call it off the main thread. Returns the same codes as
/// `ss_calendar_access`.
@_cdecl("ss_calendar_request_access") public func ssCalendarRequestAccess() -> Int32 {
    storeLock.lock()
    defer { storeLock.unlock() }
    let done = DispatchSemaphore(value: 0)
    if #available(macOS 14.0, *) {
        store.requestFullAccessToEvents { _, _ in done.signal() }
    } else {
        store.requestAccess(to: .event) { _, _ in done.signal() }
    }
    _ = done.wait(timeout: .now() + 300)
    // A store made before access was granted can keep seeing no calendars.
    if ssCalendarAccess() == 2 { store.reset() }
    return ssCalendarAccess()
}

/// A video-call link in the event, if it has one.
private func joinURL(_ event: EKEvent) -> String? {
    let hosts = ["zoom.us", "meet.google.com", "teams.microsoft.com", "teams.live.com", "teams.cloud.microsoft", "webex.com", "whereby.com", "around.co"]
    var candidates: [String] = []
    if let url = event.url?.absoluteString { candidates.append(url) }
    if let location = event.location { candidates.append(location) }
    if let notes = event.notes { candidates.append(notes) }
    guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return nil }
    for text in candidates {
        let range = NSRange(text.startIndex..., in: text)
        for match in detector.matches(in: text, options: [], range: range) {
            guard let url = match.url, let host = url.host?.lowercased() else { continue }
            guard url.scheme?.lowercased() == "https", url.user == nil, url.password == nil else { continue }
            if host.hasPrefix("teams.") && !(url.path.hasPrefix("/meet/") || url.path.hasPrefix("/l/meetup-join/")) { continue }
            if hosts.contains(where: { host == $0 || host.hasSuffix("." + $0) }) {
                return url.absoluteString
            }
        }
    }
    return nil
}

@_cdecl("ss_calendar_list") public func ssCalendarList() -> UnsafeMutablePointer<CChar>? {
    storeLock.lock()
    defer { storeLock.unlock() }
    return autoreleasepool {
        guard ssCalendarAccess() == 2 else { return nil }
        store.refreshSourcesIfNecessary()
        let primary = store.defaultCalendarForNewEvents?.calendarIdentifier
        return response(store.calendars(for: .event).map { calendar -> [String: Any] in
            var color = "#70816a"
            if let rgb = calendar.cgColor?.converted(to: CGColorSpace(name: CGColorSpace.sRGB)!, intent: .defaultIntent, options: nil)?.components, rgb.count >= 3 {
                color = String(format: "#%02X%02X%02X", Int(rgb[0]*255), Int(rgb[1]*255), Int(rgb[2]*255))
            }
            return ["id": calendar.calendarIdentifier, "name": calendar.title + " · " + calendar.source.title,
                    "primary": calendar.calendarIdentifier == primary,
                    "selected": calendar.calendarIdentifier == primary,
                    "shared": calendar.isSubscribed || !calendar.allowsContentModifications,
                    "color": color]
        })
    }
}

@_cdecl("ss_calendar_events") public func ssCalendarEvents(_ from: Double, _ to: Double, _ ids: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar>? {
    storeLock.lock()
    defer { storeLock.unlock() }
    return autoreleasepool {
        guard ssCalendarAccess() == 2,
              let selected = try? JSONDecoder().decode([String].self, from: Data(String(cString: ids).utf8)),
              !selected.isEmpty else { return nil }
        let calendars = store.calendars(for: .event).filter { selected.contains($0.calendarIdentifier) }
        guard !calendars.isEmpty else { return nil }
        let predicate = store.predicateForEvents(withStart: Date(timeIntervalSince1970: from),
            end: Date(timeIntervalSince1970: to), calendars: calendars)
        let events = store.events(matching: predicate).compactMap { event -> [String: Any]? in
            guard event.status != .canceled, !event.isAllDay, event.availability != .unavailable,
                  !(event.attendees ?? []).contains(where: { $0.isCurrentUser && $0.participantStatus == .declined }) else { return nil }
            let otherPeople = (event.attendees ?? []).filter { !$0.isCurrentUser && $0.participantType != .room && $0.participantType != .resource }
            var entry: [String: Any] = [
                "uid": event.calendarItemExternalIdentifier ?? event.calendarItemIdentifier,
                "title": event.title ?? "",
                "start": event.startDate.timeIntervalSince1970,
                "end": event.endDate.timeIntervalSince1970,
                "calendar_id": event.calendar.calendarIdentifier,
                "attendees": otherPeople.count,
            ]
            if event.hasRecurrenceRules || event.isDetached, let original = event.occurrenceDate {
                entry["original"] = Int(original.timeIntervalSince1970)
            }
            if let url = joinURL(event) { entry["link"] = url }
            return entry
        }
        return response(events)
    }
}

// Meeting actions carry an opaque occurrence fingerprint. The live calendar
// and the main editor must both confirm Join before opening a link.
import UserNotifications

private let teamsCategory = "silkscribe.teams"
private let teamsJoinAction = "silkscribe.join-teams"
private let zoomCategory = "silkscribe.zoom"
private let zoomJoinAction = "silkscribe.join-zoom"
public typealias ReminderCallback = @convention(c) (UnsafePointer<CChar>?, Int32) -> Void

private final class ReminderDelegate: NSObject, UNUserNotificationCenterDelegate {
    var reply: ReminderCallback?

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler completionHandler: @escaping () -> Void) {
        defer { completionHandler() }
        let request = response.notification.request
        let category = request.content.categoryIdentifier
        guard category == teamsCategory || category == zoomCategory else { return }
        let action = category == zoomCategory ? zoomJoinAction : teamsJoinAction
        guard response.actionIdentifier == action || response.actionIdentifier == UNNotificationDefaultActionIdentifier else { return }
        request.identifier.withCString { reply?($0, response.actionIdentifier == action ? 1 : 0) }
    }
}
private let reminders = ReminderDelegate()

@_cdecl("ss_reminders_start") public func ssRemindersStart(_ callback: ReminderCallback) {
    guard Bundle.main.bundleURL.pathExtension == "app" else { return }
    let center = UNUserNotificationCenter.current()
    reminders.reply = callback
    center.delegate = reminders
    let join = UNNotificationAction(identifier: teamsJoinAction, title: "Join Teams meeting",
                                    options: [.foreground, .authenticationRequired])
    let category = UNNotificationCategory(identifier: teamsCategory, actions: [join],
                                          intentIdentifiers: [], options: [])
    let zoom = UNNotificationAction(identifier: zoomJoinAction, title: "Join Zoom meeting",
                                        options: [.foreground, .authenticationRequired])
    center.setNotificationCategories([category, UNNotificationCategory(identifier: zoomCategory, actions: [zoom],
                                                                       intentIdentifiers: [], options: [])])
}

// These synchronous bridge calls only run on background threads.
@_cdecl("ss_reminders_access") public func ssRemindersAccess(_ request: Int32) -> Int32 {
    guard Bundle.main.bundleURL.pathExtension == "app", !Thread.isMainThread else { return -1 }
    let center = UNUserNotificationCenter.current()
    let done = DispatchSemaphore(value: 0)
    var result: Int32 = -1
    center.getNotificationSettings { settings in
        if settings.authorizationStatus == .notDetermined && request != 0 {
            center.requestAuthorization(options: [.alert]) { ok, error in
                result = error == nil ? (ok ? 2 : 1) : -1
                done.signal()
            }
            return
        }
        switch settings.authorizationStatus {
        case .notDetermined: result = 0
        case .authorized: result = settings.alertSetting == .enabled ? 2 : 1
        default: result = 1
        }
        done.signal()
    }
    return done.wait(timeout: .now() + (request == 0 ? 2 : 120)) == .success ? result : -1
}

@_cdecl("ss_meeting_alert") public func ssMeetingAlert(_ key: UnsafePointer<CChar>, _ title: UnsafePointer<CChar>,
                                                  _ start: Double, _ end: Double, _ zoom: Int32) -> Int32 {
    guard Bundle.main.bundleURL.pathExtension == "app", !Thread.isMainThread else { return 0 }
    let content = UNMutableNotificationContent()
    content.title = String(cString: title)
    let clock = DateFormatter()
    clock.timeStyle = .short
    content.body = clock.string(from: Date(timeIntervalSince1970: start)) + " – " +
        clock.string(from: Date(timeIntervalSince1970: end)) + (zoom == 1 ? " · Zoom" : " · Microsoft Teams")
    content.categoryIdentifier = zoom == 1 ? zoomCategory : teamsCategory
    let request = UNNotificationRequest(identifier: String(cString: key), content: content, trigger: nil)
    let done = DispatchSemaphore(value: 0)
    var accepted = false
    UNUserNotificationCenter.current().add(request) { error in
        accepted = error == nil
        done.signal()
    }
    return done.wait(timeout: .now() + 2) == .success && accepted ? 1 : 0
}
