use cpal::{
    traits::{DeviceTrait, HostTrait, StreamTrait},
    Device, Sample, SizedSample,
};
use crossbeam_channel::{bounded, Receiver, Sender};
use std::{
    io::Error,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc, Arc, Mutex,
    },
    time::{Duration, Instant},
};

use super::retention::{Detector, Retention};
use crate::audio_toolkit::{
    audio::{AudioVisualiser, FrameResampler, RecordedTake},
    constants, VoiceActivityDetector,
};

const START_TIMEOUT: Duration = Duration::from_millis(1500);
const STOP_TIMEOUT: Duration = Duration::from_millis(1450);
const DRAIN_TIMEOUT: Duration = Duration::from_millis(400);
const MAX_CALLBACK_FRAMES: usize = 16_384;
// 5.46 s of slack for 256-frame callbacks at 48 kHz, about 1 MiB of mono
// samples in that case. This is capacity, never a delay before processing.
// The generation, stop boundary and gap checks apply even with a backlog.
const AUDIO_QUEUE: usize = 1024;

// Core Audio can report a device buffer near u32::MAX frames even
// while delivering 512 samples at a time. CPAL converts that sentinel to
// almost 25 hours at 48 kHz. No callback older than the stop drain budget
// can finish a take. Use the delivered buffer span in that case.
fn input_latency(reported: Option<Duration>, frames: usize, rate: f64) -> Duration {
    let span = Duration::from_secs_f64(frames as f64 / rate);
    reported
        .filter(|d| *d <= DRAIN_TIMEOUT)
        .unwrap_or(span)
        .max(span)
}

enum Cmd {
    Start(Instant, Sender<Result<(), String>>),
    Stop(Instant, Sender<Result<RecordedTake, String>>),
    Snapshot(usize, Sender<(usize, Vec<f32>)>),
    Cancel,
    Shutdown(Sender<()>),
}

struct AudioChunk {
    generation: u64,
    offset: u64,
    first: Instant,
    samples: Vec<f32>,
}

#[derive(Default)]
struct CaptureClock {
    generation: AtomicU64,
    failed: AtomicBool,
    overflow: AtomicU64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ResolvedSampleFormat {
    I8,
    I16,
    I24,
    I32,
    I64,
    U8,
    U16,
    U32,
    U64,
    F32,
    F64,
}

impl ResolvedSampleFormat {
    fn label(self) -> &'static str {
        match self {
            Self::I8 => "i8",
            Self::I16 => "i16",
            Self::I24 => "i24",
            Self::I32 => "i32",
            Self::I64 => "i64",
            Self::U8 => "u8",
            Self::U16 => "u16",
            Self::U32 => "u32",
            Self::U64 => "u64",
            Self::F32 => "f32",
            Self::F64 => "f64",
        }
    }
}

fn sample_format_label(sample_format: cpal::SampleFormat) -> &'static str {
    match sample_format {
        cpal::SampleFormat::I8 => "i8",
        cpal::SampleFormat::I16 => "i16",
        cpal::SampleFormat::I24 => "i24",
        cpal::SampleFormat::I32 => "i32",
        cpal::SampleFormat::I64 => "i64",
        cpal::SampleFormat::U8 => "u8",
        cpal::SampleFormat::U16 => "u16",
        cpal::SampleFormat::U32 => "u32",
        cpal::SampleFormat::U64 => "u64",
        cpal::SampleFormat::F32 => "f32",
        cpal::SampleFormat::F64 => "f64",
        _ => "unknown",
    }
}

fn resolve_supported_sample_format(
    sample_format: cpal::SampleFormat,
) -> Result<ResolvedSampleFormat, String> {
    resolve_supported_sample_format_name(sample_format_label(sample_format))
}

fn resolve_supported_sample_format_name(format_name: &str) -> Result<ResolvedSampleFormat, String> {
    match format_name {
        "i8" => Ok(ResolvedSampleFormat::I8),
        "i16" => Ok(ResolvedSampleFormat::I16),
        "i24" => Ok(ResolvedSampleFormat::I24),
        "i32" => Ok(ResolvedSampleFormat::I32),
        "i64" => Ok(ResolvedSampleFormat::I64),
        "u8" => Ok(ResolvedSampleFormat::U8),
        "u16" => Ok(ResolvedSampleFormat::U16),
        "u32" => Ok(ResolvedSampleFormat::U32),
        "u64" => Ok(ResolvedSampleFormat::U64),
        "f32" => Ok(ResolvedSampleFormat::F32),
        "f64" => Ok(ResolvedSampleFormat::F64),
        _ => Err(format!("unsupported sample format: {format_name}")),
    }
}

