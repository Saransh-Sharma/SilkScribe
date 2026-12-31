import Foundation
import AVFoundation
import ScreenCaptureKit
import CoreAudio

/// Subtract wired memory, including MLX allocations and virtual machines.
/// At normal pressure macOS can reclaim active file cache. During pressure,
/// budget only free and inactive pages. Zero means the query failed.
@_cdecl("ss_model_headroom") public func ssModelHeadroom() -> UInt64 {
    let host = mach_host_self()
    defer { mach_port_deallocate(mach_task_self_, host) }
    var page: vm_size_t = 0
    var stats = vm_statistics64()
    let words = MemoryLayout<vm_statistics64>.stride / MemoryLayout<integer_t>.stride
    var count = mach_msg_type_number_t(words)
    guard host_page_size(host, &page) == KERN_SUCCESS else { return 0 }
    let status = withUnsafeMutablePointer(to: &stats) { pointer in
        pointer.withMemoryRebound(to: integer_t.self, capacity: words) {
            host_statistics64(host, HOST_VM_INFO64, $0, &count)
        }
    }
    guard status == KERN_SUCCESS else { return 0 }
    let ram = ProcessInfo.processInfo.physicalMemory
    let wired = UInt64(stats.wire_count) * UInt64(page)
    let remaining = ram > wired ? ram - wired : 1
    var pressure: Int32 = 0
    var size = MemoryLayout<Int32>.size
    if sysctlbyname("kern.memorystatus_vm_pressure_level", &pressure, &size, nil, 0) != 0 || pressure > 1 {
        let reclaimable = UInt64(page) * (UInt64(stats.free_count) + UInt64(stats.inactive_count))
        return max(1, min(remaining, reclaimable))
    }
    // Preserve capacity for the foreground call, WebKit, OS and other apps.
    let reserve = min(ram / 8, 3 * 1024 * 1024 * 1024)
    return remaining > reserve ? remaining - reserve : 1
}

private func response(_ object: [String: Any]) -> UnsafeMutablePointer<CChar>? {
    guard let data = try? JSONSerialization.data(withJSONObject: object), let text = String(data: data, encoding: .utf8) else { return strdup("{}") }
    return strdup(text)
}
@_cdecl("ss_capture_free") public func ssCaptureFree(_ pointer: UnsafeMutablePointer<CChar>?) { free(pointer) }

/// Whether any app is using the default input device: 1 yes, 0 no, -1 unknown.
/// Used to notice a call starting; it includes SilkScribe's own mic stream.
@_cdecl("ss_input_running_somewhere") public func ssInputRunningSomewhere() -> Int32 {
    var device = AudioDeviceID(0)
    var size = UInt32(MemoryLayout<AudioDeviceID>.size)
    var address = AudioObjectPropertyAddress(
        mSelector: kAudioHardwarePropertyDefaultInputDevice,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: AudioObjectPropertyElement(0))
    guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &device) == noErr, device != 0 else { return -1 }
    var running: UInt32 = 0
    size = UInt32(MemoryLayout<UInt32>.size)
    address.mSelector = kAudioDevicePropertyDeviceIsRunningSomewhere
    guard AudioObjectGetPropertyData(device, &address, 0, nil, &size, &running) == noErr else { return -1 }
    return running != 0 ? 1 : 0
}

/// Bundle identifiers of the other apps using audio input right now, as a JSON
/// array, or `null` where macOS can't say (before 14.2). SilkScribe itself is
/// left out, so its own mic stream doesn't look like a call.
@_cdecl("ss_input_apps") public func ssInputApps() -> UnsafeMutablePointer<CChar>? {
    guard #available(macOS 14.2, *) else { return strdup("null") }
    return autoreleasepool { inputApps().map(jsonArray) ?? strdup("null") }
}

