import CoreGraphics
import CryptoKit
import Foundation
import ImageIO
import ScreenCaptureKit
import Vision

// Screen capture never falls back to a display or to a different browser tab.
// The selection token binds the exact title too, since tab switches reuse a window ID.
enum MeetingScreen {
    static func platform(_ bundle: String, _ title: String) -> String? {
        let label = title.lowercased()
        if ["chat", "lobby", "waiting room", "join a meeting", "pre-join"].contains(where: label.contains) { return nil }
        if bundle == "us.zoom.xos", label.contains("zoom meeting") || label.contains("zoom webinar") {
            return "Zoom"
        }
        if ["com.microsoft.teams", "com.microsoft.teams2"].contains(bundle),
            label.contains("meeting") || label.hasPrefix("call with ") { return "Teams" }
        if ["com.apple.Safari", "com.google.Chrome", "com.microsoft.edgemac", "org.mozilla.firefox",
            "company.thebrowser.Browser", "com.brave.Browser"].contains(bundle),
            label.range(of: #"^meet\s*[-–—]\s*\S"#, options: .regularExpression) != nil { return "Meet" }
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
            "organizer", "co-host", "guest", "manage participants", "mute all", "meeting chat"]
            .contains(text.lowercased()),
            text.range(of: #"^\p{L}[\p{L}\p{M}.'’-]*(?:\s+\p{L}[\p{L}\p{M}.'’-]*){0,3}$"#, options: .regularExpression) != nil else { return nil }
        return text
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
        init?(_ w: SCWindow) {
            guard w.isOnScreen, w.windowLayer == 0, w.frame.width >= 300, w.frame.height >= 180,
                let owner = w.owningApplication, owner.processID != getpid(),
                let title = w.title, !title.isEmpty else { return nil }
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

    struct Call {
        var visible: [String]
        var active: String?
        var presentation: Bool
    }

    // Separate layout interpretation from acquisition so it can be exercised
    // with fictional labels and borders, without screen access or call data.
    static func analyze(_ lines: [Line], border: (CGRect) -> Bool) -> Call? {
        let text = lines.map(\.text).joined(separator:" ").lowercased()
        guard !["join now", "ask to join", "waiting for the host", "waiting for others to join",
                "ready to join", "rejoin meeting", "this meeting has ended", "you left the meeting"]
            .contains(where: text.contains) else { return nil }
        let sharing = ["is presenting", "you are viewing", "is sharing their screen",
                       "is sharing a screen", "is sharing content", "is sharing a window",
                       "you are presenting", "you are sharing your screen"].contains(where: text.contains)
        let privatePanel = ["meeting chat", "in-call messages", "send a message", "direct message",
                            "new notification", "type a message", "new message"].contains(where: text.contains)
        // Messages can contain arbitrary speaking labels. Do not store names
        // or presentation text from a frame with a private overlay.
        if privatePanel { return Call(visible: [], active: nil, presentation: false) }
        let roster = lines.contains { $0.box.minX > 0.72 &&
            ($0.text.lowercased().hasPrefix("participants") || $0.text.lowercased() == "people") }
        var active = Set<String>(), visible = [String]()
        for line in lines {
            if sharing && line.box.minX < 0.79 && line.box.minY < 0.82 { continue }
            if let cue = explicitCue(line.text) {
                active.insert(cue)
                continue
            }
            guard line.box.height < 0.05, let label = name(line.text) else { continue }
            if roster && line.box.minX > 0.78 {
                visible.append(label)
            } else if border(line.box) {
                active.insert(label)
                visible.append(label)
            }
        }
        let speaker = active.first.flatMap { candidate -> String? in
            guard active.count == 1,
                  visible.filter({ $0.caseInsensitiveCompare(candidate) == .orderedSame }).count <= 1
            else { return nil }
            return candidate
        }
        return Call(visible: Array(Set(visible)).sorted(), active: speaker, presentation: sharing && !roster)
    }

    static func recognize(_ image: CGImage) throws -> [Line] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .fast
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

    static func digest(_ image: CGImage) -> String {
        var pixels = [UInt8](repeating: 0, count: 32 * 24)
        pixels.withUnsafeMutableBytes { bytes in
            let ctx = CGContext(data: bytes.baseAddress, width: 32, height: 24, bitsPerComponent: 8, bytesPerRow: 32,
                                space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
            ctx?.interpolationQuality = .medium
            ctx?.draw(image, in: CGRect(x: 0, y: 0, width: 32, height: 24))
        }
        return SHA256.hash(data: Data(pixels.map { $0 / 16 })).prefix(12).map { String(format:"%02x", $0) }.joined()
    }

    @available(macOS 14, *)
    static func presentation(_ image: CGImage, previous: String?, vision: Bool) throws -> [String: Any] {
        let hash = digest(image)
        var output: [String: Any] = ["hash":hash]
        let eligible = !ProcessInfo.processInfo.isLowPowerModeEnabled &&
            ProcessInfo.processInfo.thermalState.rawValue < ProcessInfo.ThermalState.serious.rawValue
        if !eligible { output["throttled"] = true }
        if hash != previous {
            let lines = try recognize(image)
            if lines.contains(where: { $0.text.range(of: #"(?i)(meeting chat|new notification|direct message|send a message|in-call messages|type a message|new message)"#, options: .regularExpression) != nil }) {
                return [:]
            }
            output["text"] = String(lines.map(\.text).joined(separator:" ").prefix(480))
            output["visual"] = lines.count < 22
        } else if vision, eligible {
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

    @available(macOS 14, *)
    static func run(_ request: [String: Any]) async throws -> [String: Any] {
        let op = request["operation"] as? String
        if op == "request" { return ["allowed":CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess()] }
        guard available else { return accessIssue }
        if op == "check" { return ["allowed":true] }
        let share = request["share"] as? Bool == true
        let candidates = try await targets().filter { share ? $0.platform == nil : $0.platform != nil }
        guard available, !Task.isCancelled else { return accessIssue }
        if op == "windows" { return ["windows":candidates.map { ["token":$0.token,"label":$0.label] }] }
        let token = request["token"] as? String
        let automatic = request["automatic"] as? Bool == true
        guard let selected = select(tokens: candidates.map(\.token), requested: token, automatic: automatic, share: share),
              let target = candidates.first(where: { $0.token == selected }) else {
            return ["issue":share ? "Select your shared window." : "Choose a call window."]
        }
        if op == "validate" { return ["valid":true] }
        let configuration = SCStreamConfiguration()
        configuration.width = min(1280,Int(target.window.frame.width))
        configuration.height = min(1200,Int(CGFloat(configuration.width) * target.window.frame.height / target.window.frame.width))
        configuration.showsCursor = false
        configuration.ignoreShadowsSingleWindow = true
        let image = try await SCScreenshotManager.captureImage(contentFilter: SCContentFilter(desktopIndependentWindow: target.window), configuration: configuration)
        guard available, !Task.isCancelled else { return accessIssue }
        let updated = try await targets().filter { share ? $0.platform == nil : $0.platform != nil }
        guard available, !Task.isCancelled else { return accessIssue }
        guard select(tokens: updated.map(\.token), requested: target.token, automatic: automatic, share: share) == target.token else {
            return ["issue":"Window changed. Select it again."]
        }
        var result: [String: Any] = ["token":target.token, "target":target.label, "platform":target.platform ?? "Presentation"]
        let previous = request["previous"] as? String
        let vision = request["vision"] as? Bool == true
        if share {
            result["presentation"] = try presentation(image, previous:previous, vision:vision)
        } else if let platform = target.platform {
            let lines = try recognize(image)
            guard let call = analyze(lines, border: { bordered(image, $0, platform) }) else {
                return ["issue":"Waiting for the call to start."]
            }
            result["visible"] = call.visible
            if let speaker = call.active { result["active"] = speaker }
            if request["skipPresentation"] as? Bool != true, call.presentation,
               let crop = image.cropping(to: CGRect(x:0.075 * CGFloat(image.width), y:0.21 * CGFloat(image.height),
                                                  width:0.68 * CGFloat(image.width), height:0.63 * CGFloat(image.height))) {
                result["presentation"] = try presentation(crop, previous:previous, vision:vision)
            }
        }
        return available && !Task.isCancelled ? result : accessIssue
    }
}

@_cdecl("ss_screen_call")
public func ssScreenCall(_ raw: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar>? {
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
