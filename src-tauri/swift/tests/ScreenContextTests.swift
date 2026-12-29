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

    static func main() throws {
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
            let privateGraphic = renderedText(["Meeting chat", "Talking: Asha Rao", "Roadmap review"])
            let redacted = try Screen.presentation(privateGraphic, previous: nil, vision: true)
            precondition(redacted.isEmpty)
            let context = CGContext(data: nil, width: 1200, height: 900, bitsPerComponent: 8,
                bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
            let image = context.makeImage()!
            let previous = Screen.digest(image)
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