private func jsonArray(_ items: [String]) -> UnsafeMutablePointer<CChar>? {
    guard let data = try? JSONSerialization.data(withJSONObject: items), let text = String(data: data, encoding: .utf8) else { return strdup("null") }
    return strdup(text)
}

@available(macOS 14.2, *)
private func inputApps() -> [String]? {
    let system = AudioObjectID(kAudioObjectSystemObject)
    var address = AudioObjectPropertyAddress(
        mSelector: kAudioHardwarePropertyProcessObjectList,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain)
    var size: UInt32 = 0
    guard AudioObjectGetPropertyDataSize(system, &address, 0, nil, &size) == noErr else { return nil }
    var processes = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
    guard AudioObjectGetPropertyData(system, &address, 0, nil, &size, &processes) == noErr else { return nil }
    let me = getpid()
    var apps: [String] = []
    for process in processes {
        var running: UInt32 = 0
        var runningSize = UInt32(MemoryLayout<UInt32>.size)
        var runningAddress = AudioObjectPropertyAddress(
            mSelector: kAudioProcessPropertyIsRunningInput,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain)
        guard AudioObjectGetPropertyData(process, &runningAddress, 0, nil, &runningSize, &running) == noErr, running != 0 else { continue }
        var pid: pid_t = 0
        var pidSize = UInt32(MemoryLayout<pid_t>.size)
        var pidAddress = AudioObjectPropertyAddress(
            mSelector: kAudioProcessPropertyPID,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain)
        if AudioObjectGetPropertyData(process, &pidAddress, 0, nil, &pidSize, &pid) == noErr, pid == me { continue }
        var bundle: Unmanaged<CFString>?
        var bundleSize = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        var bundleAddress = AudioObjectPropertyAddress(
            mSelector: kAudioProcessPropertyBundleID,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain)
        guard AudioObjectGetPropertyData(process, &bundleAddress, 0, nil, &bundleSize, &bundle) == noErr,
              let id = bundle?.takeRetainedValue() as String?, !id.isEmpty else { continue }
        apps.append(id)
    }
    return apps
}

// While dictation records, the meeting's mic track is silenced so dictated words
// stay out of the meeting. Set from any thread; independent of the capture object.
private let micGateLock = NSLock()
private var micGated = false
@_cdecl("ss_capture_set_mic_gate") public func ssCaptureSetMicGate(_ gated: Bool) {
    micGateLock.lock(); micGated = gated; micGateLock.unlock()
}
private func isMicGated() -> Bool {
    micGateLock.lock(); defer { micGateLock.unlock() }
    return micGated
}

/// The newest aligned 16 kHz samples per source (0 = mic, 1 = computer audio),
/// kept for the live transcript. Reset on start, not stop, so the reader can drain
/// the tail after capture ends. Holds at most a minute; older audio is dropped.
final class LiveRing {
    private final class Channel {
        var samples = [Float]()
        var read = 0, available = 0
        var startFrame: Int64 = 0
    }

    private let lock = NSLock()
    private var channels = [Channel(), Channel()]
    private let limit: Int
    private var generation: UInt64 = 0

    init(limit: Int = 16000 * 60) {
        precondition(limit > 0)
        self.limit = limit
    }

    func reset() {
        lock.lock(); defer { lock.unlock() }
        generation &+= 1
        channels = [Channel(), Channel()]
    }

