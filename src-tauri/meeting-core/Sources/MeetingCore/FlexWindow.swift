import Foundation

enum FlexIssue: Error { case incompatible, truncated }

/// A strict benchmark must never silently measure the legacy path.
func loadFlex<T>(decoder: String?, required: Bool, cached: (String) throws -> T,
                 legacy: () throws -> T) throws -> T {
    if let decoder {
        do { return try cached(decoder) }
        catch { if required { throw error } }
    } else if required {
        throw FlexIssue.incompatible
    }
    return try legacy()
}

/// Keep the original turn and speaker. Don't send partial sentences to translation
/// if either half remains undecodable, e.g. a missing negative at the end.
func decodeFlex(_ audio: [Float], retries: Int = 2,
                decode: ([Float]) async throws -> String) async throws -> String {
    do {
        return try await decode(audio).trimmingCharacters(in: .whitespacesAndNewlines)
    } catch {
        let failure = error as NSError
        guard (error as? FlexIssue) == .truncated ||
                (failure.domain == "SilkScribe.Flex" && failure.code == 256) else { throw error }
        guard retries > 0, audio.count >= 16000 else { throw FlexIssue.truncated }
        // Search ±250 ms about the midpoint for a quieter 20 ms block.
        let middle = audio.count / 2
        var split = middle
        var best = Float.infinity
        for i in stride(from: middle - 3840, through: middle + 3840, by: 320) {
            let power = audio[(i-160)..<(i+160)].reduce(Float.zero) { $0 + $1 * $1 }
            if power < best || (power == best && abs(i-middle) < abs(split-middle)) {
                split = i
                best = power
            }
        }
        let left = try await decodeFlex(Array(audio[..<split]), retries: retries-1, decode: decode)
        let right = try await decodeFlex(Array(audio[split...]), retries: retries-1, decode: decode)
        return left.isEmpty || right.isEmpty ? "" : left + " " + right
    }
}
