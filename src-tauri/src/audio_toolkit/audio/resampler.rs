use rubato::{FftFixedIn, Resampler};
use std::time::Duration;

const CHUNK: usize = 1024;

/// Convert one continuous source interval. Delay and trailing FFT padding never
/// contribute to the source clock. A final short frame is intentionally short.
pub struct FrameResampler {
    resampler: Option<FftFixedIn<f32>>,
    rates: (usize, usize),
    consumed: usize,
    produced: usize,
    delay: usize,
    in_buf: Vec<f32>,
    frame_samples: usize,
    pending: Vec<f32>,
}

impl FrameResampler {
    pub fn new(in_hz: usize, out_hz: usize, frame_dur: Duration) -> Self {
        let frame_samples = (out_hz as f64 * frame_dur.as_secs_f64()).round() as usize;
        assert!(frame_samples > 0, "frame duration too short");
        let resampler = (in_hz != out_hz).then(|| {
            FftFixedIn::<f32>::new(in_hz, out_hz, CHUNK, 1, 1).expect("Failed to create resampler")
        });
        Self {
            delay: resampler.as_ref().map_or(0, Resampler::output_delay),
            resampler,
            rates: (in_hz, out_hz),
            consumed: 0,
            produced: 0,
            in_buf: Vec::with_capacity(CHUNK),
            frame_samples,
            pending: Vec::with_capacity(frame_samples),
        }
    }

    pub fn push(&mut self, mut src: &[f32], mut emit: impl FnMut(&[f32])) -> anyhow::Result<()> {
        self.consumed += src.len();
        if self.resampler.is_none() {
            self.emit_frames(src, &mut emit);
            return Ok(());
        }
        while !src.is_empty() {
            let take = (CHUNK - self.in_buf.len()).min(src.len());
            self.in_buf.extend_from_slice(&src[..take]);
            src = &src[take..];
            if self.in_buf.len() == CHUNK {
                self.convert_block(usize::MAX, &mut emit)?;
            }
        }
        Ok(())
    }

    fn convert_block(&mut self, limit: usize, emit: impl FnMut(&[f32])) -> anyhow::Result<()> {
        self.in_buf.resize(CHUNK, 0.0);
        let out = self
            .resampler
            .as_mut()
            .unwrap()
            .process(&[&self.in_buf], None)?;
        self.in_buf.clear();
        let skip = self.delay.min(out[0].len());
        self.delay -= skip;
        let count = (out[0].len() - skip).min(limit);
        self.produced += count;
        self.emit_frames(&out[0][skip..skip + count], emit);
        Ok(())
    }

    pub fn finish(&mut self, mut emit: impl FnMut(&[f32])) -> anyhow::Result<()> {
        if self.resampler.is_some() {
            let (input, output) = self.rates;
            let expected = (self.consumed * output + input / 2) / input;
            while self.produced < expected {
                self.convert_block(expected - self.produced, &mut emit)?;
            }
        }
        if !self.pending.is_empty() {
            emit(&self.pending);
        }
        self.reset();
        Ok(())
    }

    pub fn reset(&mut self) {
        if let Some(engine) = &mut self.resampler {
            engine.reset();
            self.delay = engine.output_delay();
        }
        self.consumed = 0;
        self.produced = 0;
        self.in_buf.clear();
        self.pending.clear();
    }

    fn emit_frames(&mut self, mut data: &[f32], mut emit: impl FnMut(&[f32])) {
        while !data.is_empty() {
            let take = (self.frame_samples - self.pending.len()).min(data.len());
            self.pending.extend_from_slice(&data[..take]);
            data = &data[take..];
            if self.pending.len() == self.frame_samples {
                emit(&self.pending);
                self.pending.clear();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_duration_and_tail_across_takes_and_chunk_boundaries() {
        for rate in [16_000, 44_100, 48_000] {
            let mut converter = FrameResampler::new(rate, 16000, Duration::from_millis(30));
            for split in [1023, 1024, 1025] {
                for length in [1023, 1024, 1025, 16431] {
                    let mut input = vec![0.; length];
                    let impulse = length - 10;
                    input[impulse] = 1.;
                    for silence in [false, true] {
                        if silence {
                            input.fill(0.);
                        }
                        let mut output = Vec::new();
                        let mut collect = |frame: &[f32]| output.extend_from_slice(frame);
                        for chunk in input.chunks(split) {
                            converter.push(chunk, &mut collect).unwrap();
                        }
                        converter.finish(collect).unwrap();
                        assert_eq!(output.len(), (length * 16000 + rate / 2) / rate);
                        if silence {
                            assert!(output.iter().all(|&s| s == 0.));
                        } else {
                            let peak = output
                                .iter()
                                .enumerate()
                                .max_by(|a, b| a.1.abs().total_cmp(&b.1.abs()))
                                .unwrap();
                            assert!(
                                peak.1.abs() > 0.1
                                    && peak.0.abs_diff((impulse * 16000 + rate / 2) / rate) <= 1,
                                "rate={rate}, length={length}, peak={peak:?}"
                            );
                        }
                    }
                }
            }
        }
    }
}
