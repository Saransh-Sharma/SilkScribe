// swiftc -parse-as-library -swift-version 5 src-tauri/swift/{meeting_capture,tests/CaptureAudioTests}.swift src-tauri/meeting-core/Sources/MeetingCore/AudioWindow.swift -o .build/capture-tests && .build/capture-tests
import AVFoundation
import Foundation

@main
struct CaptureAudioTests {
    static func main() throws {
        let ring = LiveRing(limit: 8)
        func append(_ frame: Int64, _ silence: Int, _ samples: [Float], source: Int = 0) {
            samples.withUnsafeBufferPointer {
                ring.append(source: source, frame: frame, silence: silence, data: $0.baseAddress!, count: $0.count)
            }
        }
        func expect(_ frame: Int64, _ samples: [Float], source: Int = 0, cap: Int = 8) {
            var start: Int64 = -1
            var out = [Float](repeating: -123, count: cap)
            let n = ring.drain(source: source, into: &out, capacity: cap, startFrame: &start)
            precondition(start == frame && Array(out.prefix(n)) == samples)
        }
        append(0, 2, [1, 2, 3, 4])
        append(7, 0, [99], source: 1)
        expect(0, [0, 0, 1], cap: 3)
        append(6, 1, [5, 6, 7, 8, 9])
        expect(4, [3, 4, 0, 5, 6, 7, 8, 9])
        expect(7, [99], source: 1)
        append(12, 100000000, [10, 11])
        expect(100000006, [0, 0, 0, 0, 0, 0, 10, 11])
        append(0, 0, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
        expect(2, [2, 3, 4, 5, 6, 7, 8, 9])
        append(0, 0, [42])
        ring.reset()
        expect(-1, [])

        let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16000, channels: 1, interleaved: false)!
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let path = root.appendingPathComponent("recording.wav").path
        func write(_ suffix: String, _ samples: [Float]) throws {
            let file = try AVAudioFile(forWriting: URL(fileURLWithPath: path + suffix), settings: format.settings)
            let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count))!
            buffer.frameLength = buffer.frameCapacity
            samples.withUnsafeBufferPointer { buffer.floatChannelData![0].update(from: $0.baseAddress!, count: $0.count) }
            try file.write(from: buffer)
        }
        for swap in [false, true] {
            let short = [Float](repeating: 0.75, count: 16000) + [-0.75]
            let long = [Float](repeating: 0.75, count: 16000) + [-0.75] + [Float](repeating: -0.5, count: 16002)
            try write(".mic.wav", swap ? short : long)
            try write(".system.wav", swap ? long : short)
            try mixMeetingAudio(path: path, format: format)
            let result = try AVAudioFile(forReading: URL(fileURLWithPath: path))
            precondition(result.length == long.count)
            let samples = try readWindow(result, frames: result.length)
            for (index, actual) in samples.enumerated() {
                let expected = index < 16000 ? Float(0.9375) : index == 16000 ? -0.9375 : -0.5
                precondition(actual == expected, "frame \(index) read \(actual), expected \(expected)")
            }
            precondition(samples.count == long.count)
        }
        print("Live ring and unequal-track mixdown passed")
    }
}
