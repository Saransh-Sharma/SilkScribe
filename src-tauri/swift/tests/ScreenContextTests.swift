// Run without Screen Recording access or real meeting windows.
// xcrun swiftc -parse-as-library -swift-version 5 src-tauri/swift/screen_context.swift src-tauri/swift/tests/ScreenContextTests.swift -o .build/screen-tests && .build/screen-tests
import Foundation
import CoreGraphics
import CoreText
import ImageIO

@main
struct ScreenContextTests {
    typealias Screen = MeetingScreen

    static func line(_ text: String, x: CGFloat = 0.25, y: CGFloat = 0.3) -> Screen.Line {
        Screen.Line(text: text, box: CGRect(x: x, y: y, width: 0.2, height: 0.04))
    }

    // Draw only a tile's edges. Vision places its name 25 px inside the
    // left edge, 13 px above the bottom, in bottom-left normalized units.
    static func syntheticTile(_ platform: String, bottom: Bool = true) -> CGImage {
        let context = CGContext(data: nil, width: 400, height: 300, bitsPerComponent: 8,
            bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        context.setFillColor(platform == "Zoom" ? CGColor(red: 0, green: 0.85, blue: 0.3, alpha: 1)
                                                : CGColor(red: 0.2, green: 0.5, blue: 0.95, alpha: 1))
        context.fill(CGRect(x: 75, y: 77, width: 4, height: 160))
        if bottom { context.fill(CGRect(x: 75, y: 77, width: 220, height: 4)) }
        return context.makeImage()!
    }

    static func renderedText(_ lines: [String]) -> CGImage {
        let context = CGContext(data: nil, width: 1024, height: 576, bitsPerComponent: 8,
            bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        context.setFillColor(gray: 1, alpha: 1)
        context.fill(CGRect(x: 0,y: 0,width: 1024,height: 576))
        context.setFillColor(gray: 0, alpha: 1)
        let attributes: [NSAttributedString.Key:Any] = [
            NSAttributedString.Key(kCTFontAttributeName as String): CTFontCreateWithName("Helvetica" as CFString, 26, nil)]
        for (i, line) in lines.enumerated() {
            let input = NSAttributedString(string: line, attributes: attributes)
            context.textPosition = CGPoint(x: 30, y: 508 - i * 160)
            CTLineDraw(CTLineCreateWithAttributedString(input),context)
        }
        return context.makeImage()!
    }

    // Entire synthetic call surfaces go through the same Apple Vision, crop
    // and layout pipeline used by the ScreenCaptureKit bridge. No window,
    // recording permission, network connection or image files are needed.
    static func surface(_ labels: [(String, Int, Int)], border: String? = nil) -> CGImage {
        let ctx = CGContext(data: nil, width: 1140, height: 760, bitsPerComponent: 8,
            bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        ctx.setFillColor(gray: 1, alpha: 1)
        ctx.fill(CGRect(x: 0, y: 0, width: 1140, height: 760))
        if let platform = border {
            ctx.setStrokeColor(platform == "Zoom" ? CGColor(red: 0, green: 0.8, blue: 0.3, alpha: 1)
                                                  : CGColor(red: 0.26, green: 0.52, blue: 1, alpha: 1))
            ctx.setLineWidth(4)
            ctx.stroke(CGRect(x: 45, y: 185, width: 420, height: 260))
        }
        ctx.setFillColor(gray: 0, alpha: 1)
        let attributes = [NSAttributedString.Key(kCTFontAttributeName as String):
                          CTFontCreateWithName("Helvetica" as CFString, 23, nil)]
        for (text, x, y) in labels {
            ctx.textPosition = CGPoint(x: x, y: y)
            let label = NSAttributedString(string: text, attributes: attributes)
            CTLineDraw(CTLineCreateWithAttributedString(label), ctx)
        }
        return ctx.makeImage()!
    }

    @available(macOS 14, *)
    static func renderedLayouts() throws {
        let layouts = [
            ("Zoom", "Zoom Meeting", "", "You are viewing Anil's screen"),
            ("Teams", "Meeting with Anil", "", "Anil is sharing content"),
            ("Meet", "Meet - abc-defg-hij", "meet.google.com/abc-defg-hij", "Anil is presenting"),
            ("Teams", "Design review | Microsoft Teams", "teams.microsoft.com/v2", "Anil is sharing content"),
            ("Zoom", "Zoom Meeting", "app.zoom.us/wc/987654", "You are viewing Anil's screen")
        ]
        for (platform, title, address, sharing) in layouts {
            var chrome = address.isEmpty ? [] : [(address, 140, 685)]
            if !address.isEmpty { precondition(Screen.platform("com.google.Chrome", title) == platform) }
            switch platform {
            case "Teams":
                let y = address.isEmpty ? 708 : 614
                chrome += [("Chat", 840, y), ("Leave", 1020, y), ("People", 920, y),
                           ("Raise", 435, y), ("Camera", 600, y), ("Mic", 752, y)]
            case "Zoom":
                chrome += [("Mute", 50, 35), ("Video", 162, 35), ("Participants", 310, 35),
                           ("Share Screen", 540, 35), ("Leave", 1000, 35)]
            default:
                chrome += [("12:34 | abc-defg-hij", 32, 35)]
            }
            func inspect(_ lines: [(String, Int, Int)], active: Bool = false) throws -> [String: Any] {
                let image = surface(chrome + lines, border: active ? platform : nil)
                return try Screen.inspect(image, platform: platform, browser: !address.isEmpty,
                                          title: title, request: [:])
            }
            let gallery = try inspect([("Asha Rao", 70, 198), ("Anil Roy", 584, 198)], active: true)
            precondition(gallery["active"] as? String == "Asha Rao", "Gallery failed for \(platform) \(address): \(gallery)")
            let pinned = try inspect([("Asha Rao", 70, 198), ("Pinned", 70, 385)], active: true)
            precondition(pinned["active"] == nil)
            let speaker = try inspect([("Talking: Asha Rao", 50, 560)])
            precondition(speaker["active"] as? String == "Asha Rao")
            let duplicate = try inspect([("Asha Rao", 70, 198), ("Asha Rao", 584, 198)], active: true)
            precondition(duplicate["active"] == nil)
            let bannerY = address.isEmpty ? 675 : 576
            let presentation = try inspect([(sharing, 82, bannerY), ("Roadmap review", 175, 320),
                                             ("Talking: Ada", 185, 245)])
            let slide = presentation["presentation"] as? [String: Any]
            precondition((slide?["text"] as? String)?.contains("Roadmap review") == true, "Slide failed \(presentation)")
            precondition(presentation["active"] == nil)
            let ownShare = try inspect([("You are presenting", 82, bannerY), ("Private grid", 175, 320)])
            precondition(ownShare["presentation"] == nil && ownShare["localSharing"] as? Bool == true)
            precondition(presentation["localSharing"] as? Bool == false)
            let unrelated = try inspect([("You are presenting", 175, 320)])
            precondition(unrelated["localSharing"] as? Bool == false)
            let privateCall = try inspect([(sharing, 82, bannerY), ("Meeting chat", 905, 404), ("Talking: Ada", 160, 315)])
            precondition(privateCall["presentation"] == nil && privateCall["active"] == nil && privateCall["issue"] != nil)
            print("Passed rendered layout suite", platform, address.isEmpty ? "native" : "browser")
        }
    }

    @available(macOS 14, *)
    static func browserAndPrivacy() throws {
        let title = "Meet - abc-defg-hij"
        let changed = try Screen.inspect(surface([("mail.example.org", 140, 685), ("Talking: Ada", 55, 495)]),
                                         platform: "Meet", browser: true, title: title, request: [:])
        precondition(changed["lost"] as? Bool == true && changed["active"] == nil)
        precondition(Screen.verifyPage(platform: "Meet", title: title,
            header: ["meet.google.com.example.org/abc-defg-hij"], footer: [], expected: nil) == .changed)
        precondition(Screen.verifyPage(platform: "Meet", title: title,
            header: ["meet.google.com/uvw-wxyz-aaa"], footer: [], expected: nil) == .changed)
        precondition(Screen.verifyPage(platform: "Teams", title: "Meeting | Microsoft Teams",
            header: ["teams.microsoft.com/v2"], footer: [], expected: nil) == .uncertain)
        guard case .verified = Screen.verifyPage(platform: "Meet", title: title, header: [],
                                                footer: ["12:34 | abc-defg-hij"], expected: nil) else {
            preconditionFailure("Missing full-screen Meet code")
        }
        let initial = try Screen.inspect(surface([("docs.example.org/review", 140, 685),
            ("Roadmap review", 155, 405)]), platform: nil, browser: true, title: "Demo", request: ["share": true])
        let key = initial["page"] as? String
        precondition(key != nil)
        let body = initial["presentation"] as? [String: Any]
        precondition(body?["text"] as? String == "Roadmap review")
        let switched = try Screen.inspect(surface([("docs.example.org/inbox", 140, 685),
            ("Private mail", 155, 405)]), platform: nil, browser: true, title: "Demo", request: ["share": true, "page": key!])
        precondition(switched["lost"] as? Bool == true && switched["presentation"] == nil)
        let hidden = try Screen.inspect(surface([("docs.example.org", 140, 685),
            ("Private mail", 155, 405)]), platform: nil, browser: true, title: "Demo", request: ["share": true, "page": key!])
        precondition(hidden["issue"] != nil && hidden["lost"] == nil && hidden["presentation"] == nil)
        func page(_ header: String, _ platform: String? = nil, expected: String? = nil) -> Screen.Page {
            Screen.verifyPage(platform: platform, title: title, header: [header],
                footer: ["Leave", "Raise", "Camera", "Mute", "Video", "12:34 | abc-defg-hij"], expected: expected)
        }
        for url in ["http://localhost:5173/", "127.0.0.1:5173/", "localhost:5173/demo",
                    "https://demo.example.org:8443/review", "docs.example.org:8080/slide/1"] {
            guard case .verified(let token) = page(url) else { preconditionFailure("Demo rejected \(url)") }
            precondition(page(url + "private", expected: token) == .changed)
            precondition(page(url, expected: token) == .verified(token))
        }
        for url in ["localhost:5173", "http://127.0.0.1:5173", "demo.example.org:8080",
                    "demo.example.org/", "demo.example.org", "demo.example.org/slide…",
                    "localhost:0/demo", "127.0.0.1:65536/demo", "demo.example.org/..."] {
            precondition(page(url) == .uncertain, "Unverified demo \(url)")
        }
        for (platform, host) in [("Teams", "teams.microsoft.com"), ("Zoom", "app.zoom.us")] {
            guard case .verified(let token) = page(host + "/calls/team", platform) else {
                preconditionFailure("Call rejected \(host)")
            }
            precondition(page(host, platform, expected: token) == .uncertain)
            precondition(page(host + "/", platform, expected: token) == .uncertain)
            precondition(page(host + "/calls/another", platform, expected: token) == .changed)
            precondition(page("http://" + host + "/calls/team", platform) == .changed)
            precondition(page(host + ":5173/calls/team", platform) == .changed)
            precondition(page(host + ".example.org/calls/team", platform) == .changed)
        }
        precondition(page("http://meet.google.com/abc-defg-hij", "Meet") == .changed)
        precondition(page("meet.google.com:8443/abc-defg-hij", "Meet") == .changed)
        precondition(page("meet.google.com/inbox", "Meet") == .uncertain)
        precondition(page("meet.google.com/inbox/abc-defg-hij", "Meet") == .uncertain)
        precondition(page("ftp://meet.google.com/abc-defg-hij", "Meet") == .uncertain)
        precondition(Screen.verifyPage(platform: "Teams", title: "Meeting | Microsoft Teams",
            header: ["teams.microsoft.com/leave-share-camera"], footer: [], expected: nil) == .uncertain)
        let demo = try Screen.inspect(surface([("http://localhost:5173/demo", 140, 685),
            ("Product walkthrough", 155, 405)]), platform: nil, browser: true, title: "Demo", request: ["share": true])
        precondition(demo["page"] != nil && demo["presentation"] != nil, "Local demo OCR failed \(demo)")
        let old = surface([("Roadmap 250", 155, 405)])
        let revised = surface([("Roadmap 251", 155, 405)])
        let previous = Screen.digest(old)
        precondition(previous != Screen.digest(revised))
        let update = try Screen.presentation(revised, previous: previous, vision: true)
        precondition((update["text"] as? String)?.contains("251") == true && update["crop"] == nil)
        precondition(update["visual"] as? Bool == false, "Text-only changes need OCR only")
        let safe = try Screen.presentation(old, previous: previous, vision: false)
        precondition(safe["snapshot"] == nil)
        let moving = try Screen.presentation(revised, previous: previous, vision: false, snapshot: true)
        precondition(moving["snapshot"] == nil)
        let still = try Screen.presentation(old, previous: previous, vision: false, snapshot: true)
        let jpeg = Data(base64Encoded: still["snapshot"] as! String)!
        precondition(jpeg.starts(with: [0xff, 0xd8]) && jpeg.count <= 1_500_000)
        let optedOut = try Screen.inspect(surface([("Talking: Ada", 130, 505)]), platform: "Zoom",
            browser: false, title: "Zoom Meeting", request: ["speakers":false])
        precondition(optedOut["active"] == nil && optedOut["visible"] == nil)
        let cropped = Screen.presentationBounds(old, platform: "Zoom", lines: [line("People", x: 0.65)])
        precondition(cropped!.maxX < 0.65 * CGFloat(old.width))
        for marker in ["Meeting chat", "Verification code", "Password", "New notification", "Private message"] {
            let overlay = surface([(marker, 150, 415), ("Sensitive sample", 155, 315)])
            let withheld = try Screen.presentation(overlay, previous: previous, vision: true)
            precondition(withheld.isEmpty)
            let stale = try Screen.presentation(overlay, previous: Screen.digest(overlay), vision: true, snapshot: true)
            precondition(stale["crop"] == nil && stale["text"] == nil && stale["snapshot"] == nil)
        }
    }

    static func main() throws {
        let prior = invalidateScreen()
        precondition(Screen.current(prior))
        let next = invalidateScreen()
        precondition(!Screen.current(prior) && Screen.current(next) && !Screen.current(nil))
        let ambiguous = Screen.selectionIssue(["call", "other"], requested: "call", share: false)
        let lost = Screen.selectionIssue(["other"], requested: "call", share: false)
        precondition(ambiguous["lost"] == nil && lost["lost"] as? Bool == true)

        // Exercise the actual Apple Vision request, not just its label parser.
        let graphic = renderedText(["Talking: Asha Rao", "Roadmap review", "Release on Friday"])
        let recognized = try Screen.recognize(graphic)
        precondition(Screen.analyze(recognized, border: { _ in false })?.active == "Asha Rao")
        precondition(recognized.contains { $0.text == "Release on Friday" })
        let a = "call-a", b = "call-b"
        precondition(Screen.select(tokens: [a], requested: nil, automatic: true, share: false) == a)
        precondition(Screen.select(tokens: [a,b], requested: a, automatic: true, share: false) == nil)
        precondition(Screen.select(tokens: [a,b], requested: b, automatic: false, share: false) == b)
        precondition(Screen.select(tokens: [b], requested: a, automatic: true, share: false) == nil)
        precondition(Screen.select(tokens: [b], requested: a, automatic: false, share: true) == nil)
        precondition(Screen.select(tokens: [a], requested: nil, automatic: true, share: true) == nil)
        precondition(Screen.platform("com.google.Chrome", "Inbox") == nil)
        precondition(Screen.platform("com.google.Chrome", "Calendar | Microsoft Teams") == nil)
        precondition(Screen.platform("com.google.Chrome", "Chat | Microsoft Teams") == nil)
        precondition(Screen.platform("com.microsoft.teams2", "Meeting lobby") == nil)
        precondition(Screen.platform("us.zoom.xos", "Zoom Meeting Chat") == nil)
        precondition(Screen.platform("example.untrusted", "Zoom Meeting") == nil)

        let priya = line("Priya Rao (Guest)")
        let other = line("Anil", x: 0.56)
        let layouts = [
            ("us.zoom.xos", "Zoom Meeting", "Zoom", "Talking: Priya Rao", "You are viewing Anil’s screen"),
            ("com.microsoft.teams2", "Meeting with Anil", "Teams", "Priya Rao is speaking", "Anil is sharing content"),
            ("com.google.Chrome", "Meet - abc-defg-hij", "Meet", "Active speaker: Priya Rao", "Anil is presenting")
        ]
        for (bundle, title, platform, cue, share) in layouts {
            precondition(Screen.platform(bundle, title) == platform)
            let image = syntheticTile(platform)
            let gallery = Screen.analyze([priya, other]) { Screen.bordered(image, $0, platform) }
            precondition(gallery?.active == "Priya Rao", "Missing gallery border for \(platform)")
            precondition(!Screen.bordered(syntheticTile(platform, bottom: false), priya.box, platform))
            precondition(!Screen.bordered(image, priya.box, platform == "Zoom" ? "Meet" : "Zoom"))
            let pinned = Screen.analyze([priya]) { _ in false }
            precondition(pinned?.active == nil)
            let speaking = Screen.analyze([line(cue), other]) { _ in false }
            precondition(speaking?.active == "Priya Rao")
            let presentation = Screen.analyze([line(share, y: 0.94), line("Talking: Ada"), line(cue, x: 0.82)]) { _ in false }
            precondition(presentation?.active == "Priya Rao" && presentation?.presentation == true)
            let privatePanel = Screen.analyze([line(share), line("Meeting chat"), line(cue)]) { _ in true }
            precondition(privatePanel?.active == nil && privatePanel?.presentation == false && privatePanel?.visible.isEmpty == true)
            let roster = Screen.analyze([line("Participants (2)", x: 0.81), line("Anil", x: 0.81)]) { _ in true }
            precondition(roster?.active == nil && roster?.visible == ["Anil"])
            let conflict = Screen.analyze([line(cue), line("Speaking: Anil")]) { _ in false }
            precondition(conflict?.active == nil)
            precondition(Screen.analyze([line("Ask to join")]) { _ in true } == nil)
        }

        if #available(macOS 14, *) {
            try renderedLayouts()
            try browserAndPrivacy()
            let privateGraphic = renderedText(["Meeting chat", "Talking: Asha Rao", "Roadmap review"])
            let redacted = try Screen.presentation(privateGraphic, previous: nil, vision: true)
            precondition(redacted.isEmpty)
            let context = CGContext(data: nil, width: 1200, height: 900, bitsPerComponent: 8,
                bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
            context.setFillColor(gray: 1, alpha: 1)
            context.fill(CGRect(x: 0, y: 0, width: 1200, height: 900))
            precondition(!Screen.needsVision(context.makeImage()!, lines: []))
            // A three-step diagram, then a chart with no readable labels.
            context.setStrokeColor(gray: 0, alpha: 1)
            context.setLineWidth(12)
            for x in [100, 490, 880] {
                context.stroke(CGRect(x: x, y: 340, width: 220, height: 150))
            }
            context.strokeLineSegments(between: [CGPoint(x: 320, y: 415), CGPoint(x: 490, y: 415),
                                                  CGPoint(x: 710, y: 415), CGPoint(x: 880, y: 415)])
            precondition(Screen.needsVision(context.makeImage()!, lines: []))
            context.fill(CGRect(x: 0, y: 0, width: 1200, height: 900))
            context.setFillColor(red: 0.2, green: 0.35, blue: 0.9, alpha: 1)
            for i in 0..<5 {
                context.fill(CGRect(x: 110 + 200 * i, y: 110, width: 120, height: 170 + i * 120))
            }
            let image = context.makeImage()!
            let previous = Screen.digest(image)
            let chart = try Screen.presentation(image, previous: nil, vision: true)
            precondition(chart["visual"] as? Bool == true && chart["crop"] == nil)
            let idle = try Screen.presentation(image, previous: previous, vision: false)
            precondition(idle["crop"] == nil && idle["text"] == nil)
            let request = try Screen.presentation(image, previous: previous, vision: true)
            if request["throttled"] == nil {
                let data = Data(base64Encoded: request["crop"] as! String)!
                let source = CGImageSourceCreateWithData(data as CFData, nil)!
                let decoded = CGImageSourceCreateImageAtIndex(source, 0, nil)!
                precondition(decoded.width == 512 && decoded.height == 384)
            }
        }
        print("Passed synthetic Zoom, Teams and Meet layouts, selection and crop checks")
    }
}