pub struct AudioRecorder {
    device: Option<Device>,
    cmd_tx: Option<Sender<Cmd>>,
    worker_handle: Option<std::thread::JoinHandle<()>>,
    vad: Option<Detector>,
    rescue: Option<Detector>,
    level_cb: Option<Arc<dyn Fn(Vec<f32>) + Send + Sync + 'static>>,
}

impl AudioRecorder {
    pub fn new() -> Result<Self, Box<dyn std::error::Error>> {
        Ok(AudioRecorder {
            device: None,
            cmd_tx: None,
            worker_handle: None,
            vad: None,
            rescue: None,
            level_cb: None,
        })
    }

    pub fn with_vad(mut self, vad: Box<dyn VoiceActivityDetector>) -> Self {
        self.vad = Some(Arc::new(Mutex::new(vad)));
        self
    }

    pub fn with_recovery_vad(mut self, vad: Box<dyn VoiceActivityDetector>) -> Self {
        self.rescue = Some(Arc::new(Mutex::new(vad)));
        self
    }

    pub fn with_level_callback<F>(mut self, cb: F) -> Self
    where
        F: Fn(Vec<f32>) + Send + Sync + 'static,
    {
        self.level_cb = Some(Arc::new(cb));
        self
    }

    pub fn open(&mut self, device: Option<Device>) -> Result<(), Box<dyn std::error::Error>> {
        if self.worker_handle.is_some() {
            return Ok(()); // already open
        }

        let (sample_tx, sample_rx) = bounded::<AudioChunk>(AUDIO_QUEUE);
        let (cmd_tx, cmd_rx) = bounded::<Cmd>(8);
        let (init_tx, init_rx) = mpsc::channel::<Result<(), String>>();

        let host = crate::audio_toolkit::get_cpal_host();
        let device = match device {
            Some(dev) => dev,
            None => host
                .default_input_device()
                .ok_or_else(|| Error::new(std::io::ErrorKind::NotFound, "No input device found"))?,
        };

        let device_name = device
            .description()
            .map(|info| info.name().to_owned())
            .unwrap_or_else(|_| "<unavailable>".to_string());
        let thread_device = device.clone();
        let vad = self.vad.clone();
        let rescue = self.rescue.clone();
        let level_cb = self.level_cb.clone();

        let worker = std::thread::spawn(move || {
            let clock = Arc::new(CaptureClock::default());
            let callback_clock = clock.clone();
            let init_result = (|| -> Result<(cpal::Stream, u32), String> {
                let config = AudioRecorder::get_preferred_config(&thread_device).map_err(|e| {
                    format!(
                        "Failed to initialize recorder (stage=config, device={device_name}): {e}"
                    )
                })?;

                let sample_rate = config.sample_rate().0;
                let channels = config.channels() as usize;
                let sample_format = resolve_supported_sample_format(config.sample_format()).map_err(
                    |e| {
                        format!(
                            "Failed to initialize recorder (stage=format, device={device_name}, sample_rate={sample_rate}, sample_format={}): {e}",
                            sample_format_label(config.sample_format())
                        )
                    },
                )?;

                log::info!(
                    "Using device: {}\nSample rate: {}\nChannels: {}\nFormat: {}",
                    device_name,
                    sample_rate,
                    channels,
                    sample_format.label()
                );

                let stream = AudioRecorder::build_stream_for_format(
                    &thread_device,
                    &config,
                    sample_tx,
                    channels,
                    sample_format,
                    callback_clock,
                )
                .map_err(|e| {
                    format!(
                        "Failed to initialize recorder (stage=build_stream, device={device_name}, sample_rate={sample_rate}, sample_format={}): {e}",
                        sample_format.label()
                    )
                })?;

                stream.play().map_err(|e| {
                    format!(
                        "Failed to initialize recorder (stage=play, device={device_name}, sample_rate={sample_rate}, sample_format={}): {e}",
                        sample_format.label()
                    )
                })?;

                Ok((stream, sample_rate))
            })();

            match init_result {
                Ok((stream, sample_rate)) => {
                    let _ = init_tx.send(Ok(()));
                    run_consumer(
                        sample_rate,
                        (vad, rescue),
                        sample_rx,
                        cmd_rx,
                        level_cb,
                        clock,
                    );
                    drop(stream);
                }
                Err(error) => {
                    let _ = init_tx.send(Err(error));
                }
            }
        });

        let worker = match Self::wait_for_worker_init(init_rx, worker) {
            Ok(worker) => worker,
            Err(error) => {
                return Err(Box::new(Error::other(error)));
            }
        };

        self.device = Some(device);
        self.cmd_tx = Some(cmd_tx);
        self.worker_handle = Some(worker);

        Ok(())
    }

