import CoreML
import Foundation

// Prompt b_hi_mixed from the pinned Indic-Transcribe Flex metadata.
let hindiMixedPrompt: [Int32] = [7, 4, 18, 89, 89, 5, 8, 11, 13, 15]

/// One instance per worker. The three DecoderKV functions share MLState. The
/// fill function initializes every cross-attention and self-attention state at
/// the start of *each* clip, so a previous speaker cannot prime the next one.
final class CachedFlex {
    private let preprocessor, encoder, fill, prompt, step: MLModel
    private let vocab: [String: String]
    private let promptIDs: MLMultiArray

    init(base: URL, decoder: URL) throws {
        func load(_ url: URL, units: MLComputeUnits, function: String? = nil) throws -> MLModel {
            let config = MLModelConfiguration()
            config.computeUnits = units
            if let function { config.functionName = function }
            return try MLModel(contentsOf: url, configuration: config)
        }
        let package = decoder.appendingPathComponent("DecoderKV.mlmodelc")
        fill = try load(package, units: .cpuAndNeuralEngine, function: "fill")
        prompt = try load(package, units: .cpuAndNeuralEngine, function: "prompt")
        step = try load(package, units: .cpuAndNeuralEngine, function: "step")
        preprocessor = try load(base.appendingPathComponent("Preprocessor.mlmodelc"), units: .cpuOnly)
        encoder = try load(base.appendingPathComponent("EncoderInt4.mlmodelc"), units: .cpuAndGPU)
        vocab = try JSONDecoder().decode([String: String].self, from: Data(contentsOf: base.appendingPathComponent("vocab.json")))
        guard vocab["3"] == "<|endoftext|>", vocab.count == 7152 else { throw FlexIssue.incompatible }
        promptIDs = try MLMultiArray(shape: [1, 10], dataType: .int32)
        for (i, id) in hindiMixedPrompt.enumerated() { promptIDs[i] = NSNumber(value: id) }
    }

    private func inputs(_ values: [String: MLMultiArray]) throws -> MLDictionaryFeatureProvider {
        try MLDictionaryFeatureProvider(dictionary: values.mapValues { MLFeatureValue(multiArray: $0) })
    }

    private func next(_ result: MLFeatureProvider) throws -> Int {
        guard let logits = result.featureValue(for: "logits")?.multiArrayValue,
              logits.dataType == .float16, logits.shape == [1, 1, 7152] else { throw FlexIssue.incompatible }
        let stride = logits.strides[2].intValue
        let values = logits.dataPointer.assumingMemoryBound(to: Float16.self)
        var winner = 0
        var score = -Float16.infinity
        for i in 0..<7152 {
            let value = values[i * stride]
            if value > score { score = value; winner = i }
        }
        guard score.isFinite else { throw FlexIssue.incompatible }
        return winner
    }

    private func prepare(_ samples: [Float], state: MLState) throws -> MLMultiArray {
        guard !samples.isEmpty, samples.count <= 240000 else { throw FlexIssue.incompatible }
        let signal = try MLMultiArray(shape: [1, 240000], dataType: .float32)
        let buffer = signal.dataPointer.assumingMemoryBound(to: Float.self)
        samples.withUnsafeBufferPointer { buffer.update(from: $0.baseAddress!, count: $0.count) }
        buffer.advanced(by: samples.count).update(repeating: 0, count: 240000 - samples.count)
        let length = try MLMultiArray(shape: [1], dataType: .int32)
        length[0] = NSNumber(value: samples.count)
        let mel = try preprocessor.prediction(from: inputs(["audio_signal": signal, "audio_length": length]))
        guard let features = mel.featureValue(for: "processed")?.multiArrayValue,
              let featureLength = mel.featureValue(for: "processed_length")?.multiArrayValue else {
            throw FlexIssue.incompatible
        }
        let encoded = try encoder.prediction(from: inputs(["features": features, "features_length": featureLength]))
        guard let context = encoded.featureValue(for: "encoder")?.multiArrayValue,
              context.dataType == .float16, context.shape == [1, 1024, 188],
              let frames = encoded.featureValue(for: "encoder_length")?.multiArrayValue?[0].intValue,
              (1...188).contains(frames) else { throw FlexIssue.incompatible }
        // Keep the Core ML strides, including the padded final dimension.
        _ = try fill.prediction(from: inputs(["encoder": context]), using: state)
        let mask = try MLMultiArray(shape: [1, 1, 1, 188], dataType: .float16)
        for i in 0..<188 { mask[i] = i < frames ? 0 : -10000 }
        return mask
    }

    func transcribe(_ samples: [Float]) throws -> String {
        // Isolate every turn even if the previous decode ended abruptly.
        let state = step.makeState()
        let cross = try prepare(samples, state: state)
        var token = try next(prompt.prediction(from: inputs(["prompt_ids": promptIDs, "cross_mask": cross]), using: state))
        let input = try MLMultiArray(shape: [1, 1], dataType: .int32)
        let position = try MLMultiArray(shape: [1, 256, 1], dataType: .float16)
        let mask = try MLMultiArray(shape: [1, 1, 1, 256], dataType: .float16)
        let start = hindiMixedPrompt.count
        for i in 0..<256 {
            position[i] = 0
            mask[i] = i < start ? 0 : -10000
        }
        let feed = try inputs(["input_id": input, "position": position, "self_mask": mask, "cross_mask": cross])
        var text = ""
        for i in start..<256 {
            if token == 3 {
                return text.replacingOccurrences(of: "\u{2581}", with: " ")
                    .replacingOccurrences(of: "<\\|[^|]*\\|>", with: "", options: .regularExpression)
                    .trimmingCharacters(in: .whitespacesAndNewlines)
            }
            guard i < 255 else { throw FlexIssue.truncated }
            guard let piece = vocab[String(token)] else { throw FlexIssue.incompatible }
            text += piece
            input[0] = NSNumber(value: token)
            if i > start { position[i-1] = 0 }
            position[i] = 1
            mask[i] = 0
            token = try autoreleasepool { try next(step.prediction(from: feed, using: state)) }
        }
        throw FlexIssue.truncated
    }
}
