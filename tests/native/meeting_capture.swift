private func runCaptureTest() throws {
  let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
  defer { try? FileManager.default.removeItem(at: dir) }
  let file = dir.appendingPathComponent("buffer.wav")
  let recorder = MeetingCapture(path: file.path)
  recorder.micFile = try AVAudioFile(forWriting: file, settings: recorder.format.settings)
  capture = recorder
  func command(_ operation: String) -> [String: Any] {
    let ptr = ssCaptureCall("{\"operation\":\"\(operation)\"}")!
    defer { ssCaptureFree(ptr) }
    return try! JSONSerialization.jsonObject(with: Data(String(cString: ptr).utf8))
      as! [String: Any]
  }
  func send(_ value: Float) {
    let buf = AVAudioPCMBuffer(pcmFormat: recorder.format, frameCapacity: 1600)!
    buf.frameLength = 1600
    for index in 0..<1600 { buf.floatChannelData![0][index] = value }
    recorder.queue.sync { if recorder.pausedAt == nil {
        let end = recorder.started + recorder.pausedDuration + Double(recorder.micFrames + 1600) / 16000
        recorder.write(buf, microphone: true, time: end)
      } else {
        recorder.write(buf, microphone: true, time: recorder.started + 0.2)
      } }
  }
  precondition(command("status")["waiting_for_audio"] as! Bool)
  send(0.1)
  let active = command("status")
  precondition(
    !(active["waiting_for_audio"] as! Bool) && (active["microphone_level"] as! Double) > 0.4)
  let paused = command("pause")
  send(0.9)
  Thread.sleep(forTimeInterval: 0.12)
  let held = command("status")
  precondition(
    (held["paused"] as! Bool) && (held["seconds"] as! Double) == (paused["seconds"] as! Double))
  precondition((held["microphone_level"] as! Double) == 0 && recorder.micFrames == 1600)
  precondition(command("resume")["waiting_for_audio"] as! Bool)
  send(0.0)
  precondition(!(command("status")["waiting_for_audio"] as! Bool))
  precondition(!(command("status")["mic_silent"] as! Bool))
  for _ in 0..<28 { send(0) }
  precondition(!(command("status")["mic_silent"] as! Bool))
  send(0)
  precondition(command("status")["mic_silent"] as! Bool)
  precondition(!(command("pause")["mic_silent"] as! Bool))
  precondition(!(command("resume")["mic_silent"] as! Bool))
  gateTransition(true, at: recorder.started + recorder.pausedDuration + Double(recorder.micFrames) / 16000)
  for _ in 0..<30 { send(0.1) }
  precondition(!(command("status")["mic_silent"] as! Bool))
  // Use the same end-to-start conversion as the writer. Rearranging this
  // expression can move the gate a fraction of a sample into the next
  // buffer at long system uptimes, legitimately excluding its first frame.
  let nextEnd = recorder.started + recorder.pausedDuration + Double(recorder.micFrames + 1600) / 16000
  gateTransition(false, at: nextEnd - 1600.0 / 16000)
  for _ in 0..<30 { send(0) }
  precondition(command("status")["mic_silent"] as! Bool)
  send(0.001)
  precondition(!(command("status")["mic_silent"] as! Bool))
  recorder.micFile = nil
  let written = try AVAudioFile(forReading: file)
  precondition(written.length == 92 * 1600)
  let audio = AVAudioPCMBuffer(pcmFormat: written.processingFormat, frameCapacity: 3200)!
  try written.read(into: audio)
  let samples = audio.floatChannelData![0]
  for i in 0..<1600 {
    precondition(abs(samples[i] - 0.1) < 0.001 && samples[1600 + i] == 0)
  }
  capture = nil
  precondition(command("status")["error"] != nil)
  print(
    "Passed: first write, measured level, frozen pause, discarded paused samples, resume, silent input, missing session"
  )
}
try runCaptureTest()

