// swiftc -parse-as-library src-tauri/meeting-core/{Sources/MeetingCore/FlexWindow,Tests/FlexWindowTests}.swift -o .build/flex-tests && .build/flex-tests
import Foundation

@main
struct FlexWindowTests {
    static func main() async throws {
        var legacyLoads = 0
        func legacy() -> Int { legacyLoads += 1; return 1 }
        let fast = try loadFlex(decoder: "pack", required: true, cached: { _ in 2 }, legacy: legacy)
        precondition(fast == 2 && legacyLoads == 0)
        let fallback = try loadFlex(decoder: "broken", required: false,
                                    cached: { _ in throw FlexIssue.incompatible }, legacy: legacy)
        precondition(fallback == 1 && legacyLoads == 1)
        let standard = try loadFlex(decoder: nil, required: false, cached: { _ in 2 }, legacy: legacy)
        precondition(standard == 1 && legacyLoads == 2)
        for path in [nil, "broken"] {
            do {
                _ = try loadFlex(decoder: path, required: true,
                                 cached: { _ in throw FlexIssue.incompatible }, legacy: legacy)
                preconditionFailure("Strict mode must reject missing or broken decoders")
            } catch FlexIssue.incompatible {}
        }
        precondition(legacyLoads == 2)
        let signal = [Float](repeating: -1, count: 16000) + [Float](repeating: 1, count: 16000)
        var frames = 0
        let line = try await decodeFlex(signal) { audio in
            if audio.count == signal.count { throw NSError(domain: "SilkScribe.Flex", code: 256) }
            frames += audio.count
            return audio.first! < 0 ? "cannot" : "launch"
        }
        precondition(line == "cannot launch" && frames == signal.count)
        let blank = try await decodeFlex(signal) { audio in
            if audio.count == signal.count { throw FlexIssue.truncated }
            return audio.first! < 0 ? " " : "launch"
        }
        precondition(blank.isEmpty)
        var attempts = 0
        do {
            _ = try await decodeFlex(signal) { _ in attempts += 1; throw FlexIssue.truncated }
            preconditionFailure("Unresolved truncation must fail closed")
        } catch FlexIssue.truncated {}
        precondition(attempts == 3)
        print("Flex selection, strict benchmark and bounded truncation handling passed")
    }
}
