//! The parent holds the inference lease. Only this short-lived child owns
//! Whisper's Metal objects. Its private socket has no pathname or listener.
use anyhow::{ensure, Result};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::{
    io::{Read, Write},
    os::unix::{io::OwnedFd, net::UnixStream},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    time::{Duration, Instant},
};
use transcribe_rs::{
    accel,
    whisper_cpp::{WhisperEngine, WhisperInferenceParams, WhisperLoadParams},
    TranscriptionResult, TranscriptionSegment,
};

const MAX_HEADER: usize = 64 * 1024;
const MAX_RESPONSE: usize = 16 * 1024 * 1024;
const MAX_SAMPLES: usize = 16_000 * 60 * 60; // a whole hour per request
#[derive(Serialize, Deserialize)]
struct Init {
    path: PathBuf,
    gpu: bool,
    device: i32,
}
#[derive(Serialize, Deserialize)]
enum Request {
    Decode {
        count: usize,
        language: Option<String>,
        translate: bool,
        prompt: Option<String>,
    },
    Shutdown,
}
#[derive(Serialize, Deserialize)]
enum Reply {
    Ready,
    Closed,
    Failed,
    Transcript {
        text: String,
        segments: Option<Vec<(f32, f32, String)>>,
    },
}

fn send(out: &mut impl Write, message: &impl Serialize, limit: usize) -> Result<()> {
    let buf = serde_json::to_vec(message)?;
    ensure!(buf.len() <= limit, "Speech response too large");
    out.write_all(&(buf.len() as u32).to_le_bytes())?;
    out.write_all(&buf)?;
    out.flush()?;
    Ok(())
}
fn receive<T: DeserializeOwned>(input: &mut impl Read, limit: usize) -> Result<T> {
    let mut size = [0; 4];
    input.read_exact(&mut size)?;
    let size = u32::from_le_bytes(size) as usize;
    ensure!(size <= limit, "Speech message too large");
    let mut bytes = vec![0; size];
    input.read_exact(&mut bytes)?;
    Ok(serde_json::from_slice(&bytes)?)
}

pub(crate) fn serve() -> Result<()> {
    let (mut input, mut out) = (std::io::stdin().lock(), std::io::stdout().lock());
    let init: Init = receive(&mut input, MAX_HEADER)?;
    let mut engine = WhisperEngine::load_with_params(
        &init.path,
        WhisperLoadParams {
            use_gpu: init.gpu,
            gpu_device: init.device,
            ..Default::default()
        },
    )?;
    send(&mut out, &Reply::Ready, MAX_RESPONSE)?;
    loop {
        match receive(&mut input, MAX_HEADER)? {
            Request::Shutdown => {
                // WhisperEngine declares state before context, so Rust frees
                // state first, then context, before GGML's process teardown.
                drop(engine);
                return send(&mut out, &Reply::Closed, MAX_RESPONSE);
            }
            Request::Decode {
                count,
                language,
                translate,
                prompt,
            } => {
                ensure!(count <= MAX_SAMPLES, "Invalid speech duration");
                let mut samples = Vec::with_capacity(count);
                let mut bytes = [0u8; 16384];
                while samples.len() < count {
                    let n = (count - samples.len()).min(bytes.len() / 4) * 4;
                    input.read_exact(&mut bytes[..n])?;
                    samples.extend(
                        bytes[..n]
                            .as_chunks::<4>()
                            .0
                            .iter()
                            .copied()
                            .map(f32::from_le_bytes),
                    );
                }
                let params = WhisperInferenceParams {
                    language,
                    translate,
                    initial_prompt: prompt,
                    ..Default::default()
                };
                let response = match engine.transcribe_with(&samples, &params) {
                    Ok(r) => Reply::Transcript {
                        text: r.text,
                        segments: r
                            .segments
                            .map(|v| v.into_iter().map(|s| (s.start, s.end, s.text)).collect()),
                    },
                    Err(_) => Reply::Failed,
                };
                send(&mut out, &response, MAX_RESPONSE)?;
            }
        }
    }
}