    /// Give the live worker time to drain its tail. Drop unconsumed audio even
    /// when preview is disabled, without touching a subsequent recording.
    func finish() {
        lock.lock()
        let finished = generation
        lock.unlock()
        DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + 10) {
            self.lock.lock(); defer { self.lock.unlock() }
            if self.generation == finished { self.channels = [Channel(), Channel()] }
        }
    }

    /// Copy only samples that survive the bounded history. A delayed source
    /// can have hours of leading silence. Never materialize that gap in RAM.
    func append(source: Int, frame: Int64, silence: Int, data: UnsafePointer<Float>, count: Int) {
        lock.lock(); defer { lock.unlock() }
        let channel = channels[source]
        if channel.samples.isEmpty { channel.samples = [Float](repeating: 0, count: limit) }
        let incoming = silence + count
        if channel.available == 0 { channel.startFrame = frame }
        let discard = max(0, channel.available + incoming - limit)
        channel.startFrame += Int64(discard)
        let dropped = min(discard, channel.available)
        channel.available -= dropped
        channel.read = (channel.read + dropped) % limit
        var write = (channel.read + channel.available) % limit
        let kept = min(limit, incoming)
        let audio = min(count, kept)
        channel.samples.withUnsafeMutableBufferPointer { dest in
            func copy(_ source: UnsafePointer<Float>?, _ length: Int) {
                var copied = 0
                while copied < length {
                    let n = min(limit - write, length - copied)
                    let target = dest.baseAddress! + write
                    if let source { target.update(from: source + copied, count: n) }
                    else { target.update(repeating: 0, count: n) }
                    copied += n
                    write = (write + n) % limit
                }
            }
            copy(nil, kept - audio)
            copy(data + (count - audio), audio)
        }
        channel.available += kept
    }

    func drain(source: Int, into out: UnsafeMutablePointer<Float>, capacity: Int, startFrame: UnsafeMutablePointer<Int64>) -> Int {
        lock.lock(); defer { lock.unlock() }
        let channel = channels[source]
        let count = min(capacity, channel.available)
        guard count > 0 else { return 0 }
        startFrame.pointee = channel.startFrame
        let first = min(count, limit - channel.read)
        channel.samples.withUnsafeBufferPointer { src in
            out.update(from: src.baseAddress! + channel.read, count: first)
            if count > first { (out + first).update(from: src.baseAddress!, count: count - first) }
        }
        channel.read = (channel.read + count) % limit
        channel.available -= count
        channel.startFrame += Int64(count)
        return count
    }
}
private let liveRing = LiveRing()
@_cdecl("ss_capture_read_live") public func ssCaptureReadLive(_ source: Int32, _ out: UnsafeMutablePointer<Float>, _ capacity: Int, _ startFrame: UnsafeMutablePointer<Int64>) -> Int {
    guard source == 0 || source == 1, capacity > 0 else { return 0 }
    return liveRing.drain(source: Int(source), into: out, capacity: capacity, startFrame: startFrame)
}

