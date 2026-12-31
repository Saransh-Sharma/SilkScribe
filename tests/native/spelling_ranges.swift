import Foundation

// Exercises the pure range checker. Does not query Accessibility or a real app.
@main
struct SpellingChangeTests {
    static func main() {
        func caret(_ position: Int) -> NSRange { NSRange(location: position, length: 0) }
        func noRead(_ range: NSRange) -> String? {
            fatalError("Unexpected editor read")
        }

        let original = "📝 Silk Scribe "
        let space = NSRange(original.range(of: " Scribe")!, in: original).location
        let joined = spellingChange(original, caret: caret(space + 1),
            count: original.utf16.count - 1, next: caret(space), read: noRead)
        precondition(joined == "📝 SilkScribe ")
        let corrected = spellingChange("Open silk", caret: NSRange(location: 5, length: 1),
            count: 9, next: caret(6)) { range in
                precondition(range == NSRange(location: 5, length: 1))
                return "S"
            }
        precondition(corrected == "Open Silk")
        precondition(spellingChange("Open", caret: caret(4), count: 5, next: caret(5), read: noRead) == nil)
        precondition(spellingChange("Open", caret: caret(1), count: 8, next: caret(5), read: noRead) == nil)
        precondition(spellingChange("Open", caret: caret(3), count: 5, next: caret(1), read: noRead) == nil)
        precondition(spellingChange("📝 test", caret: caret(2), count: 6, next: caret(1), read: noRead) == nil)
        precondition(spellingChange("📝 test", caret: caret(1), count: 8, next: caret(2), read: noRead) == nil)
        precondition(spellingChange("Open", caret: caret(8), count: 4, next: caret(2), read: noRead) == nil)
        precondition(spellingChange("Open", caret: caret(2), count: 5, next: caret(3)) { _ in nil } == nil)
        precondition(spellingChange("Open", caret: caret(2), count: 5, next: caret(3)) { _ in "ab" } == nil)
        print("Synthetic spelling range checks passed")
    }
}