pub(super) struct Worker {
    pipe: UnixStream,
    child: Child,
    healthy: bool,
}
impl Worker {
    pub(super) fn load(path: &Path) -> Result<Self> {
        let (pipe, peer) = UnixStream::pair()?;
        pipe.set_read_timeout(Some(Duration::from_secs(60)))?;
        pipe.set_write_timeout(Some(Duration::from_secs(10)))?;
        let child = Command::new(std::env::current_exe()?)
            .arg("--silkscribe-whisper-worker")
            .stdin(Stdio::from(OwnedFd::from(peer.try_clone()?)))
            .stdout(Stdio::from(OwnedFd::from(peer)))
            .stderr(Stdio::null())
            .spawn()?;
        let mut worker = Self {
            pipe,
            child,
            healthy: false,
        };
        send(
            &mut worker.pipe,
            &Init {
                path: path.into(),
                gpu: accel::get_whisper_accelerator().use_gpu(),
                device: accel::get_whisper_gpu_device(),
            },
            MAX_HEADER,
        )?;
        ensure!(
            matches!(receive(&mut worker.pipe, MAX_RESPONSE)?, Reply::Ready),
            "Whisper did not load"
        );
        worker.healthy = true;
        Ok(worker)
    }
    pub(super) fn pid(&self) -> u32 {
        self.child.id()
    }
    pub(super) fn healthy(&self) -> bool {
        self.healthy
    }
    pub(super) fn transcribe_with(
        &mut self,
        samples: &[f32],
        params: &WhisperInferenceParams,
    ) -> Result<TranscriptionResult> {
        ensure!(
            samples.len() <= MAX_SAMPLES,
            "Split this recording into shorter passages"
        );
        self.healthy = false;
        let timeout = Duration::from_secs(45 + samples.len() as u64 / 16000 * 2);
        self.pipe.set_read_timeout(Some(timeout))?;
        send(
            &mut self.pipe,
            &Request::Decode {
                count: samples.len(),
                language: params.language.clone(),
                translate: params.translate,
                prompt: params.initial_prompt.clone(),
            },
            MAX_HEADER,
        )?;
        let mut bytes = Vec::with_capacity(16384);
        for block in samples.chunks(4096) {
            bytes.clear();
            for v in block {
                bytes.extend_from_slice(&v.to_le_bytes());
            }
            self.pipe.write_all(&bytes)?;
        }
        let response = receive(&mut self.pipe, MAX_RESPONSE)?;
        self.healthy = true;
        match response {
            Reply::Transcript { text, segments } => Ok(TranscriptionResult {
                text,
                segments: segments.map(|v| {
                    v.into_iter()
                        .map(|(start, end, text)| TranscriptionSegment { start, end, text })
                        .collect()
                }),
            }),
            _ => anyhow::bail!("Whisper did not return a transcript"),
        }
    }
}
impl Drop for Worker {
    fn drop(&mut self) {
        if self.healthy {
            let timeout = Some(Duration::from_secs(2));
            let _ = self.pipe.set_read_timeout(timeout);
            let _ = self.pipe.set_write_timeout(timeout);
            if send(&mut self.pipe, &Request::Shutdown, MAX_HEADER).is_ok()
                && matches!(receive(&mut self.pipe, MAX_RESPONSE), Ok(Reply::Closed))
            {
                let start = Instant::now();
                while start.elapsed() < Duration::from_secs(1) {
                    if let Ok(Some(status)) = self.child.try_wait() {
                        if !status.success() {
                            log::warn!("Whisper exited abnormally after shutdown");
                        }
                        return;
                    }
                    std::thread::sleep(Duration::from_millis(10));
                }
            }
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_oversized_or_truncated_frames_before_decode() {
        for bytes in [vec![255; 4], vec![9, 0, 0, 0, 123]] {
            assert!(receive::<Request>(&mut &bytes[..], MAX_HEADER).is_err());
        }
        let mut buf = vec![];
        send(&mut buf, &Request::Shutdown, MAX_HEADER).unwrap();
        assert!(matches!(
            receive(&mut &buf[..], MAX_HEADER),
            Ok(Request::Shutdown)
        ));
    }
}
