import AVFoundation
import CoreML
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
    let decoder_path: String?
    let require_cached: Bool?
    let preset: String?
    let compute_units: String?
}
enum Failure: Error { case invalidInput }

private enum Backend {
    case cached(CachedFlex)
    case legacy(CanaryManager)

    func decode(_ audio: [Float]) async throws -> String {
        switch self {
        case .cached(let decoder): return try autoreleasepool { try decoder.transcribe(audio) }
        case .legacy(let manager): return try await manager.transcribe(audio: audio)
        }
    }

    var name: String {
        if case .cached = self { return "cached" }
        return "legacy"
    }
}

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
            let result: [String:Any]
            if r.task == "nemotron" {
                let preset = r.preset ?? "fast128"
                let units = r.compute_units ?? "all"
                let config: Nemotron3Config
                switch preset {
                case "fast128": config = .fast128
                case "offline": config = .offline
                default: throw Failure.invalidInput
                }
                let compute: MLComputeUnits
                switch units {
                case "all": compute = .all
                case "cpuAndNeuralEngine": compute = .cpuAndNeuralEngine
                case "cpuAndGPU": compute = .cpuAndGPU
                default: throw Failure.invalidInput
                }
                let models = try await Nemotron3Models.load(config: config, directory: path, computeUnits: compute)
                let diarizer = Nemotron3Diarizer(config: config, models: models)
                var probabilities = [Float]()
                while file.framePosition < file.length {
                    diarizer.appendAudio(try readWindow(file, frames: min(160000,file.length-file.framePosition)))
                    for chunk in try diarizer.processBufferedAudio() { probabilities += chunk.probabilities }
                    progress(file.framePosition, file.length)
                }
                for chunk in try diarizer.finishStream() { probabilities += chunk.probabilities }
                let turns = Nemotron3Diarizer.segments(probabilities: probabilities, frameCount: probabilities.count/8)
                    .sorted { $0.startSeconds < $1.startSeconds }
                    .map { ["start":Double($0.startSeconds),"end":min(Double(file.length)/16000,Double($0.endSeconds)),"speaker":"s\($0.speakerIndex+1)"] as [String:Any] }
                result = ["turns": turns, "preset": preset, "compute_units": units]
            } else if r.task == "flex", let clips = r.clips {
                let required = r.require_cached == true
                func legacy() throws -> Backend {
                    .legacy(CanaryManager(models: try CanaryModels.load(from: path), prompt: hindiMixedPrompt))
                }
                var backend: Backend? = try loadFlex(decoder: r.decoder_path, required: required, cached: {
                    .cached(try CachedFlex(base: path, decoder: URL(fileURLWithPath: $0)))
                }, legacy: legacy)
                var lines = [String]()
                var unclear = [Int]()
                var truncated = [Int]()
                for (index, clip) in clips.enumerated() {
                    guard clip.start >= 0, clip.end > clip.start,
                          clip.end <= Double(file.length) / 16000.0 + 0.00003 else { throw Failure.invalidInput }
                    let begin = Int64((clip.start*16000).rounded())
                    let end = Int64((clip.end*16000).rounded())
                    guard end <= file.length else { throw Failure.invalidInput }
                    file.framePosition = begin
                    let samples = try readWindow(file, frames: end-begin)
                    let line: String
                    do {
                        line = try await decodeFlex(samples, decode: backend!.decode)
                    } catch FlexIssue.truncated {
                        truncated.append(index)
                        line = ""
                    } catch {
                        // Some Core ML placements fail lazily on first prediction.
                        // Never switch implementations halfway through a meeting.
                        guard index == 0, backend?.name == "cached", !required else { throw error }
                        backend = nil
                        backend = try legacy()
                        do {
                            line = try await decodeFlex(samples, decode: backend!.decode)
                        } catch FlexIssue.truncated {
                            truncated.append(index)
                            line = ""
                        }
                    }
                    if line.isEmpty { unclear.append(index) }
                    lines.append(line)
                    progress(Int64(lines.count), Int64(clips.count))
                }
                let name = backend!.name
                result = ["lines": lines, "decoder": name,
                          "fallback": r.decoder_path != nil && name == "legacy",
                          "unclear_indices": unclear, "truncated_indices": truncated]
            } else { throw Failure.invalidInput }
            var usage = rusage()
            getrusage(RUSAGE_SELF, &usage)
            let payload = try JSONSerialization.data(withJSONObject:["protocol":1,"result":result,
                "metrics":["peak_rss_bytes":usage.ru_maxrss]])
            FileHandle.standardOutput.write(payload)
        } catch {
            print(#"{"protocol":1,"error":"Local speech failed. Verify the audio and Core ML packages."}"#)
            exit(1)
        }
    }
}