    fn control(&self, cmd: Cmd) -> Result<(), String> {
        self.cmd_tx
            .as_ref()
            .ok_or("Microphone is not open")?
            .try_send(cmd)
            .map_err(|_| "Microphone controller unavailable".to_owned())
    }

    pub fn start(&self) -> Result<(), String> {
        let (tx, rx) = bounded(1);
        self.control(Cmd::Start(Instant::now(), tx))?;
        rx.recv_timeout(START_TIMEOUT).map_err(|_| {
            self.cancel();
            "No microphone input arrived. Reconnect the microphone and try again.".to_owned()
        })?
    }

    pub fn stop_take(&self) -> Result<RecordedTake, String> {
        let (tx, rx) = bounded(1);
        self.control(Cmd::Stop(Instant::now(), tx))?;
        rx.recv_timeout(STOP_TIMEOUT).map_err(|_| {
            self.cancel();
            "The microphone did not finish. Reconnect it and try again.".to_owned()
        })?
    }

    pub fn stop(&self) -> Result<Vec<f32>, Box<dyn std::error::Error>> {
        Ok(self.stop_take()?.samples)
    }

    pub fn cancel(&self) {
        let _ = self.control(Cmd::Cancel);
    }

    pub fn snapshot(&self, max_samples: usize) -> Option<(usize, Vec<f32>)> {
        let (tx, rx) = bounded(1);
        self.control(Cmd::Snapshot(max_samples, tx)).ok()?;
        rx.recv_timeout(Duration::from_millis(40)).ok()
    }

    pub fn close(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        let (done, ack) = bounded(1);
        let requested = self.control(Cmd::Shutdown(done)).is_ok();
        self.cmd_tx = None;
        self.device = None;
        // Do not wait on a driver in drop after unplug. Before reusing the VAD
        // require an acknowledgement that the former worker relinquished it.
        if let Some(handle) = self.worker_handle.take() {
            if handle.is_finished() {
                let _ = handle.join();
            } else if !requested || ack.recv_timeout(Duration::from_millis(100)).is_err() {
                return Err("Could not confirm microphone shutdown".into());
            }
        }
        Ok(())
    }

    fn build_stream<T>(
        device: &cpal::Device,
        config: &cpal::SupportedStreamConfig,
        sample_tx: Sender<AudioChunk>,
        channels: usize,
        clock: Arc<CaptureClock>,
    ) -> Result<cpal::Stream, cpal::BuildStreamError>
    where
        T: Sample + SizedSample + Send + 'static,
        f32: cpal::FromSample<T>,
    {
        let mut offset = 0u64;
        let rate = config.sample_rate().0 as f64;
        let fail = clock.clone();
        let stream_cb = move |data: &[T], info: &cpal::InputCallbackInfo| {
            let generation = clock.generation.load(Ordering::Acquire);
            if generation == 0 {
                return;
            }
            let frames = data.len() / channels;
            if frames == 0 {
                return;
            }
            let start = offset;
            offset += frames as u64;
            if frames > MAX_CALLBACK_FRAMES
                || data.len() != frames * channels
                || sample_tx.is_full()
            {
                clock.overflow.store(generation, Ordering::Release);
                return;
            }
            let now = Instant::now();
            let ts = info.timestamp();
            let latency = input_latency(ts.callback.duration_since(&ts.capture), frames, rate);
            let first = now.checked_sub(latency).unwrap_or(now);
            let samples = data
                .chunks_exact(channels)
                .map(|frame| {
                    frame.iter().map(|&v| v.to_sample::<f32>()).sum::<f32>() / channels as f32
                })
                .collect();
            if sample_tx
                .try_send(AudioChunk {
                    generation,
                    offset: start,
                    first,
                    samples,
                })
                .is_err()
            {
                clock.overflow.store(generation, Ordering::Release);
            }
        };
        device.build_input_stream(
            &config.clone().into(),
            stream_cb,
            move |_| fail.failed.store(true, Ordering::Release),
            None,
        )
    }