@available(macOS 13.0, *)
private final class MeetingCapture: NSObject, SCStreamOutput, SCStreamDelegate {
    let queue = DispatchQueue(label: "app.silkscribe.meeting.audio")
    let engine = AVAudioEngine()
    var stream: SCStream?
    var micFile: AVAudioFile?
    var systemFile: AVAudioFile?
    var started = ProcessInfo.processInfo.systemUptime
    var pausedAt: Double?
    var pausedDuration = 0.0
    var error: String?
    var waitingForAudio = true
    // Count actual 16 kHz samples. Never count pause gaps or intentional dictation gating.
    var silentMicFrames = 0
    var microphoneLevel = 0.0
    var systemLevel = 0.0
    var lastMicrophoneBuffer = ProcessInfo.processInfo.systemUptime
    var lastSystemBuffer = ProcessInfo.processInfo.systemUptime
    let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16000, channels: 1, interleaved: false)!
    var micFrames: AVAudioFramePosition = 0
    var systemFrames: AVAudioFramePosition = 0
    var finished = false
    var stopping = false
    let path: String
    init(path: String) { self.path = path }
    var elapsed: Double { max(0, (pausedAt ?? ProcessInfo.processInfo.systemUptime) - started - pausedDuration) }
    func start(system: Bool, device: AudioDeviceID?, app: String?) async throws {
        guard await AVCaptureDevice.requestAccess(for: .audio) else { throw NSError(domain:"SilkScribe",code:1,userInfo:[NSLocalizedDescriptionKey:"Allow microphone access in System Settings → Privacy & Security → Microphone."]) }
        micFile = try AVAudioFile(forWriting: URL(fileURLWithPath: path + ".mic.wav"), settings: format.settings)
        systemFile = try AVAudioFile(forWriting: URL(fileURLWithPath: path + ".system.wav"), settings: format.settings)
        let input = engine.inputNode
        if var device = device, let unit = input.audioUnit {
            let status = AudioUnitSetProperty(unit, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &device, UInt32(MemoryLayout<AudioDeviceID>.size))
            if status != noErr { throw NSError(domain:NSOSStatusErrorDomain,code:Int(status),userInfo:[NSLocalizedDescriptionKey:"That microphone isn't available."]) }
        }
        // A mic-only note needs no playback reference. VoiceProcessingIO can
        // return zero-filled buffers when that reference has no sample clock.
        // Keep echo cancellation when mixing the mic with a separate call track.
        if system {
            try input.setVoiceProcessingEnabled(true)
            if #available(macOS 14.0, *) {
                input.voiceProcessingOtherAudioDuckingConfiguration = AVAudioVoiceProcessingOtherAudioDuckingConfiguration(enableAdvancedDucking: false, duckingLevel: .min)
            }
        }
        let sourceFormat = input.outputFormat(forBus: 0)
        guard sourceFormat.sampleRate > 0, let converter = AVAudioConverter(from: sourceFormat, to: format) else { throw NSError(domain:"SilkScribe",code:2,userInfo:[NSLocalizedDescriptionKey:"The microphone format is unavailable."]) }
        input.installTap(onBus: 0, bufferSize: 2048, format: sourceFormat) { [weak self] buffer, when in
            guard let self = self else { return }
            let capacity = AVAudioFrameCount(ceil(Double(buffer.frameLength) * 16000 / sourceFormat.sampleRate)) + 32
            guard let output = AVAudioPCMBuffer(pcmFormat:self.format,frameCapacity:capacity) else { return }
            var supplied = false
            var conversionError: NSError?
            converter.convert(to:output,error:&conversionError) { _, status in
                if supplied { status.pointee = .noDataNow; return nil }
                supplied = true; status.pointee = .haveData; return buffer
            }
            let time = when.isHostTimeValid ? AVAudioTime.seconds(forHostTime:when.hostTime) + Double(buffer.frameLength)/sourceFormat.sampleRate : ProcessInfo.processInfo.systemUptime
            self.queue.async { if let e = conversionError { self.error = e.localizedDescription } else { self.write(output, microphone:true, time:time) } }
        }
        started = ProcessInfo.processInfo.systemUptime
        try engine.start()
        if system {
            do {
                let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
                guard let display = content.displays.first else { throw NSError(domain:"SilkScribe",code:3,userInfo:[NSLocalizedDescriptionKey:"No display found for capturing computer audio."]) }
                let config = SCStreamConfiguration()
                config.capturesAudio = true
                config.excludesCurrentProcessAudio = true
                config.sampleRate = 16000
                config.channelCount = 1
                config.width = 2; config.height = 2
                config.minimumFrameInterval = CMTime(value:1,timescale:1)
                // Capture just the call app when asked (and running), so other
                // apps' sounds stay out; otherwise everything on the display.
                let filter: SCContentFilter
                if let bundle = app, let target = content.applications.first(where: { $0.bundleIdentifier == bundle }) {
                    filter = SCContentFilter(display:display,including:[target],exceptingWindows:[])
                } else {
                    filter = SCContentFilter(display:display,excludingApplications:[],exceptingWindows:[])
                }
                let stream = SCStream(filter:filter,configuration:config,delegate:self)
                self.stream = stream
                try stream.addStreamOutput(self,type:.audio,sampleHandlerQueue:queue)
                try await stream.startCapture()
            } catch {
                engine.inputNode.removeTap(onBus:0); engine.stop()
                throw error
            }
        }
    }
    func write(_ buffer: AVAudioPCMBuffer, microphone: Bool, time: Double) {
        guard !finished, pausedAt == nil, buffer.frameLength > 0, let data = buffer.floatChannelData?[0] else { return }
        let gated = microphone && isMicGated()
        if gated {
            // Silence rather than skip, so the two tracks stay aligned.
            memset(data, 0, Int(buffer.frameLength) * MemoryLayout<Float>.size)
        }
        let received = ProcessInfo.processInfo.systemUptime
        if microphone { lastMicrophoneBuffer = received } else { lastSystemBuffer = received }
        let level = sqrt((0..<Int(buffer.frameLength)).reduce(Float(0)) { $0 + data[$1]*data[$1] } / Float(buffer.frameLength))
        if microphone { microphoneLevel = Double(min(1,level*5)) } else { systemLevel = Double(min(1,level*5)) }
        let target = max(0, AVAudioFramePosition((time-started-pausedDuration)*16000) - AVAudioFramePosition(buffer.frameLength))
        let current = microphone ? micFrames : systemFrames
        do {
            let file = microphone ? micFile : systemFile
            let silence = max(0,target-current)
            var gap = silence
            while gap > 0 {
                let count = AVAudioFrameCount(min(gap,16000))
                let silence = AVAudioPCMBuffer(pcmFormat:format,frameCapacity:count)!
                silence.frameLength = count
                memset(silence.floatChannelData![0],0,Int(count)*MemoryLayout<Float>.size)
                try file?.write(from:silence); gap -= AVAudioFramePosition(count)
            }
            try file?.write(from:buffer)
            if microphone && file != nil {
                waitingForAudio = false
                silentMicFrames = !gated && level == 0 ? silentMicFrames + Int(buffer.frameLength) : 0
            }
            liveRing.append(source: microphone ? 0 : 1, frame: current, silence: Int(silence), data: data, count: Int(buffer.frameLength))
            if microphone { micFrames = max(current,target)+AVAudioFramePosition(buffer.frameLength) } else { systemFrames = max(current,target)+AVAudioFramePosition(buffer.frameLength) }
        } catch {
            self.error = "Recording paused — couldn't save audio: " + error.localizedDescription
            pausedAt = ProcessInfo.processInfo.systemUptime
            microphoneLevel = 0; systemLevel = 0
        }
    }
    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .audio, sampleBuffer.isValid, let description = sampleBuffer.formatDescription else { return }
        let inputFormat = AVAudioFormat(cmAudioFormatDescription:description)
        guard let input = AVAudioPCMBuffer(pcmFormat:inputFormat,frameCapacity:AVAudioFrameCount(sampleBuffer.numSamples)) else { return }
        input.frameLength = input.frameCapacity
        let status = CMSampleBufferCopyPCMDataIntoAudioBufferList(sampleBuffer,at:0,frameCount:Int32(sampleBuffer.numSamples),into:input.mutableAudioBufferList)
        guard status == noErr else { error = "Computer audio could not be decoded."; return }
        let pts = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sampleBuffer))
        let time = pts.isFinite ? pts + Double(input.frameLength)/inputFormat.sampleRate : ProcessInfo.processInfo.systemUptime
        if inputFormat == format { write(input,microphone:false,time:time); return }
        guard let converter = AVAudioConverter(from:inputFormat,to:format), let output = AVAudioPCMBuffer(pcmFormat:format,frameCapacity:input.frameCapacity*2) else { return }
        var used=false;var e:NSError?
        converter.convert(to:output,error:&e) { _,status in if used {status.pointee = .noDataNow;return nil};used=true;status.pointee = .haveData;return input }
        if let e=e {error=e.localizedDescription} else {write(output,microphone:false,time:time)}
    }
    func stream(_ stream: SCStream, didStopWithError error: Error) { queue.async { self.error = "Computer audio stopped: " + error.localizedDescription } }
    func stop() async throws {
        if let stream=stream { do { try await stream.stopCapture() } catch { queue.sync { self.error=error.localizedDescription } } }
        engine.inputNode.removeTap(onBus:0); engine.stop()
        queue.sync { if pausedAt == nil { pausedAt=ProcessInfo.processInfo.systemUptime }; finished=true; micFile=nil;systemFile=nil }
        defer { liveRing.finish() }
        try mixMeetingAudio(path: path, format: format)
    }
}

