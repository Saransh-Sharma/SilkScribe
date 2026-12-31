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
    recorder.queue.sync { recorder.write(buf, microphone: true, time: recorder.started) }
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
  ssCaptureSetMicGate(true)
  for _ in 0..<30 { send(0.1) }
  precondition(!(command("status")["mic_silent"] as! Bool))
  ssCaptureSetMicGate(false)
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
