import AVFoundation

/// AVAudioFile can return fewer than the requested number of frames even
/// before EOF. Do not skip a quiet consonant when seeking to the next clip.
func readWindow(_ file: AVAudioFile, frames: Int64) throws -> [Float] {
    guard frames > 0, frames <= 240000, file.processingFormat.channelCount == 1,
          let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(frames)) else {
        throw CocoaError(.fileReadCorruptFile)
    }
    var samples = [Float]()
    samples.reserveCapacity(Int(frames))
    while samples.count < frames {
        try file.read(into: buffer, frameCount: AVAudioFrameCount(Int(frames) - samples.count))
        guard let ptr = buffer.floatChannelData, buffer.frameLength > 0 else { throw CocoaError(.fileReadCorruptFile) }
        samples.append(contentsOf: UnsafeBufferPointer(start: ptr[0], count: Int(buffer.frameLength)))
    }
    return samples
}
