import AppKit
import ApplicationServices
import Carbon.HIToolbox

// Separate from the nearby-text bridge. There is no full-value, selection
// content, clipboard content or web-accessibility fallback in this file.
private func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else { return nil }
    return value
}

private func reference(_ element: AXUIElement, _ name: String) -> AXUIElement? {
    guard let value = attribute(element, name), CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return (value as! AXUIElement)
}

final class Target {
    private let originalRange: CFRange?
    private static func selection(_ field:AXUIElement) -> CFRange? {
        guard !IsSecureEventInputEnabled(),
              (attribute(field,kAXSubroleAttribute) as? String) != kAXSecureTextFieldSubrole as String,
              let value=attribute(field,kAXSelectedTextRangeAttribute),
              CFGetTypeID(value)==AXValueGetTypeID() else {return nil}
        var range=CFRange()
        guard AXValueGetValue(value as! AXValue,.cfRange,&range), range.location>=0,range.length==0 else {return nil}
        return range
    }
    func canInsertReview() -> Bool {
        guard let before=originalRange, matches(), let now=Self.selection(field),
              before.location==now.location else {return false}
        var writable=DarwinBoolean(false)
        return AXUIElementIsAttributeSettable(field,kAXSelectedTextAttribute as CFString,&writable) == .success && writable.boolValue
    }
    func insertReview(_ text:String) -> Bool {
        canInsertReview() && AXUIElementSetAttributeValue(field,kAXSelectedTextAttribute as CFString,text as CFString) == .success
    }
    let pid: pid_t
    let window: AXUIElement
    let field: AXUIElement

    init?() {
        guard AXIsProcessTrusted(), let app = NSWorkspace.shared.frontmostApplication else { return nil }
        let pid = app.processIdentifier
        let process = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(process, 0.035)
        guard let field = reference(process, kAXFocusedUIElementAttribute),
              let window = reference(process, kAXFocusedWindowAttribute) else { return nil }
        AXUIElementSetMessagingTimeout(field, 0.035)
        self.originalRange=Self.selection(field)
        self.pid = pid
        self.field = field
        self.window = window
    }

    func matches() -> Bool {
        guard let now = Target() else { return false }
        return now.pid == pid && CFEqual(now.window, window) && CFEqual(now.field, field)
    }

    // Metadata only. Only empty native text areas qualify for observation.
    // Password controls are AXTextFields. Rich web editors, terminals and
    // multi-selection controls do not qualify.
    func geometry() -> (count: Int, range: NSRange)? {
        guard !IsSecureEventInputEnabled(), matches(),
              let role = attribute(field, kAXRoleAttribute) as? String, role == kAXTextAreaRole as String,
              (attribute(field, kAXSubroleAttribute) as? String) != kAXSecureTextFieldSubrole as String,
              let count = attribute(field, kAXNumberOfCharactersAttribute) as? Int,
              (0...2048).contains(count),
              let value = attribute(field, kAXSelectedTextRangeAttribute),
              CFGetTypeID(value) == AXValueGetTypeID() else { return nil }
        if let ranges = attribute(field, kAXSelectedTextRangesAttribute) as? [Any], ranges.count != 1 { return nil }
        var range = CFRange()
        guard AXValueGetValue(value as! AXValue, .cfRange, &range),
              range.location >= 0, range.location <= count, range.length >= 0, range.length <= count - range.location else { return nil }
        return (count, NSRange(location: range.location, length: range.length))
    }

    func read(_ range: NSRange) -> String? {
        guard !IsSecureEventInputEnabled(), matches() else { return nil }
        var query = CFRange(location: range.location, length: range.length)
        var output: CFTypeRef?
        guard let parameter = AXValueCreate(.cfRange, &query),
              AXUIElementCopyParameterizedAttributeValue(field, kAXStringForRangeParameterizedAttribute as CFString, parameter, &output) == .success,
              let result = output as? String, result.utf16.count == range.length else { return nil }
        return result
    }
}

