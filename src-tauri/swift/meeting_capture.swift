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

/// Capture timestamps, not queue arrival times, own the microphone exclusion.
/// Keep a bounded ledger for delayed buffers. A timestamp older than discarded
/// history is ambiguous and must be excluded.
private struct PrivateIntervals {
    var open: Double?
    var expiredBefore = -Double.infinity
    var closed = [Range<Double>]()
    mutating func set(_ gated: Bool, at time: Double) {
        if gated {
            if open == nil { open = time }
        } else if let start = open {
            closed.append(start..<max(start, time))
            open = nil
            if closed.count > 256 { expiredBefore = closed.removeFirst().upperBound }
        }
    }

    func muted(from: Double, rate: Double, count: Int, trusted: Bool, since: Double) -> [Range<Int>] {
        let end = from + Double(count) / rate
        if !trusted && (open != nil || (closed.last?.upperBound ?? expiredBefore) > since) {
            return [0..<count]
        }
        var excluded = [Range<Int>]()
        func intersect(_ lo: Double, _ hi: Double) {
            guard lo < end && hi > from else {return}
            let a = max(0, Int(((max(lo,from) - from) * rate).rounded(.down)))
            let b = min(count, Int(((min(hi,end) - from) * rate).rounded(.up)))
            if b > a {excluded.append(a..<b)}
        }
        intersect(-.infinity, expiredBefore)
        if let start = open { intersect(start, .infinity) }
        for range in closed.reversed() {
            if range.upperBound <= from {break}
            intersect(range.lowerBound, range.upperBound)
        }
        return excluded
    }
}
private let micGateLock = NSLock()
private var privateIntervals = PrivateIntervals()
private func gateSnapshot() -> PrivateIntervals {
    micGateLock.lock(); defer {micGateLock.unlock()}
    return privateIntervals
}
private func gateTransition(_ gated: Bool, at time: Double) {
    micGateLock.lock(); defer {micGateLock.unlock()}
    privateIntervals.set(gated, at: time)
}
@_cdecl("ss_capture_set_mic_gate") public func ssCaptureSetMicGate(_ gated: Bool) {
    gateTransition(gated, at: ProcessInfo.processInfo.systemUptime)
}
private func isMicGated() -> Bool { gateSnapshot().open != nil }

/// Zero every channel before resampling so that private samples cannot leak
/// through the converter's delayed filter response.
private func exclude(_ buffer: AVAudioPCMBuffer, _ ranges: [Range<Int>]) {
    guard !ranges.isEmpty else {return}
    let stride = Int(buffer.format.streamDescription.pointee.mBytesPerFrame)
    for channel in UnsafeMutableAudioBufferListPointer(buffer.mutableAudioBufferList) {
        guard let start = channel.mData else {continue}
        for range in ranges {
            memset(start.advanced(by: range.lowerBound * stride), 0, range.count * stride)
        }
    }
}

/// Half-open sample placement. Cursor counts accepted output including real
/// gaps. Clocks remain independent for each source and pauses never advance it.
private struct SamplePlacement {
    let trim: Int64
    let silence: Int64
    let end: Int64
    init?(offset: Double, cursor: Int64, count: Int64, beforeResume: Int64) {
        guard offset.isFinite, abs(offset) < Double(Int64.max / 2) else {return nil}
        let target = Int64(offset.rounded())
        trim = max(0, cursor - target, beforeResume)
        guard trim < count else {return nil}
        silence = max(0, target + trim - cursor)
        end = cursor + silence + count - trim
    }
}

private final class AudioConversion {
    var converter: AVAudioConverter?
    var sourceFrames: Int64 = 0
    var converted: Int64 = 0
    var end: Double?
    var trusted = true

    func reset() {
        converter = nil
        sourceFrames = 0
        converted = 0
        end = nil
        trusted = true
    }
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

// Source attribution uses the same contiguous sample timeline as the two
// recordings. Keep only four seconds of already computed RMS values. Never
// infer a remote speaker from the microphone, gated audio or a missing track.
private struct ScreenActivity {
    struct Bin {
        var index: Int64 = -1
        var mic = 0, remote = 0
        var peakMic: Float = 0, peakRemote: Float = 0
        var uncertain = false
    }
    private var bins = Array(repeating: Bin(), count: 40)

