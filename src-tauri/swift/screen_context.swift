import CoreGraphics
import CryptoKit
import Foundation
import ImageIO
import ScreenCaptureKit
import Vision

// Advancing the lease is synchronous. A sample still enumerating windows
// when consent changes must never go on to request a new screenshot.
private let screenLease = NSLock()
private var screenEpoch: UInt64 = 0

@_cdecl("ss_screen_invalidate")
public func invalidateScreen() -> UInt64 {
    screenLease.lock()
    defer { screenLease.unlock() }
    screenEpoch &+= 1
    return screenEpoch
}

enum MeetingScreen {
    static func current(_ epoch: UInt64?) -> Bool {
        screenLease.lock()
        defer { screenLease.unlock() }
        return epoch != nil && epoch == screenEpoch && screenEpoch > 0
    }

    static func browser(_ bundle: String) -> Bool {
        ["com.apple.Safari", "com.google.Chrome", "com.microsoft.edgemac", "org.mozilla.firefox",
         "company.thebrowser.Browser", "com.brave.Browser"].contains(bundle)
    }

    static func platform(_ bundle: String, _ title: String) -> String? {
        let label = title.lowercased()
        if ["chat", "lobby", "waiting room", "join a meeting", "pre-join"].contains(where: label.contains) { return nil }
        if bundle == "us.zoom.xos", label.contains("zoom meeting") || label.contains("zoom webinar") {
            return "Zoom"
        }
        if ["com.microsoft.teams", "com.microsoft.teams2"].contains(bundle),
            label.contains("meeting") || label.hasPrefix("call with ") { return "Teams" }
        guard browser(bundle) else { return nil }
        if label.range(of: #"^meet\s*[-–—]\s*\S"#, options: .regularExpression) != nil { return "Meet" }
        // A browser call can be titled with just the scheduled subject.
        // Still require the Teams origin, Leave and call controls in inspect.
        if label.contains("microsoft teams") &&
           (label.contains("meeting") || label.contains("call with ") ||
            (label.contains("| microsoft teams") &&
             !["calendar", "activity", "files", "teams", "calls"].contains(where: { label.hasPrefix($0 + " |") }))) {
            return "Teams"
        }
        if label.contains("zoom meeting") || label.contains("zoom webinar") { return "Zoom" }
        return nil
    }

    static func name(_ raw: String) -> String? {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: #"(?i)\s+\((?:co-?host|host|guest|external|organizer|presenter)\)$"#, with: "", options: .regularExpression)
        guard (2...52).contains(text.count), !["you", "me", "host", "everyone", "participants",
            "meeting", "leave", "share screen", "people", "chat", "reactions", "more", "mute",
            "unmute", "camera", "present now", "stop sharing", "join", "camera off", "audio",
            "raise hand", "recording", "settings", "view", "share", "apps", "controls",
            "search", "invite", "in this call", "add people", "hide", "presenter",
            "organizer", "co-host", "guest", "manage participants", "mute all", "meeting chat",
            "muted", "pinned", "unpin", "pin", "remove pin", "spotlight", "meeting details"]
            .contains(text.lowercased()),
            text.range(of: #"^\p{L}[\p{L}\p{M}.'’-]*(?:\s+\p{L}[\p{L}\p{M}.'’-]*){0,3}$"#, options: .regularExpression) != nil else { return nil }
        return text.precomposedStringWithCanonicalMapping
    }

    static func explicitCue(_ text: String) -> String? {
        for prefix in ["speaking:", "talking:", "active speaker:"] where text.lowercased().hasPrefix(prefix) {
            return name(String(text.dropFirst(prefix.count)))
        }
        if text.lowercased().hasSuffix(" is speaking") { return name(String(text.dropLast(12))) }
        return nil
    }

    static let accessIssue: [String: Any] = [
        "issue": "Screen context suspended. Unlock your Mac and check Screen Recording in System Settings → Privacy & Security.",
        "suspended": true
    ]

    // A new tab may have reused the same window ID. The token includes its
    // title. Also recheck ambiguity after the asynchronous screenshot.
    static func select(tokens: [String], requested: String?, automatic: Bool, share: Bool) -> String? {
        if automatic {
            guard !share, tokens.count == 1, requested == nil || requested == tokens.first else { return nil }
            return tokens.first
        }
        guard let requested, tokens.contains(requested) else { return nil }
        return requested
    }

    static var available: Bool {
        guard CGPreflightScreenCaptureAccess(),
              let info = CGSessionCopyCurrentDictionary() as? [String: Any] else { return false }
        return info["CGSSessionScreenIsLocked"] as? Bool != true && info["kCGSSessionOnConsoleKey"] as? Bool != false
    }

    @available(macOS 14, *)
    struct Target {
        let window: SCWindow
        let token: String
        let label: String
        let platform: String?
        let browser: Bool
        init?(_ w: SCWindow) {
            guard w.isOnScreen, w.windowLayer == 0, w.frame.width >= 300, w.frame.height >= 180,
                let owner = w.owningApplication, owner.processID != getpid(),
                let title = w.title, !title.isEmpty,
                !MeetingScreen.sensitive(title),
                !["com.1password.1password", "com.apple.Passwords", "com.bitwarden.desktop"].contains(owner.bundleIdentifier)
                else { return nil }
            browser = MeetingScreen.browser(owner.bundleIdentifier)
            window = w
            token = SHA256.hash(data: Data("\(owner.processID):\(w.windowID):\(title)".utf8)).map { String(format: "%02x", $0) }.joined()
            platform = MeetingScreen.platform(owner.bundleIdentifier, title)
            label = "\(platform ?? owner.applicationName) · \(title.prefix(95))"
        }
    }

    @available(macOS 14, *)
    static func targets() async throws -> [Target] {
        try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true).windows.compactMap(Target.init)
    }

    struct Line {
        let text: String
        let box: CGRect
    }

    enum Page: Equatable {
        case verified(String)
        case uncertain
        case changed
    }

    // Use only browser chrome and the call toolbar for the initial check.
    // URLs, tab labels and codes never enter evidence or leave this function.
    static func verifyPage(platform: String?, title: String, header: [String], footer: [String],
                           expected: String?) -> Page {
        // Parse visible origins for all surfaces so an explicit HTTP URL or
        // unexpected port cannot masquerade as a hidden Meet address.
        let candidates = header.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { $0.range(of: #"(?i)^(?:[a-z][a-z0-9+.-]*://|(?:[a-z0-9-]+\.)+[a-z]{2,}\b|localhost\b|(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b)"#,
                               options: .regularExpression) != nil }
        guard candidates.count <= 1 else { return .uncertain }
        var address: URLComponents?
        if let raw = candidates.first {
            let schemeShown = raw.lowercased().hasPrefix("http://") || raw.lowercased().hasPrefix("https://")
            guard raw.range(of: #"(?i)^(?:https?://)?(?:(?:[a-z0-9-]+\.)+[a-z]{2,}|localhost|127\.0\.0\.1)(?::[0-9]{1,5})?(?:[/?#][^\s\\]*)?$"#,
                            options: .regularExpression) != nil,
                  !raw.contains("…"), !raw.contains("..."),
                  let parts = URLComponents(string: schemeShown ? raw : "https://" + raw),
                  let host = parts.host, !host.isEmpty,
                  parts.port.map({ (1...65535).contains($0) }) ?? true else { return .uncertain }
            if platform != nil && (parts.scheme?.lowercased() != "https" || parts.port != nil) {
                return .changed
            }
            address = parts
        }
        let host = address?.host?.lowercased()
        // Safari can show only a host for completely different pages with
        // the same title. Do not bind to it, including while resuming.
        let path = address?.percentEncodedPath ?? ""
        let routed = path.contains { $0.isLetter || $0.isNumber }
        let identity: String
        switch platform {
        case "Meet":
            if let host, host != "meet.google.com" { return .changed }
            func code(_ text: String) -> String? {
                guard let match = text.range(of: #"\b[a-z]{3}-[a-z]{4}-[a-z]{3}\b"#, options: .regularExpression) else { return nil }
                return String(text[match])
            }
            let named = code(title.lowercased())
            let shown = footer.compactMap { code($0.lowercased()) }.first
            let route = code(path.lowercased())
            if routed && route != path.trimmingCharacters(in: CharacterSet(charactersIn: "/")).lowercased() {
                return .uncertain
            }
            if let named, (route != nil && route != named) || (shown != nil && shown != named) { return .changed }
            if let route, let shown, route != shown { return .changed }
            // Safari can hide the path. Full-screen Meet displays the same
            // meeting code as the title at the lower left of the call.
            guard let confirmed = route ?? shown, route != nil || shown == named || host != nil else { return .uncertain }
            identity = "Meet/" + confirmed
        case "Teams", "Zoom":
            guard let host else { return .uncertain }
            let teams = platform == "Teams"
            let trusted = teams ? ["teams.microsoft.com", "teams.live.com", "teams.cloud.microsoft"].contains(host)
                                : host == "zoom.us" || host.hasSuffix(".zoom.us")
            guard trusted else { return .changed }
            guard routed, let url = address?.string else { return .uncertain }
            // URL fragments and "mic" in "microsoft.com" are not controls.
            let labels = header.filter { !candidates.contains($0.trimmingCharacters(in: .whitespacesAndNewlines)) }
            let controls = (labels + footer).joined(separator: " ").lowercased()
            let hints = teams ? ["raise", "react", "people", "camera", "mic", "share"] :
                                ["participants", "reactions", "share screen", "mute", "video"]
            guard controls.contains("leave") || controls.contains("end meeting"),
                  hints.filter({ controls.contains($0) }).count >= 2 else { return .uncertain }
            identity = url
        case nil:
            // A developer's explicitly selected local demo can be the root
            // itself. Require a visible slash and port even on loopback.
            let loopback = host == "localhost" || host == "127.0.0.1"
            guard let address, let url = address.string,
                  !loopback || address.port != nil,
                  routed || (loopback && path == "/") else { return .uncertain }
            identity = url
        default:
            return .uncertain
        }
        let key = SHA256.hash(data: Data(identity.utf8)).prefix(16).map { String(format: "%02x", $0) }.joined()
        if let expected, expected != key { return .changed }
        return .verified(key)
    }

    static func sensitive(_ text: String) -> Bool {
        let label = text.lowercased().replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        if ["meeting chat", "in-call messages", "in call messages", "send a message", "direct message",
            "new notification", "type a message", "new message", "private chat", "chat with everyone",
            "message everyone", "chat privately", "private message", "notification center",
            "private browsing", "incognito", "inprivate", "password", "passcode", "verification code",
            "security code", "one-time code", "recovery key", "recovery phrase", "access token",
            "api key", "private key", "secret key", "sign-in code", "credit card", "card number"]
            .contains(where: label.contains) { return true }
        return label.range(of: #"\b(?:otp|pin code|cvv|cvc)\b|\b(?:\d[ -]?){13,19}\b"#, options: .regularExpression) != nil
    }

    struct Call {
        var visible: [String]
        var active: String?
        var cue = "border"
        var presentation: Bool
        var localSharing = false
        var blocked = false
    }

    static func analyze(_ lines: [Line], border: (CGRect) -> Bool) -> Call? {
        let text = lines.map(\.text).joined(separator:" ").lowercased()
        guard !["join now", "ask to join", "waiting for the host", "waiting for others to join",
                "ready to join", "rejoin meeting", "this meeting has ended", "you left the meeting"]
            .contains(where: text.contains) else { return nil }
        // Chat and People in the same row as Leave are toolbar buttons,
        // not an open private panel or a visible roster.
        let controls = lines.filter { ["leave", "end meeting"].contains($0.text.lowercased()) }
        func onToolbar(_ line: Line) -> Bool {
            controls.contains { abs($0.box.midY - line.box.midY) < 0.035 }
        }
        if sensitive(text) || lines.contains(where: {
            $0.box.minX > 0.72 && $0.box.minY > 0.62 && !onToolbar($0)
                && ["chat", "messages", "notifications"].contains($0.text.lowercased())
        }) {
            return Call(visible: [], active: nil, presentation: false, blocked: true)
        }
        // A local sharing banner often sits above a grid of faces. Only the
        // explicitly selected presentation may stand in for the user's share.
        let local = lines.contains { line in
            let label = line.text.lowercased()
            return (line.box.minY > 0.75 || onToolbar(line)) &&
                ["you are presenting", "you're presenting", "you are sharing", "stop sharing"]
                    .contains { label == $0 || label.hasPrefix($0 + " ") }
        }
        let sharing = lines.contains { line in
            line.box.minY > 0.75 && ["is presenting", "you are viewing", "is sharing their screen",
                "is sharing a screen", "is sharing content", "is sharing a window"]
                .contains(where: line.text.lowercased().contains)
        }
        let roster = lines.contains { $0.box.minX > 0.72 && !onToolbar($0) &&
            ($0.text.lowercased().hasPrefix("participants") || $0.text.lowercased() == "people") }
        let pin = ["pinned", "unpin", "remove pin", "spotlight"].contains(where: text.contains)
        var active = Set<String>(), visible = [String](), explicit = Set<String>()
        var occurrences: [String: Int] = [:]
        for line in lines {
            if (sharing || local) && line.box.minX < 0.79 && line.box.minY < 0.82 { continue }
            if let cue = explicitCue(line.text), line.box.height < 0.065 {
                if roster && line.box.minX > 0.72 { continue }
                explicit.insert(cue)
                active.insert(cue)
                continue
            }
            guard line.box.height < 0.05, let label = name(line.text) else { continue }
            occurrences[label.lowercased(), default: 0] += 1
            if roster && line.box.minX > 0.78 {
                visible.append(label)
            } else if !pin && border(line.box) {
                active.insert(label)
                visible.append(label)
            }
        }
        let speaker = active.first.flatMap { candidate -> String? in
            guard active.count == 1, occurrences[candidate.lowercased(), default: 0] <= 1 else { return nil }
            return candidate
        }
        return Call(visible: Array(Set(visible)).sorted(), active: speaker,
                    cue: explicit.isEmpty ? "border" : "label", presentation: sharing && !roster && !local, localSharing: local)
    }

    static func recognize(_ image: CGImage, precise: Bool = false) throws -> [Line] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = precise ? .accurate : .fast
        request.usesLanguageCorrection = false
        request.recognitionLanguages = ["en-US"]
        try VNImageRequestHandler(cgImage: image).perform([request])
        return (request.results ?? []).compactMap { item in
            // Fast Vision can report 0.5 even for perfectly rendered text.
            // Name assignment separately requires repeated, unambiguous
            // speaking indicators corroborated by independent audio turns.
            guard let candidate = item.topCandidates(1).first, candidate.confidence >= 0.5 else { return nil }
            return Line(text: candidate.string, box: item.boundingBox)
        }
    }

    // Vision's normalized origin is bottom left. Inspect the two adjoining tile
    // edges immediately beneath and left of a label, never the face.
    static func bordered(_ image: CGImage, _ box: CGRect, _ platform: String) -> Bool {
        let rect = CGRect(x: box.minX * CGFloat(image.width) - 34,
                          y: (1 - box.maxY) * CGFloat(image.height) - 20,
                          width: box.width * CGFloat(image.width) + 48,
                          height: box.height * CGFloat(image.height) + 46)
        guard let strip = image.cropping(to: rect) else { return false }
        let w = strip.width, h = strip.height
        var pixels = [UInt8](repeating: 0, count: w * h * 4)
        return pixels.withUnsafeMutableBytes { buffer in
            guard let ctx = CGContext(data: buffer.baseAddress, width: w, height: h, bitsPerComponent: 8,
                    bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return false }
            ctx.draw(strip, in: CGRect(x: 0, y: 0, width: w, height: h))
            let p = buffer.bindMemory(to: UInt8.self)
            func edge(_ x: Int, _ y: Int) -> Bool {
                let i = (y * w + x) * 4
                let r = Int(p[i]), g = Int(p[i+1]), b = Int(p[i+2])
                return platform == "Zoom" ? g > 140 && g > b + 45 && g > r + 25 :
                    b > 160 && b > r + 35 && b > g + 18
            }
            let left = (0..<min(w, 34)).contains { x in (0..<h).filter { edge(x,$0) }.count * 5 > h * 3 }
            return left && (max(0,h-26)..<h).contains { y in (0..<w).filter { edge($0,y) }.count * 5 > w * 3 }
        }
    }

    // Hash only the rendered crop. A coarse thumbnail can hide a corrected
    // digit or small private overlay and accidentally authorize a changed JPEG.
    static func digest(_ image: CGImage) -> String? {
        let width = image.width, height = image.height
        guard width > 0, height > 0, width <= 1280, height <= 1200 else { return nil }
        var data = Data(count: width * height * 4)
        let rendered = data.withUnsafeMutableBytes { bytes -> Bool in
            guard let context = CGContext(data: bytes.baseAddress, width: width, height: height, bitsPerComponent: 8,
                bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        guard rendered else { return nil }
        return SHA256.hash(data: data).prefix(16).map { String(format: "%02x", $0) }.joined()
    }

    // Ignore edges belonging to text Vision already read. Blank slides
    // and ordinary headings need no model. Count contrasting edges in a
    // small, transient RGB sample to retain charts, diagrams and demos.
    static func needsVision(_ image: CGImage, lines: [Line]) -> Bool {
        guard lines.count < 22 else { return false }
        let w = 96, h = 64
        var sample = [UInt8](repeating: 0, count: w * h * 4)
        return sample.withUnsafeMutableBytes { bytes -> Bool in
            guard let context = CGContext(data: bytes.baseAddress, width: w, height: h, bitsPerComponent: 8,
                bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            context.interpolationQuality = .medium
            context.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
            for line in lines {
                let rect = line.box.applying(CGAffineTransform(scaleX: CGFloat(w), y: CGFloat(h)))
                context.clear(rect.insetBy(dx: -1, dy: -1).integral)
            }
            let pixels = bytes.bindMemory(to: UInt8.self)
            func edge(_ a: Int, _ b: Int) -> Bool {
                guard pixels[a + 3] > 0 && pixels[b + 3] > 0 else { return false }
                return (0..<3).contains { abs(Int(pixels[a + $0]) - Int(pixels[b + $0])) >= 32 }
            }
            var contrast = 0
            for y in 1..<h {
                for x in 1..<w {
                    let i = 4 * (y * w + x)
                    if edge(i, i - 4) || edge(i, i - w * 4) {
                        contrast += 1
                        if contrast >= 24 { return true }
                    }
                }
            }
            return false
        }
    }

    @available(macOS 14, *)
    static func presentation(_ image: CGImage, previous: String?, vision: Bool,
                             snapshot: Bool = false) throws -> [String: Any] {
        guard let hash = digest(image) else { return [:] }
        var output: [String: Any] = ["hash":hash]
        let eligible = !ProcessInfo.processInfo.isLowPowerModeEnabled &&
            ProcessInfo.processInfo.thermalState.rawValue < ProcessInfo.ThermalState.serious.rawValue
        if !eligible { output["throttled"] = true }
        if hash != previous || snapshot || (vision && eligible) {
            let lines = try recognize(image)
            let visible = lines.map(\.text).joined(separator: " ")
            guard !sensitive(visible) else { return [:] }
            if hash != previous {
                output["text"] = String(visible.prefix(480))
                output["visual"] = needsVision(image, lines: lines)
                return output
            }
            // The snapshot is a single sanitized, unchanged presentation crop.
            // Never encode the enclosing window, controls, title or address.
            let visual = needsVision(image, lines: lines)
            if snapshot, !lines.isEmpty || visual {
                let data = NSMutableData()
                if let destination = CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil) {
                    CGImageDestinationAddImage(destination, image, [kCGImageDestinationLossyCompressionQuality:0.84] as CFDictionary)
                    if CGImageDestinationFinalize(destination), data.length <= 1_500_000 {
                        output["snapshot"] = data.base64EncodedString()
                    }
                }
            }
            guard vision && eligible && visual else { return output }
            // The worker consumes at most 512 px. Resize before JPEG, base64
            // and IPC. Only a previously inspected, unchanged crop is eligible.
            let scale = min(1.0, 512.0 / Double(max(image.width, image.height)))
            let width = max(1, Int(Double(image.width) * scale))
            let height = max(1, Int(Double(image.height) * scale))
            guard let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                    bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return output }
            ctx.interpolationQuality = .medium
            ctx.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
            let data = NSMutableData()
            if let resized = ctx.makeImage(), let destination = CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil) {
                CGImageDestinationAddImage(destination, resized, [kCGImageDestinationLossyCompressionQuality:0.78] as CFDictionary)
                if CGImageDestinationFinalize(destination) { output["crop"] = data.base64EncodedString() }
            }
        }
        return output
    }

    // An additional candidate is ambiguous, not proof that the bound call
    // disappeared. Resume only when that same call is unambiguous again.
    static func selectionIssue(_ tokens: [String], requested: String?, share: Bool) -> [String: Any] {
        if let requested, !tokens.contains(requested) {
            return ["lost": true, "issue": share ? "Shared window changed. Select it again." :
                    "Call window changed. Select the call again."]
        }
        return ["issue": tokens.isEmpty ? "Waiting for a visible call window." : "Choose a call window."]
    }

    // Layout in normalized, top-left coordinates. Vision boxes use a
    // bottom-left origin. Shrink at observed control and participant edges,
    // never expand into the far-right strip or the banner and footer bands.
    static func presentationBounds(_ image: CGImage, platform: String, lines: [Line]) -> CGRect? {
        let width = CGFloat(image.width), height = CGFloat(image.height)
        var top: CGFloat = platform == "Teams" ? 0.23 : 0.21
        var right: CGFloat = platform == "Meet" ? 0.73 : 0.75
        var bottom: CGFloat = 0.84
        for line in lines {
            let text = line.text.lowercased()
            let box = line.box
            if ["leave", "end meeting", "stop sharing"].contains(text) {
                if box.midY >= 0.7 { top = max(top, 1 - box.minY + 0.03) }
                if box.midY <= 0.3 { bottom = min(bottom, 1 - box.maxY - 0.03) }
            }
            if box.minX > 0.55 && (explicitCue(text) != nil || text.hasPrefix("participants")
                || ["people", "chat", "messages", "notifications", "q&a"].contains(text)) {
                right = min(right, box.minX - 0.03)
            }
        }
        let rect = CGRect(x: 0.075 * width, y: top * height, width: (right - 0.075) * width,
                          height: (bottom - top) * height).integral
        guard rect.width >= 240, rect.height >= 120 else { return nil }
        return rect
    }

    @available(macOS 14, *)
    static func inspect(_ image: CGImage, platform: String?, browser: Bool, title: String,
                        request: [String: Any]) throws -> [String: Any] {
        var result: [String: Any] = [:]
        var content = image
        if browser {
            let w = image.width, h = image.height
            let band = min(160, h / 3)
            guard let top = image.cropping(to: CGRect(x: 0, y: 0, width: w, height: band)),
                  let bottom = image.cropping(to: CGRect(x: 0, y: h - band, width: w, height: band))
            else { return ["issue": "Enlarge the browser window to verify the call."] }
            // Fast OCR frequently reads slashes as letters. Use the precise
            // recognizer only on this narrow strip, never relax host matching.
            let header = try recognize(top, precise: true)
            let footer = platform == nil ? [] : try recognize(bottom).map(\.text)
            let page = verifyPage(platform: platform, title: title, header: header.map(\.text),
                                  footer: footer, expected: request["page"] as? String)
            switch page {
            case .verified(let key):
                result["page"] = key
            case .uncertain:
                return ["issue": platform == nil ? "Show the full shared address, including the page path, to continue." :
                        "Show the full browser address and call controls to verify this meeting."]
            case .changed:
                return ["lost": true, "issue": platform == nil ? "Shared tab changed. Select it again." :
                        "Call tab changed. Select the call again."]
            }
            // Keep tabs, address, bookmarks and other browser chrome out of
            // name matching, slide OCR, and all crops sent to local vision.
            let inset = min(112, h / 3)
            guard let body = image.cropping(to: CGRect(x: 0, y: inset, width: w, height: h - inset)) else {
                return ["issue": "Show the browser content to continue."]
            }
            content = body
        }
        let previous = request["previous"] as? String
        let vision = request["vision"] as? Bool == true
        let snapshot = request["snapshot"] as? Bool == true
        if let platform {
            let lines = try recognize(content)
            guard let call = analyze(lines, border: { bordered(content, $0, platform) }) else {
                return ["issue": "Waiting for the call to start."]
            }
            if call.blocked { return ["issue": "Screen context paused while private content is visible."] }
            result["localSharing"] = call.localSharing
            if request["speakers"] as? Bool != false {
                result["visible"] = call.visible
                if let speaker = call.active {
                    result["active"] = speaker
                    result["cue"] = call.cue
                }
            }
            if request["skipPresentation"] as? Bool != true, call.presentation,
               let bounds = presentationBounds(content, platform: platform, lines: lines),
               let crop = content.cropping(to: bounds) {
                result["presentation"] = try presentation(crop, previous: previous, vision: vision, snapshot: snapshot)
            }
        } else if request["share"] as? Bool == true {
            let slide = try presentation(content, previous: previous, vision: vision, snapshot: snapshot)
            guard !slide.isEmpty else { return ["issue": "Shared window analysis paused while private content is visible."] }
            result["presentation"] = slide
        }
        return result
    }

    @available(macOS 14, *)
    static func run(_ request: [String: Any]) async throws -> [String: Any] {
        let op = request["operation"] as? String
        if op == "request" { return ["allowed":CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess()] }
        guard available else { return accessIssue }
        if op == "check" { return ["allowed":true] }
        let share = request["share"] as? Bool == true
        let bundle = request["bundle"] as? String
        let pid = (request["pid"] as? NSNumber)?.int32Value
        func eligible(_ target: Target) -> Bool {
            if share { return target.platform == nil }
            guard target.platform != nil, let owner = target.window.owningApplication else { return false }
            return (bundle == nil || owner.bundleIdentifier == bundle) && (pid == nil || owner.processID == pid)
        }
        let candidates = try await targets().filter(eligible)
        guard available, !Task.isCancelled else { return accessIssue }
        if op == "windows" { return ["windows":candidates.map { ["token":$0.token,"label":$0.label] }] }
        let token = request["token"] as? String
        let automatic = request["automatic"] as? Bool == true
        guard let selected = select(tokens: candidates.map(\.token), requested: token, automatic: automatic, share: share),
              let target = candidates.first(where: { $0.token == selected }) else {
            return selectionIssue(candidates.map(\.token), requested: token, share: share)
        }
        if op == "validate" { return ["valid":true] }
        let epoch = (request["epoch"] as? NSNumber)?.uint64Value
        let configuration = SCStreamConfiguration()
        configuration.width = min(1280,Int(target.window.frame.width))
        configuration.height = min(1200,Int(CGFloat(configuration.width) * target.window.frame.height / target.window.frame.width))
        configuration.showsCursor = false
        configuration.ignoreShadowsSingleWindow = true
        guard op == "sample", current(epoch), !Task.isCancelled else { return accessIssue }
        let before = ProcessInfo.processInfo.systemUptime
        let image = try await SCScreenshotManager.captureImage(contentFilter: SCContentFilter(desktopIndependentWindow: target.window), configuration: configuration)
        let after = ProcessInfo.processInfo.systemUptime
        guard current(epoch), available, !Task.isCancelled else { return accessIssue }
        let updated = try await targets().filter(eligible)
        guard current(epoch), available, !Task.isCancelled else { return accessIssue }
        guard select(tokens: updated.map(\.token), requested: target.token, automatic: automatic, share: share) == target.token else {
            return selectionIssue(updated.map(\.token), requested: target.token, share: share)
        }
        // Drain Vision and JPEG temporaries after every frame, even in a
        // multi-hour call. Never carry an autorelease pool across an await.
        var result = try autoreleasepool {
            try inspect(image, platform: target.platform, browser: target.browser,
                        title: target.window.title ?? "", request: request)
        }
        guard current(epoch), available, !Task.isCancelled else { return accessIssue }
        if result["issue"] == nil {
            result["host"] = (before + after) / 2
            result["latency"] = after - before
            result["token"] = target.token
            result["target"] = target.label
            result["platform"] = target.platform ?? "Presentation"
        }
        return result
    }
}

@_cdecl("ss_screen_call")
public func ssScreenCall(_ raw: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar>? {
    // The Rust sampler thread has no run loop to drain Foundation objects.
    return autoreleasepool { () -> UnsafeMutablePointer<CChar>? in
        guard #available(macOS 14, *),
              let input = try? JSONSerialization.jsonObject(with:Data(String(cString:raw).utf8)) as? [String: Any] else {
            return strdup("{\"issue\":\"Screen context needs macOS 14 or later.\"}")
        }
        let semaphore = DispatchSemaphore(value:0)
        var output = [String: Any]()
        let task = Task.detached(priority:.utility) {
            output = (try? await MeetingScreen.run(input)) ?? ["issue":"Window unavailable. Select it again."]
            semaphore.signal()
        }
        guard semaphore.wait(timeout:.now() + 8) == .success, let data = try? JSONSerialization.data(withJSONObject:output) else {
            task.cancel()
            return strdup("{\"issue\":\"Screen analysis timed out.\"}")
        }
        return strdup(String(decoding:data,as:UTF8.self))
    }
}

// System signals only. No process list or user data crosses the bridge.
@_cdecl("ss_inference_pressure")
public func ssInferencePressure() -> UInt64 {
    var pressure: Int32 = 0
    var length = MemoryLayout<Int32>.size
    guard sysctlbyname("kern.memorystatus_vm_pressure_level", &pressure, &length, nil, 0) == 0,
          pressure == 1 else { return 0 }
    switch ProcessInfo.processInfo.thermalState {
    case .nominal, .fair: break
    default: return 0
    }
    var swap = xsw_usage()
    length = MemoryLayout<xsw_usage>.size
    guard sysctlbyname("vm.swapusage", &swap, &length, nil, 0) == 0 else { return 0 }
    return 1 + UInt64(swap.xsu_used)
}