    fn build_stream_for_format(
        device: &cpal::Device,
        config: &cpal::SupportedStreamConfig,
        sample_tx: Sender<AudioChunk>,
        channels: usize,
        sample_format: ResolvedSampleFormat,
        clock: Arc<CaptureClock>,
    ) -> Result<cpal::Stream, String> {
        match sample_format {
            ResolvedSampleFormat::I8 => {
                Self::build_stream::<i8>(device, config, sample_tx, channels, clock)
            }
            ResolvedSampleFormat::I16 => {
                Self::build_stream::<i16>(device, config, sample_tx, channels, clock)
            }
            ResolvedSampleFormat::I24 => {
                Self::build_stream::<cpal::I24>(device, config, sample_tx, channels, clock)
            }
            ResolvedSampleFormat::I32 => {
                Self::build_stream::<i32>(device, config, sample_tx, channels, clock)
            }
            ResolvedSampleFormat::I64 => {
                Self::build_stream::<i64>(device, config, sample_tx, channels, clock)
            }
            ResolvedSampleFormat::U8 => {
                Self::build_stream::<u8>(device, config, sample_tx, channels, clock)
            }
            ResolvedSampleFormat::U16 => {
                Self::build_stream::<u16>(device, config, sample_tx, channels, clock)
            }
            ResolvedSampleFormat::U32 => {
                Self::build_stream::<u32>(device, config, sample_tx, channels, clock)
            }
            ResolvedSampleFormat::U64 => {
                Self::build_stream::<u64>(device, config, sample_tx, channels, clock)
            }
            ResolvedSampleFormat::F32 => {
                Self::build_stream::<f32>(device, config, sample_tx, channels, clock)
            }
            ResolvedSampleFormat::F64 => {
                Self::build_stream::<f64>(device, config, sample_tx, channels, clock)
            }
        }
        .map_err(|e| e.to_string())
    }

    fn get_preferred_config(
        device: &cpal::Device,
    ) -> Result<cpal::SupportedStreamConfig, Box<dyn std::error::Error>> {
        // On macOS, asking for a rate the device isn't running at changes its
        // nominal rate for every app using it: a Zoom or Meet call, or a meeting
        // recording. Open at the current rate instead, with the fewest channels;
        // frames are mixed to mono and resampled to 16 kHz downstream.
        if cfg!(target_os = "macos") {
            let current = device.default_input_config()?;
            let rate = current.sample_rate();
            let best = device
                .supported_input_configs()?
                .filter(|range| range.min_sample_rate() <= rate && range.max_sample_rate() >= rate)
                .min_by_key(|range| {
                    (
                        range.channels(),
                        std::cmp::Reverse(Self::format_score(range.sample_format())),
                    )
                });
            return Ok(best.map_or(current, |range| range.with_sample_rate(rate)));
        }

        let supported_configs = device.supported_input_configs()?;
        let mut best_config: Option<cpal::SupportedStreamConfigRange> = None;

        // Try to find a config that supports 16kHz, prioritizing better formats
        for config_range in supported_configs {
            if config_range.min_sample_rate().0 <= constants::WHISPER_SAMPLE_RATE
                && config_range.max_sample_rate().0 >= constants::WHISPER_SAMPLE_RATE
            {
                match best_config {
                    None => best_config = Some(config_range),
                    Some(ref current) => {
                        if Self::format_score(config_range.sample_format())
                            > Self::format_score(current.sample_format())
                        {
                            best_config = Some(config_range);
                        }
                    }
                }
            }
        }

        if let Some(config) = best_config {
            return Ok(config.with_sample_rate(cpal::SampleRate(constants::WHISPER_SAMPLE_RATE)));
        }

        // If no config supports 16kHz, fall back to default
        Ok(device.default_input_config()?)
    }