@_cdecl("ss_edit_focus") public func editFocus() -> UnsafeMutableRawPointer? {
    autoreleasepool {
        guard let target = Target() else { return nil }
        return Unmanaged.passRetained(target).toOpaque()
    }
}

@_cdecl("ss_edit_release") public func editRelease(_ field: UnsafeMutableRawPointer) {
    Unmanaged<Target>.fromOpaque(field).release()
}

@_cdecl("ss_edit_same") public func editSame(_ field: UnsafeMutableRawPointer) -> Bool {
    autoreleasepool { Unmanaged<Target>.fromOpaque(field).takeUnretainedValue().matches() }
}

@_cdecl("ss_edit_empty") public func editEmpty(_ field: UnsafeMutableRawPointer, _ bundle: UnsafePointer<CChar>) -> Bool {
    autoreleasepool {
        let target = Unmanaged<Target>.fromOpaque(field).takeUnretainedValue()
        guard NSWorkspace.shared.frontmostApplication?.bundleIdentifier == String(cString: bundle),
              let geometry = target.geometry() else { return false }
        return geometry.count == 0 && geometry.range == NSRange(location: 0, length: 0)
    }
}

// The observer lives on this operation's worker run loop. Even a transient
// focus change or an editor closing invalidates the whole operation.
private final class Changes {
    let field: AXUIElement
    init(_ field: AXUIElement) { self.field = field }
    var stopped = false
    var changed = false
}

private func event(_ observer: AXObserver, _ element: AXUIElement, _ name: CFString, _ context: UnsafeMutableRawPointer?) {
    guard let context else { return }
    let changes = Unmanaged<Changes>.fromOpaque(context).takeUnretainedValue()
    if name as String == kAXValueChangedNotification as String {
        changes.changed = true
    } else if name as String == kAXFocusedUIElementChangedNotification as String,
              CFEqual(element, changes.field) {
        // TextEdit can announce the already-focused field again on paste.
        // A notification for any other element still cancels immediately.
        return
    } else {
        changes.stopped = true
    }
}

public typealias EditCancelled = @convention(c) (UInt64) -> Bool

@_cdecl("ss_edit_observe") public func observeEdit(_ field: UnsafeMutableRawPointer, _ text: UnsafePointer<CChar>, _ generation: UInt64, _ cancelled: EditCancelled) -> UnsafeMutablePointer<CChar>? {
    autoreleasepool {
        let target = Unmanaged<Target>.fromOpaque(field).takeUnretainedValue()
        let expected = String(cString: text)
        let stopped = { cancelled(generation) }
        guard let result = observe(target, expected, stopped) else { return nil }
        return strdup(result)
    }
}

// Isolated for synthetic tests. Read at most one inserted UTF-16 unit and
// only if the prior caret explains the entire length change. Never speculate
// about a partial grapheme, a bulk edit, or an insertion outside our text.
func spellingChange(_ current: String, caret: NSRange, count: Int, next: NSRange,
                    read: (NSRange) -> String?) -> String? {
    let length = current.utf16.count
    guard (0...2048).contains(count), (0...length).contains(caret.location),
          (0...(length - caret.location)).contains(caret.length), next.length == 0,
          (0...count).contains(next.location) else { return nil }
    let delta = count - length
    let inserted = delta + caret.length
    let end = next.location
    let changed: NSRange
    if inserted == 1 && end == caret.location + 1 && caret.location < length {
        changed = caret
    } else if delta == -1 && caret.length == 0 && end + 1 == caret.location {
        changed = NSRange(location: end, length: 1)
    } else if inserted == 0 && caret.length > 0 && end == caret.location {
        changed = caret
    } else { return nil }
    func isBoundary(_ position: Int) -> Bool {
        position == length || current.indices.contains { $0.utf16Offset(in: current) == position }
    }
    guard isBoundary(changed.location), isBoundary(NSMaxRange(changed)),
          let range = Range(changed, in: current) else { return nil }
    var replacement = ""
    if inserted == 1 {
        guard let character = read(NSRange(location: caret.location, length: 1)),
              character.utf16.count == 1, !character.contains("\u{FFFD}"),
              !character.contains("\0") else { return nil }
        replacement = character
    }
    return current.replacingCharacters(in: range, with: replacement)
}