/// Reuse three fixed buffers. Explicitly zero the unread suffix of the shorter
/// source each pass so a stopped microphone cannot replay stale audio.
func mixMeetingAudio(path: String, format: AVAudioFormat) throws {
    let mic = try AVAudioFile(forReading: URL(fileURLWithPath: path + ".mic.wav"))
    let system = try AVAudioFile(forReading: URL(fileURLWithPath: path + ".system.wav"))
    let output = try AVAudioFile(forWriting: URL(fileURLWithPath: path), settings: format.settings)
    guard let a = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 16000),
          let b = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 16000),
          let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 16000),
          let x = a.floatChannelData?[0], let y = b.floatChannelData?[0],
          let mixed = out.floatChannelData?[0] else { throw CocoaError(.fileWriteUnknown) }
    func readTrack(_ source: AVAudioFile, into buffer: AVAudioPCMBuffer) throws {
        let expected = AVAudioFrameCount(min(Int64(buffer.frameCapacity), source.length - source.framePosition))
        buffer.frameLength = 0
        guard expected > 0 else { return }
        try source.read(into: buffer, frameCount: expected)
        // A partial read before EOF must not shift one source relative to the
        // other. Reuse the output storage as scratch until both inputs align.
        while buffer.frameLength < expected {
            try source.read(into: out, frameCount: expected - buffer.frameLength)
            guard out.frameLength > 0 else { throw CocoaError(.fileReadCorruptFile) }
            (buffer.floatChannelData![0] + Int(buffer.frameLength)).update(from: mixed, count: Int(out.frameLength))
            buffer.frameLength += out.frameLength
        }
    }
    while mic.framePosition < mic.length || system.framePosition < system.length {
        try readTrack(mic, into: a)
        try readTrack(system, into: b)
        let frames = max(a.frameLength, b.frameLength)
        guard frames > 0 else { throw CocoaError(.fileReadCorruptFile) }
        out.frameLength = frames
        if a.frameLength < frames { (x + Int(a.frameLength)).update(repeating: 0, count: Int(frames - a.frameLength)) }
        if b.frameLength < frames { (y + Int(b.frameLength)).update(repeating: 0, count: Int(frames - b.frameLength)) }
        // Unity gain through ordinary speech. A continuous soft knee keeps
        // louder overlapping peaks distinct instead of clipping both to 1.
        for i in 0..<Int(frames) {
            let value = x[i] + y[i]
            guard value.isFinite else { throw CocoaError(.fileReadCorruptFile) }
            let excess = abs(value) - 0.75
            mixed[i] = excess <= 0 ? value : copysignf(0.75 + excess / (1 + 4 * excess), value)
        }
        try output.write(from: out)
    }
}
private var capture: AnyObject?
@_cdecl("ss_capture_call") public func ssCaptureCall(_ json: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar>? {
    // Called from Rust threads, which have no autorelease pool: without one,
    // each call's Foundation objects pile up for the thread's lifetime.
    return autoreleasepool { () -> UnsafeMutablePointer<CChar>? in
        guard let data=String(cString:json).data(using:.utf8),let request=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any] else {return response(["error":"Invalid capture request"])}
        guard #available(macOS 13.0, *) else {return response(["error":"Meeting recording needs macOS 13 or later."])}
        let operation=request["operation"] as? String ?? "status"
        if operation=="devices" {
            var size:UInt32=0
            var address=AudioObjectPropertyAddress(mSelector:kAudioHardwarePropertyDevices,mScope:kAudioObjectPropertyScopeGlobal,mElement:kAudioObjectPropertyElementMain)
            AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject),&address,0,nil,&size)
            var devices=[AudioDeviceID](repeating:0,count:Int(size)/MemoryLayout<AudioDeviceID>.size)
            AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject),&address,0,nil,&size,&devices)
            let results:[[String:String]]=devices.compactMap { device in
                var streams=AudioObjectPropertyAddress(mSelector:kAudioDevicePropertyStreams,mScope:kAudioDevicePropertyScopeInput,mElement:kAudioObjectPropertyElementMain)
                var bytes:UInt32=0; AudioObjectGetPropertyDataSize(device,&streams,0,nil,&bytes)
                guard bytes>0 else {return nil}
                var property=AudioObjectPropertyAddress(mSelector:kAudioObjectPropertyName,mScope:kAudioObjectPropertyScopeGlobal,mElement:kAudioObjectPropertyElementMain)
                var name:CFString="Microphone" as CFString;var length=UInt32(MemoryLayout<CFString>.size)
                AudioObjectGetPropertyData(device,&property,0,nil,&length,&name)
                return ["id":String(device),"name":name as String]
            }
            return response(["devices":results])
        }
        if operation=="start" {
            guard capture==nil,let path=request["path"] as? String else {return response(["error":"A recording is already active."])}
            liveRing.reset()
            let instance=MeetingCapture(path:path);capture=instance
            let semaphore=DispatchSemaphore(value:0);var failure:String?
            Task { do {try await instance.start(system:request["system"] as? Bool ?? true,device:(request["device"] as? String).flatMap(UInt32.init),app:request["app"] as? String)} catch {failure=error.localizedDescription};semaphore.signal() }
            semaphore.wait()
            if let failure=failure {capture=nil;return response(["error":failure])}
            return response(["ok":true])
        }
        guard let instance=capture as? MeetingCapture else {return response(["error":"No meeting capture is running."])}
        if operation=="pause" { instance.queue.sync {if instance.pausedAt==nil {instance.pausedAt=ProcessInfo.processInfo.systemUptime}} }
        if operation=="resume" { instance.queue.sync {if let time=instance.pausedAt {
            let now = ProcessInfo.processInfo.systemUptime
            instance.pausedDuration += now-time;instance.pausedAt=nil
            instance.waitingForAudio = true
            instance.silentMicFrames = 0
            instance.microphoneLevel = 0; instance.systemLevel = 0
            instance.lastMicrophoneBuffer=now;instance.lastSystemBuffer=now;instance.error=nil
        }} }
        if operation=="stop" {
            let semaphore=DispatchSemaphore(value:0);var failure:String?
            Task { do {try await instance.stop()} catch {failure=error.localizedDescription};semaphore.signal() };semaphore.wait();capture=nil
            if let failure=failure {return response(["error":failure])}
            return response(["ok":true])
        }
        return instance.queue.sync {
            let now = ProcessInfo.processInfo.systemUptime
            let paused = instance.pausedAt != nil
            let microphoneStalled = !paused && now-instance.lastMicrophoneBuffer > 3
            let microphoneLevel = paused || microphoneStalled ? 0 : instance.microphoneLevel
            let systemLevel = paused || now-instance.lastSystemBuffer > 3 ? 0 : instance.systemLevel
            let error = instance.error ?? (microphoneStalled ? "The microphone stopped sending audio. Check your input, then pause and resume." : nil)
            let noSignal = !paused && !microphoneStalled && instance.silentMicFrames >= 3 * 16000
            return response(["mic_silent":noSignal,"waiting_for_audio":instance.waitingForAudio,"seconds":instance.elapsed,"paused":paused,"microphone_level":microphoneLevel,"system_level":systemLevel,"mic_gated":isMicGated(),"error":error as Any? ?? NSNull()])
        }
    }
}