    /// Prefer F32 > I16 > I32 > others.
    fn format_score(format: cpal::SampleFormat) -> u8 {
        match format {
            cpal::SampleFormat::F32 => 4,
            cpal::SampleFormat::I16 => 3,
            cpal::SampleFormat::I32 => 2,
            _ => 1,
        }
    }

    fn wait_for_worker_init(
        init_rx: mpsc::Receiver<Result<(), String>>,
        worker: std::thread::JoinHandle<()>,
    ) -> Result<std::thread::JoinHandle<()>, String> {
        match init_rx.recv_timeout(Duration::from_secs(2)) {
            Ok(Ok(())) => Ok(worker),
            Ok(Err(error)) => {
                let _ = worker.join();
                Err(error)
            }
            Err(_) => Err("Microphone initialization timed out or failed.".into()),
        }
    }
}

struct Session {
    generation: u64,
    start: Instant,
    ack: Option<Sender<Result<(), String>>>,
    expected: Option<u64>,
    capture: Retention,
    fault: Option<&'static str>,
}

impl Session {
    fn consume(
        &mut self,
        chunk: AudioChunk,
        rate: u32,
        end: Option<Instant>,
        converter: &mut FrameResampler,
        visualizer: &mut AudioVisualiser,
        meter: &Option<Meter>,
    ) -> bool {
        if chunk.generation != self.generation {
            return false;
        }
        if self.expected.is_some_and(|pos| chunk.offset != pos)
            || !chunk.samples.iter().all(|v| v.is_finite())
        {
            self.fault = Some("Microphone input was interrupted. Try again.");
            return true;
        }
        self.expected = Some(chunk.offset + chunk.samples.len() as u64);
        let position = |at: Instant| {
            (at.saturating_duration_since(chunk.first).as_secs_f64() * rate as f64).ceil() as usize
        };
        let from = position(self.start);
        let limit = end.map(position).unwrap_or(usize::MAX);
        let to = limit.min(chunk.samples.len());
        if from < to {
            let eligible = &chunk.samples[from..to];
            if let Some(ack) = self.ack.take() {
                self.capture.take.first_frame = Instant::now();
                let _ = ack.send(Ok(()));
            }
            if let Some(meter) = meter.as_ref().filter(|_| end.is_none()) {
                meter.offer(self.generation, chunk.first, visualizer, eligible);
            }
            if converter
                .push(eligible, |frame| self.capture.feed(frame))
                .is_err()
            {
                self.fault = Some("Microphone sample conversion failed.");
                return true;
            }
        }
        limit <= chunk.samples.len()
    }
}

type LevelCallback = Arc<dyn Fn(Vec<f32>) + Send + Sync + 'static>;

// Rendering the overlay may wait for a busy webview. Only measured levels
// cross this channel. Never wait for an event, a window or its destruction
// on the consumer that drains the microphone.
struct Meter(Sender<(u64, Instant, Vec<f32>)>);

impl Meter {
    const MAX_AGE: Duration = Duration::from_millis(150);

    fn start(callback: LevelCallback, clock: Arc<CaptureClock>) -> Option<Self> {
        let (tx, rx) = bounded::<(u64, Instant, Vec<f32>)>(1);
        let worker = std::thread::Builder::new()
            .name("voice-meter".into())
            .spawn(move || {
                let mut last = None;
                while let Ok((generation, at, levels)) = rx.recv() {
                    if generation != clock.generation.load(Ordering::Acquire)
                        || at.elapsed() > Self::MAX_AGE
                    {
                        continue;
                    }
                    if let Some((previous, when)) = last {
                        if previous == generation
                            && at.saturating_duration_since(when) < Duration::from_millis(33)
                        {
                            continue;
                        }
                    }
                    last = Some((generation, at));
                    callback(levels);
                }
            });
        match worker {
            Ok(_) => Some(Self(tx)),
            Err(_) => {
                log::warn!("Could not start the microphone level display");
                None
            }
        }
    }

    fn offer(&self, generation: u64, at: Instant, visualizer: &mut AudioVisualiser, audio: &[f32]) {
        if self.0.is_full() || at.elapsed() > Self::MAX_AGE {
            return;
        }
        if let Some(levels) = visualizer.feed(audio) {
            let _ = self.0.try_send((generation, at, levels));
        }
    }
}