    mutating func record(microphone: Bool, end: Int64, count: Int, level: Float, trusted: Bool) {
        var frame = max(0, end - Int64(count))
        while frame < end {
            let index = frame / 1600
            let slot = Int(index % Int64(bins.count))
            let next = min(end, (index + 1) * 1600)
            let frames = Int(next - frame)
            frame = next
            if bins[slot].index < index { bins[slot] = Bin(index: index) }
            guard bins[slot].index == index else { continue }
            if !trusted { bins[slot].uncertain = true }
            if microphone {
                bins[slot].mic += frames
                bins[slot].peakMic = max(bins[slot].peakMic, level)
            } else {
                bins[slot].remote += frames
                bins[slot].peakRemote = max(bins[slot].peakRemote, level)
            }
        }
    }

    func remoteOnly(at seconds: Double) -> Bool {
        // Ignore the latest partial bin and leave 100 ms for conversion.
        guard seconds.isFinite, seconds >= 0.5, seconds < 1e9 else { return false }
        let end = Int64(seconds * 10) - 1
        var active = 0
        for index in (end - 4)..<end {
            let b = bins[Int(index % Int64(bins.count))]
            guard b.index == index, !b.uncertain, b.mic >= 1440, b.remote >= 1440,
                  b.peakMic < 0.005, b.peakMic < max(0.001, b.peakRemote * 0.35) else { return false }
            if b.peakRemote >= 0.003 { active += 1 }
        }
        return active >= 2
    }
}

private func scopedCallIndex(_ bundle: String?, candidates: [String]) throws -> Int? {
    guard let bundle else { return nil }
    guard !bundle.isEmpty, let index = candidates.firstIndex(of: bundle),
          candidates.lastIndex(of: bundle) == index else {
        throw NSError(domain: "SilkScribe", code: 4, userInfo: [NSLocalizedDescriptionKey:
            "The selected call app is unavailable or ambiguous. Choose the app again or record with the microphone only."])
    }
    return index
}

@available(macOS 13.0, *)
private final class MeetingCapture: NSObject, SCStreamOutput, SCStreamDelegate {
    let queue = DispatchQueue(label: "app.silkscribe.meeting.audio")
    let engine = AVAudioEngine()
    var stream: SCStream?
    var scopedProcess: pid_t?
    var micFile: AVAudioFile?
    var systemFile: AVAudioFile?
    var started = ProcessInfo.processInfo.systemUptime
    var eligibleSince = 0.0
    // A slow volume or stalled writer cannot accumulate unbounded tap buffers.
    private let pendingMic = DispatchSemaphore(value: 64)
    private let pendingFault = DispatchSemaphore(value: 1)
    let micConversion = AudioConversion()
    let systemConversion = AudioConversion()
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
    var screenActivity = ScreenActivity()
    var micFrames: AVAudioFramePosition = 0
    var systemFrames: AVAudioFramePosition = 0
    var finished = false
    var stopping = false
    let path: String
    init(path: String) { self.path = path }
    var elapsed: Double { max(0, (pausedAt ?? ProcessInfo.processInfo.systemUptime) - started - pausedDuration) }
    func start(system: Bool, device: AudioDeviceID?, app: String?) async throws {
        guard await AVCaptureDevice.requestAccess(for: .audio) else { throw NSError(domain:"SilkScribe",code:1,userInfo:[NSLocalizedDescriptionKey:"Allow microphone access in System Settings → Privacy & Security → Microphone."]) }
        // Resolve the selected source before installing a tap or creating files.
        // A vanished call app must not leave a partial microphone recording.
        let filter: SCContentFilter?
        if system {
            let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
            guard let display = content.displays.first else { throw NSError(domain:"SilkScribe",code:3,userInfo:[NSLocalizedDescriptionKey:"No display found for capturing computer audio."]) }
            if let index = try scopedCallIndex(app, candidates: content.applications.map(\.bundleIdentifier)) {
                let target = content.applications[index]
                scopedProcess = target.processID
                filter = SCContentFilter(display:display,including:[target],exceptingWindows:[])
            } else {
                filter = SCContentFilter(display:display,excludingApplications:[],exceptingWindows:[])
            }
        } else {
            filter = nil
        }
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
        guard sourceFormat.sampleRate > 0, AVAudioConverter(from: sourceFormat, to: format) != nil else { throw NSError(domain:"SilkScribe",code:2,userInfo:[NSLocalizedDescriptionKey:"The microphone format is unavailable."]) }
        input.installTap(onBus: 0, bufferSize: 2048, format: sourceFormat) { [weak self] buffer, when in
            guard let self else {return}
            guard self.pendingMic.wait(timeout:.now()) == .success else {
                self.signalWriterOverrun()
                return
            }
            guard let snapshot = buffer.copy() as? AVAudioPCMBuffer else {
                self.pendingMic.signal()
                self.signalWriterOverrun()
                return
            }
            let trusted = when.isHostTimeValid
            let start = trusted ? AVAudioTime.seconds(forHostTime:when.hostTime)
                : ProcessInfo.processInfo.systemUptime - Double(buffer.frameLength) / sourceFormat.sampleRate
            self.queue.async {
                defer {self.pendingMic.signal()}
                self.process(snapshot, microphone:true, start:start, trusted:trusted)
            }
        }
        started = ProcessInfo.processInfo.systemUptime
        try engine.start()
        if let filter {
            do {
                let config = SCStreamConfiguration()
                config.capturesAudio = true
                config.excludesCurrentProcessAudio = true
                config.sampleRate = 16000
                config.channelCount = 1
                config.width = 2; config.height = 2
                config.minimumFrameInterval = CMTime(value:1,timescale:1)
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
    func signalWriterOverrun() {
        guard pendingFault.wait(timeout:.now()) == .success else {return}
        queue.async {
            defer {self.pendingFault.signal()}
            guard !self.finished && self.pausedAt == nil else {return}
            self.pause(at: ProcessInfo.processInfo.systemUptime)
            self.error = "Recording paused because the microphone writer fell behind. Resume to try again."
        }
    }

    // All mutation and conversion is serialized with pause/resume and durable
    // writes. A source timestamp is the position of its first input sample.
    func process(_ input: AVAudioPCMBuffer, microphone: Bool, start: Double, trusted: Bool) {
        guard !finished, pausedAt == nil, input.frameLength > 0,
              start.isFinite, input.format.sampleRate > 0 else {return}
        let source = microphone ? micConversion : systemConversion
        let rate = input.format.sampleRate
        let end = start + Double(input.frameLength) / rate
        // A buffer without a capture timestamp cannot be proven to come
        // from the resumed take. Never backfill a paused interval.
        guard trusted || eligibleSince == 0 else {return}
        let eligible = max(started, eligibleSince)
        guard end > eligible else {return}
        if start < eligible {
            let count = min(Int(input.frameLength), Int(((eligible - start) * rate).rounded(.up)))
            exclude(input, [0..<count])
        }
        if microphone {
            exclude(input, gateSnapshot().muted(from: start, rate: rate,
                count: Int(input.frameLength), trusted: trusted, since: started))
        }
        if let converter = source.converter,
           converter.inputFormat != input.format || abs((source.end ?? start) - start) > 0.002 {
            flush(microphone: microphone)
        }
        if input.format == format {
            write(input, microphone: microphone, time: end, trusted: trusted)
            return
        }
        if source.converter == nil {source.converter = AVAudioConverter(from: input.format, to: format)}
        guard source.converter != nil else {error = "Audio format conversion failed.";return}
        source.end = end
        source.trusted = trusted
        source.sourceFrames += Int64(input.frameLength)
        convert(input, microphone: microphone)
    }

    func convert(_ input: AVAudioPCMBuffer?, microphone: Bool) {
        let source = microphone ? micConversion : systemConversion
        guard let converter = source.converter, let end = source.end else {return}
        let expected = Int64((Double(source.sourceFrames) * 16000 / converter.inputFormat.sampleRate).rounded())
        var supplied = false
        repeat {
            let remaining = expected - source.converted
            let capacity = AVAudioFrameCount(max(256, remaining + 128))
            guard let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else {
                error = "Could not prepare the audio converter."; return
            }
            var conversionError: NSError?
            let result = converter.convert(to: output, error: &conversionError) { _, state in
                guard let input else {state.pointee = .endOfStream; return nil}
                if supplied {state.pointee = .noDataNow; return nil}
                supplied = true; state.pointee = .haveData; return input
            }
            if let conversionError {error = conversionError.localizedDescription;return}
            output.frameLength = min(output.frameLength, AVAudioFrameCount(max(0,remaining)))
            guard output.frameLength > 0 else {return}
            source.converted += Int64(output.frameLength)
            let time = end - Double(expected - source.converted) / 16000
            write(output, microphone: microphone, time: time, trusted: source.trusted)
            if result != .haveData || source.converted >= expected {return}
        } while true
    }

    func flush(microphone: Bool) {
        convert(nil, microphone: microphone)
        (microphone ? micConversion : systemConversion).reset()
    }

    func pause(at time: Double) {
        guard pausedAt == nil else {return}
        flush(microphone:true)
        flush(microphone:false)
        pausedAt = time
        screenActivity = ScreenActivity()
        silentMicFrames = 0
        microphoneLevel = 0
        systemLevel = 0
    }

    func resume(at time: Double) {
        guard let pause = pausedAt else {return}
        pausedDuration += time - pause
        eligibleSince = time
        pausedAt = nil
        waitingForAudio = true
        silentMicFrames = 0
        microphoneLevel = 0
        systemLevel = 0
        lastMicrophoneBuffer = time
        lastSystemBuffer = time
        error = nil
    }

    /// Place exactly one copy of each sample on the recording timeline. Source
    /// clock drift appears as occasional one-sample overlaps or gaps, never an
    /// unbounded offset between the microphone and the call.
    func write(_ buffer: AVAudioPCMBuffer, microphone: Bool, time: Double, trusted: Bool = true) {
        guard !finished, pausedAt == nil, time.isFinite, buffer.frameLength > 0,
              let data = buffer.floatChannelData?[0] else { return }
        let first = time - Double(buffer.frameLength) / 16000
        let current = microphone ? micFrames : systemFrames
        let offset = (first - started - pausedDuration) * 16000
        guard abs(offset) < Double(Int64.max / 2) else {error = "Invalid audio timestamp.";return}
        let beforeResume = AVAudioFramePosition(((max(started, eligibleSince) - first) * 16000).rounded())
        guard let placement = SamplePlacement(offset: offset, cursor: current,
                count: Int64(buffer.frameLength), beforeResume: beforeResume) else {return}
        let trim = placement.trim
        if trim > 0 {
            buffer.frameLength -= AVAudioFrameCount(trim)
            memmove(data, data + Int(trim), Int(buffer.frameLength) * MemoryLayout<Float>.size)
        }
        let from = first + Double(trim) / 16000
        let excluded = microphone ? gateSnapshot().muted(from: from, rate: 16000,
            count: Int(buffer.frameLength), trusted: trusted, since: started) : []
        exclude(buffer, excluded)
        let gated = !excluded.isEmpty
        let received = ProcessInfo.processInfo.systemUptime
        if microphone { lastMicrophoneBuffer = received } else { lastSystemBuffer = received }
        let level = sqrt((0..<Int(buffer.frameLength)).reduce(Float(0)) { $0 + data[$1]*data[$1] } / Float(buffer.frameLength))
        guard level.isFinite else {error = "Invalid audio samples.";return}
        if microphone { microphoneLevel = Double(min(1,level*5)) } else { systemLevel = Double(min(1,level*5)) }
        do {
            let file = microphone ? micFile : systemFile
            let silence = placement.silence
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
            screenActivity.record(microphone: microphone, end: placement.end,
                count: Int(buffer.frameLength), level: level, trusted: trusted && !gated)
            liveRing.append(source: microphone ? 0 : 1, frame: current, silence: Int(silence), data: data, count: Int(buffer.frameLength))
            if microphone {micFrames = placement.end} else {systemFrames = placement.end}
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
        let start = pts.isFinite ? pts : ProcessInfo.processInfo.systemUptime - Double(input.frameLength)/inputFormat.sampleRate
        process(input, microphone:false, start:start, trusted:pts.isFinite)
    }
    func stream(_ stream: SCStream, didStopWithError error: Error) { queue.async { self.error = "Computer audio stopped: " + error.localizedDescription } }
    func stop() async throws {
        if let stream=stream { do { try await stream.stopCapture() } catch { queue.sync { self.error=error.localizedDescription } } }
        engine.inputNode.removeTap(onBus:0); engine.stop()
        queue.sync { pause(at:ProcessInfo.processInfo.systemUptime); finished=true; micFile=nil;systemFile=nil }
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
            if let pid = instance.scopedProcess { return response(["ok":true,"pid":pid]) }
            return response(["ok":true])
        }
        guard let instance=capture as? MeetingCapture else {return response(["error":"No meeting capture is running."])}
        if operation=="pause" { instance.queue.sync { instance.pause(at: ProcessInfo.processInfo.systemUptime) } }
        if operation=="resume" { instance.queue.sync { instance.resume(at: ProcessInfo.processInfo.systemUptime) } }
        if operation=="stop" {
            let semaphore=DispatchSemaphore(value:0);var failure:String?
            Task { do {try await instance.stop()} catch {failure=error.localizedDescription};semaphore.signal() };semaphore.wait();capture=nil
            if let failure=failure {return response(["error":failure])}
            return response(["ok":true])
        }
        return instance.queue.sync {
            let now = ProcessInfo.processInfo.systemUptime
            if operation == "screenTiming" {
                guard let host = request["host"] as? Double,
                      host >= max(instance.started, instance.eligibleSince), host <= now,
                      now - host <= 4, !instance.waitingForAudio, instance.pausedAt == nil,
                      instance.error == nil, !instance.finished, !isMicGated() else {
                    return response(["valid":false])
                }
                let t = host - instance.started - instance.pausedDuration
                return response(["seconds":t, "remote":instance.screenActivity.remoteOnly(at:t)])
            }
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
