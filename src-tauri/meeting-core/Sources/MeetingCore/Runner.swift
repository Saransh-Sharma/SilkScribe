import AVFoundation
import FluidAudio
import Foundation

struct Clip: Codable {
    let start: Double
    let end: Double
    let speaker: String
}
struct Request: Decodable {
    let task: String
    let audio_path: String
    let model_path: String
    let clips: [Clip]?
}
enum Failure: Error { case invalidInput }

func progress(_ done: Int64, _ total: Int64) {
    FileHandle.standardError.write(Data("PROGRESS \(done) \(total)\n".utf8))
}

@main struct Runner {
    static func main() async {
        do {
            let r = try JSONDecoder().decode(Request.self, from: FileHandle.standardInput.readDataToEndOfFile())
            let file = try AVAudioFile(forReading: URL(fileURLWithPath: r.audio_path))
            let path = URL(fileURLWithPath: r.model_path)
            guard file.processingFormat.channelCount == 1, file.processingFormat.sampleRate == 16000 else { throw Failure.invalidInput }
            func read(_ frames: Int64) throws -> [Float] {
                guard frames > 0, frames <= 240000, let b = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(frames)) else { throw Failure.invalidInput }
                try file.read(into: b)
                guard let ptr = b.floatChannelData, b.frameLength > 0 else { throw Failure.invalidInput }
                return Array(UnsafeBufferPointer(start:ptr[0],count:Int(b.frameLength)))
            }
            let result: [String:Any]
            if r.task == "nemotron" {
                let models = try await Nemotron3Models.load(config:.fast128, directory:path)
                let diarizer = Nemotron3Diarizer(config:.fast128,models:models)
                var probabilities = [Float]()
                while file.framePosition < file.length {
                    diarizer.appendAudio(try read(min(160000,file.length-file.framePosition)))
                    for chunk in try diarizer.processBufferedAudio() { probabilities += chunk.probabilities }
                    progress(file.framePosition, file.length)
                }
                for chunk in try diarizer.finishStream() { probabilities += chunk.probabilities }
                let turns = Nemotron3Diarizer.segments(probabilities: probabilities, frameCount: probabilities.count/8)
                    .sorted { $0.startSeconds < $1.startSeconds }
                    .map { ["start":Double($0.startSeconds),"end":min(Double(file.length)/16000,Double($0.endSeconds)),"speaker":"s\($0.speakerIndex+1)"] as [String:Any] }
                result = ["turns": turns]
            } else if r.task == "flex", let clips = r.clips {
                // Hindi, mixed ITN. Do not use the English Canary default.
                let manager = CanaryManager(models: try CanaryModels.load(from:path),prompt:[7,4,18,89,89,5,8,11,13,15])
                var lines = [String]()
                for clip in clips {
                    let begin = Int64((clip.start*16000).rounded())
                    let end = Int64((clip.end*16000).rounded())
                    guard begin >= 0, end <= file.length else { throw Failure.invalidInput }
                    file.framePosition = begin
                    let samples = try read(end-begin)
                    lines.append(try await manager.transcribe(audio:samples))
                    progress(Int64(lines.count), Int64(clips.count))
                }
                result = ["lines":lines]
            } else { throw Failure.invalidInput }
            let payload = try JSONSerialization.data(withJSONObject:["protocol":1,"result":result])
            FileHandle.standardOutput.write(payload)
        } catch {
            print(#"{"protocol":1,"error":"Local speech failed. Verify the audio and Core ML packages."}"#)
            exit(1)
        }
    }
}