private func observe(_ target: Target, _ expected: String, _ stopped: () -> Bool) -> String? {
    var observer: AXObserver?
    guard !stopped(), !IsSecureEventInputEnabled(), target.matches(),
          AXObserverCreate(target.pid, event, &observer) == .success, let observer else { return nil }
    let changes = Changes(target.field)
    let context = Unmanaged.passUnretained(changes).toOpaque()
    let application = AXUIElementCreateApplication(target.pid)
    let source = AXObserverGetRunLoopSource(observer)
    CFRunLoopAddSource(CFRunLoopGetCurrent(), source, .defaultMode)
    defer {
        CFRunLoopRemoveSource(CFRunLoopGetCurrent(), source, .defaultMode)
        withExtendedLifetime((changes, observer)) {}
    }
    for (element, name) in [
        (application, kAXApplicationDeactivatedNotification),
        (application, kAXFocusedWindowChangedNotification),
        (application, kAXFocusedUIElementChangedNotification),
        (target.field, kAXValueChangedNotification),
    ] {
        guard AXObserverAddNotification(observer, element, name as CFString, context) == .success else { return nil }
    }

    let started = ProcessInfo.processInfo.systemUptime
    let expectedLength = expected.utf16.count
    var caret = NSRange(location: expectedLength, length: 0)
    // TextEdit updates the count and selection separately during paste.
    // Track focus changes immediately, then let the AX snapshot settle
    // before checking the exact insertion. Do not read any text meanwhile.
    CFRunLoopRunInMode(.defaultMode, 0.12, false)
    // Paste success only means dispatch. Never read beyond the exact range of
    // the expected delivery, including a configured trailing space.
    while true {
        guard !stopped(), !changes.stopped, let geometry = target.geometry() else { return nil }
        if geometry.count == expectedLength && geometry.range == caret {
            guard !stopped(), let actual = target.read(NSRange(location: 0, length: expectedLength)),
                  actual.utf16.elementsEqual(expected.utf16) else { return nil }
            break
        }
        if ProcessInfo.processInfo.systemUptime - started > 0.65 { return nil }
        CFRunLoopRunInMode(.defaultMode, 0.04, false)
    }

    var current = expected
    var lastChange: TimeInterval?
    // A normal clipboard restore can change the count just after dispatch.
    // Wait for it before accepting edits, never inspect clipboard contents.
    let initialBoard = NSPasteboard.general.changeCount
    var board = initialBoard
    changes.changed = false
    while ProcessInfo.processInfo.systemUptime - started < 10 {
        CFRunLoopRunInMode(.defaultMode, 0.075, false)
        let now = ProcessInfo.processInfo.systemUptime
        guard !stopped(), !changes.stopped, let geometry = target.geometry() else { return nil }
        let count = NSPasteboard.general.changeCount
        if board != count {
            guard (0.9...1.25).contains(now - started), lastChange == nil,
                  !changes.changed, board == initialBoard else { return nil }
            board = count
        }
        if changes.changed {
            changes.changed = false
            guard geometry.range.length == 0 else { return nil }
            let delta = geometry.count - current.utf16.count
            if delta == 0 && geometry.range == caret && lastChange == nil { continue }
            guard let updated = spellingChange(current, caret: caret, count: geometry.count,
                next: geometry.range, read: { stopped() ? nil : target.read($0) }) else { return nil }
            current = updated
            lastChange = now
        } else if geometry.count != current.utf16.count { return nil }
        caret = geometry.range
        if let lastChange, now - lastChange >= 1.25 {
            // Only the confirmed edited passage is eligible. Any discontinuity
            // invalidates it, including a re-used editor or a concurrent edit.
            guard current != expected, !stopped(), !changes.stopped,
                  let exact = target.read(NSRange(location: 0, length: current.utf16.count)),
                  exact.utf16.elementsEqual(current.utf16), target.matches() else { return nil }
            return current
        }
    }
    return nil
}