private func testClockAndPrivacy() throws {
  let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
  defer {try? FileManager.default.removeItem(at: dir)}
  let path = dir.appendingPathComponent("timeline.wav").path
  let recorder = MeetingCapture(path: path)
  let format = recorder.format
  let mic = URL(fileURLWithPath: path + ".mic.wav")
  let system = URL(fileURLWithPath: path + ".system.wav")
  recorder.micFile = try AVAudioFile(forWriting: mic, settings: format.settings)
  recorder.systemFile = try AVAudioFile(forWriting: system, settings: format.settings)
  let base = ProcessInfo.processInfo.systemUptime + 20
  recorder.started = base
  liveRing.reset()
  func feed(_ start: Double, _ value: Float, mic: Bool = true) {
    let data = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 1600)!
    data.frameLength = 1600
    data.floatChannelData![0].update(repeating: value, count: 1600)
    recorder.process(data, microphone: mic, start: base + start, trusted: true)
  }
  // All callbacks arrive after release, including a buffer crossing each edge.
  gateTransition(true, at: base + 0.05)
  gateTransition(false, at: base + 0.25)
  feed(0,0.04)
  feed(0.1,0.9)
  feed(0.2,0.04)
  feed(0.1,0.09,mic:false)
  feed(0.2,0.9) // entirely repeated timestamps
  recorder.pause(at:base + 0.3)
  recorder.resume(at:base + 1.3)
  feed(0.6,0.9)
  feed(0.7,0.9,mic:false)
  feed(1.3,0.03)
  feed(1.35,0.03) // half overlap
  recorder.micFile = nil
  recorder.systemFile = nil
  precondition(recorder.micFrames == 7200)
  try mixMeetingAudio(path:path, format:format)
  func read(_ url: URL) throws -> [Float] {
    let file = try AVAudioFile(forReading:url)
    let out = AVAudioPCMBuffer(pcmFormat:file.processingFormat, frameCapacity:AVAudioFrameCount(file.length))!
    try file.read(into:out)
    return Array(UnsafeBufferPointer(start:out.floatChannelData![0],count:Int(out.frameLength)))
  }
  let saved = try read(mic)
  let mixed = try read(URL(fileURLWithPath:path))
  let remote = try read(system)
  precondition(saved.count == 7200 && saved[0] == 0.04 && saved.last == 0.03)
  precondition(saved[800..<4000].allSatisfy { $0 == 0 })
  precondition(remote[1600] == 0.09 && mixed[1600] == 0.09)
  precondition(mixed.allSatisfy { $0 < 0.2 })
  var samples = [Float](repeating:0,count:7200)
  var start: Int64 = -1
  let count = liveRing.drain(source:0,into:&samples,capacity:7200,startFrame:&start)
  precondition(start == 0 && count == 7200 && samples == saved)
  recorder.signalWriterOverrun()
  recorder.queue.sync {
    precondition(recorder.pausedAt != nil && recorder.error != nil)
  }

  for ppm in [-100.0, 100.0] {
    var cursor: Int64 = 0
    let step = 1600 * (1 + ppm / 1_000_000)
    for n in 0..<36000 {
      let pos = SamplePlacement(offset: Double(n) * step, cursor: cursor, count:1600,beforeResume:0)!
      cursor = pos.end
    }
    precondition(abs(Double(cursor) - step * 36000) <= 1)
  }
  print("Passed: delayed private intervals, independent call audio, duplicate trimming, pause, live/disk equality and ±100 ppm drift")
}

private func testConvertedTail() throws {
  let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
  defer {try? FileManager.default.removeItem(at:dir)}
  for rate in [44100.0, 48000.0] {
    let file = dir.appendingPathComponent("converted-\(Int(rate)).wav")
    let recorder = MeetingCapture(path:file.path)
    recorder.micFile = try AVAudioFile(forWriting:file, settings:recorder.format.settings)
    recorder.started = ProcessInfo.processInfo.systemUptime + rate
    let source = AVAudioFormat(standardFormatWithSampleRate:rate,channels:1)!
    gateTransition(true, at:recorder.started + 0.02)
    gateTransition(false, at:recorder.started + 0.08)
    var frames = 0
    for count in [1023, 1024, 1025, 1023, 1024, 1025] {
      let data = AVAudioPCMBuffer(pcmFormat:source, frameCapacity: AVAudioFrameCount(count))!
      data.frameLength = AVAudioFrameCount(count)
      data.floatChannelData![0].update(repeating:0.03,count:count)
      for i in 0..<count {
        let at = Double(frames+i)/rate
        if at > 0.025 && at < 0.075 {data.floatChannelData![0][i] = 0.9}
      }
      recorder.process(data,microphone:true,start:recorder.started + Double(frames)/rate,trusted:true)
      frames += count
    }
    recorder.flush(microphone:true)
    precondition(abs(Double(recorder.micFrames) - Double(frames)*16000/rate) <= 1)
    recorder.micFile = nil
    let written = try AVAudioFile(forReading:file)
    let output = AVAudioPCMBuffer(pcmFormat:written.processingFormat,frameCapacity:AVAudioFrameCount(written.length))!
    try written.read(into:output)
    let audio = UnsafeBufferPointer(start:output.floatChannelData![0],count:Int(output.frameLength))
    precondition(audio[320..<1280].allSatisfy { $0 == 0 })
    precondition(audio.allSatisfy { abs($0) < 0.05 })
    precondition(abs(audio[160]) > 0.02 && abs(audio[1600]) > 0.02)
  }
  print("Passed: persistent 44.1/48 kHz conversion and tail flush")
}
try testClockAndPrivacy()
try testConvertedTail()

// Source attribution uses post-gate levels and contiguous capture time.
do {
    let unscoped = try scopedCallIndex(nil, candidates: ["a", "b"])
    let scoped = try scopedCallIndex("b", candidates: ["a", "b"])
    precondition(unscoped == nil && scoped == 1)
    for missing in ["", "missing", "duplicated"] {
        do {
            _ = try scopedCallIndex(missing, candidates: ["duplicated", "duplicated"])
            preconditionFailure("Ambiguous app must not fall back to all audio.")
        } catch {}
    }
    func activity(mic: Float, remote: Float, trusted: Bool = true) -> Bool {
        var levels = ScreenActivity()
        for i in 0..<10 {
            let end = Int64((i + 1) * 1600)
            levels.record(microphone: false, end: end, count: 1600, level: remote, trusted: true)
            levels.record(microphone: true, end: end, count: 1600, level: mic, trusted: trusted)
        }
        precondition(!levels.remoteOnly(at: 0.4) && !levels.remoteOnly(at: 9))
        return levels.remoteOnly(at: 1)
    }
    precondition(activity(mic: 0.0001, remote: 0.045))
    precondition(!activity(mic: 0.012, remote: 0.045))
    precondition(!activity(mic: 0, remote: 0))
    precondition(!activity(mic: 0, remote: 0.045, trusted: false))
    print("PASS scoped app capture and source evidence")
}