fn run_consumer(
    rate: u32,
    detectors: (Option<Detector>, Option<Detector>),
    samples: Receiver<AudioChunk>,
    controls: Receiver<Cmd>,
    level_cb: Option<LevelCallback>,
    clock: Arc<CaptureClock>,
) {
    let mut converter = FrameResampler::new(rate as usize, 16000, Duration::from_millis(30));
    let mut visualizer = AudioVisualiser::new(rate, 512, 16, 400., 4000.);
    let meter = level_cb.and_then(|cb| Meter::start(cb, clock.clone()));
    let mut generation = 0;
    let mut session: Option<Session> = None;
    loop {
        // A stalled callback can never prevent a control message from waking us.
        let cmd = crossbeam_channel::select_biased! {
            recv(controls) -> cmd => match cmd { Ok(c) => c, Err(_) => break },
            recv(samples) -> sample => {
                let Ok(chunk) = sample else { break; };
                if let Some(s) = session.as_mut() {
                    if s.fault.is_none() {
                        s.consume(chunk,rate,None,&mut converter,&mut visualizer,&meter);
                    }
                    if s.fault.is_some() {
                        clock.generation.store(0,Ordering::Release);
                        if let Some(ack) = s.ack.take() { let _ = ack.send(Err("Invalid microphone data".into())); }
                    }
                }
                continue;
            }
        };
        match cmd {
            Cmd::Start(start, ack) => {
                if session.is_some() || clock.failed.load(Ordering::Acquire) {
                    let _ = ack.send(Err("The microphone is busy or disconnected.".into()));
                    continue;
                }
                generation += 1;
                converter.reset();
                visualizer.reset();
                session = Some(Session {
                    generation,
                    start,
                    ack: Some(ack),
                    expected: None,
                    fault: None,
                    capture: Retention::new(start, detectors.0.clone(), detectors.1.clone()),
                });
                clock.generation.store(generation, Ordering::Release);
            }
            Cmd::Cancel => {
                clock.generation.store(0, Ordering::Release);
                session = None;
                converter.reset();
            }
            Cmd::Stop(end, reply) => {
                let Some(mut s) = session.take() else {
                    let _ = reply.send(Err("No recording is active.".into()));
                    continue;
                };
                let deadline = end + DRAIN_TIMEOUT;
                while s.fault.is_none()
                    && !clock.failed.load(Ordering::Acquire)
                    && clock.overflow.load(Ordering::Acquire) != s.generation
                {
                    let Ok(chunk) = samples.recv_deadline(deadline) else {
                        s.fault =
                            Some("Microphone stopped sending audio. Reconnect it and try again.");
                        break;
                    };
                    if s.consume(
                        chunk,
                        rate,
                        Some(end),
                        &mut converter,
                        &mut visualizer,
                        &meter,
                    ) {
                        break;
                    }
                }
                clock.generation.store(0, Ordering::Release);
                let result = if let Some(message) = s.fault {
                    log::warn!(
                        "Microphone discontinuity: queue_overflow={}",
                        clock.overflow.load(Ordering::Acquire) == s.generation
                    );
                    Err(message.to_owned())
                } else if clock.failed.load(Ordering::Acquire)
                    || clock.overflow.load(Ordering::Acquire) == s.generation
                {
                    log::warn!(
                        "Microphone interrupted: stream_error={} queue_overflow={}",
                        clock.failed.load(Ordering::Acquire),
                        clock.overflow.load(Ordering::Acquire) == s.generation
                    );
                    Err(
                        "Audio capture was interrupted. Reconnect the microphone or try again."
                            .to_owned(),
                    )
                } else {
                    converter
                        .finish(|frame| s.capture.feed(frame))
                        .map(|()| s.capture.finish())
                        .map_err(|e| e.to_string())
                };
                let _ = reply.send(result);
            }
            Cmd::Snapshot(max, reply) => {
                let data = session
                    .as_ref()
                    .filter(|s| s.fault.is_none())
                    .map(|s| s.capture.take.samples.as_slice())
                    .unwrap_or_default();
                let _ = reply.send((data.len(), data[data.len().saturating_sub(max)..].to_vec()));
            }
            Cmd::Shutdown(done) => {
                clock.generation.store(0, Ordering::Release);
                drop(session.take());
                let _ = done.send(());
                break;
            }
        }
    }
    clock.generation.store(0, Ordering::Release);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Explicit hardware check. Never persist microphone samples.
    #[test]
    #[ignore = "requires a live microphone in a clear room"]
    fn live_microphone_roundtrip() {
        assert_eq!(std::env::var("SILKSCRIBE_TEST_MIC").as_deref(), Ok("1"));
        let mut recorder = AudioRecorder::new().unwrap();
        recorder.open(None).unwrap();
        let start = Instant::now();
        recorder.start().unwrap();
        eprintln!("First callback in {:?}", start.elapsed());
        std::thread::sleep(Duration::from_millis(650));
        let samples = recorder.stop().unwrap();
        recorder.close().unwrap();
        eprintln!("Received {} samples", samples.len());
        assert!(samples.len() >= 8000 && samples.iter().any(|v| *v != 0.0));
    }

    #[test]
    fn input_clock_uses_a_real_buffer_when_device_delay_is_invalid() {
        let span = Duration::from_secs_f64(512. / 48000.);
        for delay in [
            None,
            Some(Duration::ZERO),
            Some(Duration::new(89474, 201032703)),
        ] {
            assert_eq!(input_latency(delay, 512, 48000.), span);
        }
        let plausible = Duration::from_millis(40);
        assert_eq!(input_latency(Some(plausible), 512, 48000.), plausible);
    }

    #[test]
    fn burst_of_small_callbacks_drains_to_release_without_losing_the_take() {
        let (tx, rx) = bounded(AUDIO_QUEUE);
        let (control, commands) = bounded(8);
        let end = Instant::now();
        let start = end - Duration::from_millis(750);
        let (ack, ready) = bounded(1);
        let (reply, result) = bounded(1);
        // Simulate a temporarily delayed consumer with callbacks queued
        // both before and after release. No sleeps or microphone required.
        control.send(Cmd::Start(start, ack)).unwrap();
        for i in 0..100 {
            tx.try_send(AudioChunk {
                generation: 1,
                offset: i * 128,
                first: start + Duration::from_millis(i * 8),
                samples: vec![0.25; 128],
            })
            .unwrap();
        }
        control.send(Cmd::Stop(end, reply)).unwrap();
        control.send(Cmd::Shutdown(bounded(1).0)).unwrap();
        run_consumer(16000, (None, None), rx, commands, None, Arc::default());
        ready.try_recv().unwrap().unwrap();
        let take = result.try_recv().unwrap().unwrap();
        assert_eq!(take.source_samples, 12_000);
        assert_eq!(take.samples.len(), 12_000);
    }

    #[test]
    fn blocked_meter_never_stalls_the_microphone_or_replays_a_cancelled_generation() {
        let clock = Arc::new(CaptureClock::default());
        clock.generation.store(1, Ordering::Release);
        let (notice, started) = bounded(4);
        let (release, wait) = bounded(1);
        let meter = Meter::start(
            Arc::new(move |levels| {
                notice.send(levels.len()).unwrap();
                // The renderer is blocked until capture has finished.
                let _ = wait.recv_timeout(Duration::from_secs(5));
            }),
            clock.clone(),
        )
        .unwrap();
        let mut viz = AudioVisualiser::new(16000, 512, 16, 400., 4000.);
        meter.offer(1, Instant::now(), &mut viz, &[0.2; 512]);
        assert_eq!(started.recv_timeout(Duration::from_secs(2)).unwrap(), 16);
        let meter = Some(meter);
        let start = Instant::now();
        let mut session = Session {
            generation: 1,
            start,
            ack: None,
            expected: None,
            fault: None,
            capture: Retention::new(start, None, None),
        };
        let mut converter = FrameResampler::new(16000, 16000, Duration::from_millis(30));
        for i in 0..240 {
            let chunk = AudioChunk {
                generation: 1,
                offset: 512 * i,
                first: Instant::now(),
                samples: vec![0.15; 512],
            };
            assert!(!session.consume(chunk, 16000, None, &mut converter, &mut viz, &meter));
        }
        assert!(session.fault.is_none());
        converter
            .finish(|frame| session.capture.feed(frame))
            .unwrap();
        assert_eq!(session.capture.finish().source_samples, 240 * 512);
        assert_eq!(meter.as_ref().unwrap().0.len(), 1);
        clock.generation.store(2, Ordering::Release);
        drop(meter);
        release.send(()).unwrap();
        assert_eq!(
            started.recv_timeout(Duration::from_secs(2)),
            Err(crossbeam_channel::RecvTimeoutError::Disconnected)
        );
    }

    #[test]
    fn control_wakes_without_audio_and_rejects_stalled_or_overflowed_takes() {
        let (tx, rx) = bounded(AUDIO_QUEUE);
        let (control, commands) = bounded(8);
        let clock = Arc::new(CaptureClock::default());
        let stream = clock.clone();
        let handle = std::thread::spawn(move || {
            run_consumer(16000, (None, None), rx, commands, None, stream);
        });
        for overflow in [true, false] {
            let (ack, ready) = bounded(1);
            let start = Instant::now();
            control.send(Cmd::Start(start, ack)).unwrap();
            while clock.generation.load(Ordering::Acquire) == 0 {
                assert!(start.elapsed() < Duration::from_secs(1));
                std::thread::yield_now();
            }
            let generation = clock.generation.load(Ordering::Acquire);
            assert!(ready.try_recv().is_err());
            tx.send(AudioChunk {
                generation,
                offset: 0,
                first: start,
                samples: vec![0.1; 480],
            })
            .unwrap();
            ready.recv_timeout(Duration::from_secs(1)).unwrap().unwrap();
            if overflow {
                clock.overflow.store(generation, Ordering::Release);
            }
            let (reply, wait) = bounded(1);
            let stop = Instant::now();
            control.send(Cmd::Stop(stop, reply)).unwrap();
            assert!(wait.recv_timeout(Duration::from_secs(2)).unwrap().is_err());
            assert!(stop.elapsed() < Duration::from_secs(2));
        }
        control.send(Cmd::Shutdown(bounded(1).0)).unwrap();
        handle.join().unwrap();
    }

    #[test]
    fn generation_and_half_open_interval_exclude_unrelated_audio() {
        let now = Instant::now();
        let mut s = Session {
            generation: 2,
            start: now + Duration::from_millis(10),
            ack: None,
            expected: None,
            fault: None,
            capture: Retention::new(now, None, None),
        };
        let mut converter = FrameResampler::new(16000, 16000, Duration::from_millis(30));
        let mut viz = AudioVisualiser::new(16000, 512, 16, 400., 4000.);
        let mut feed = |generation, value| {
            s.consume(
                AudioChunk {
                    generation,
                    offset: 0,
                    first: now,
                    samples: vec![value; 480],
                },
                16000,
                Some(now + Duration::from_millis(20)),
                &mut converter,
                &mut viz,
                &None,
            )
        };
        assert!(!feed(1, 0.75));
        assert!(feed(2, 0.25));
        converter.finish(|frame| s.capture.feed(frame)).unwrap();
        let out = s.capture.finish();
        assert_eq!(out.source_samples, 160);
        assert_eq!(out.samples, vec![0.25; 160]);
    }
    #[test]
    fn resolves_extended_sample_formats() {
        assert_eq!(
            resolve_supported_sample_format(cpal::SampleFormat::F64).unwrap(),
            ResolvedSampleFormat::F64
        );
        assert_eq!(
            resolve_supported_sample_format(cpal::SampleFormat::U16).unwrap(),
            ResolvedSampleFormat::U16
        );
        assert_eq!(
            resolve_supported_sample_format(cpal::SampleFormat::U32).unwrap(),
            ResolvedSampleFormat::U32
        );
        assert_eq!(
            resolve_supported_sample_format(cpal::SampleFormat::I24).unwrap(),
            ResolvedSampleFormat::I24
        );
    }

    #[test]
    fn rejects_unknown_sample_format_names_without_panicking() {
        let error = resolve_supported_sample_format_name("future_format").unwrap_err();
        assert!(error.contains("future_format"));
    }

    #[test]
    fn worker_init_error_returns_err() {
        let (tx, rx) = mpsc::channel();
        let worker = std::thread::spawn(move || {
            let _ = tx.send(Err("startup failed".to_string()));
        });

        assert!(AudioRecorder::wait_for_worker_init(rx, worker).is_err());
    }

    #[test]
    fn worker_init_success_returns_worker_handle() {
        let (tx, rx) = mpsc::channel();
        let worker = std::thread::spawn(move || {
            let _ = tx.send(Ok(()));
        });

        let worker = AudioRecorder::wait_for_worker_init(rx, worker).unwrap();
        worker.join().unwrap();
    }
}
