use super::{VadFrame, VoiceActivityDetector};
use anyhow::Result;
use std::collections::VecDeque;

pub struct SmoothedVad {
    inner_vad: Box<dyn VoiceActivityDetector>,
    prefill_frames: usize,
    hangover_frames: usize,
    onset_frames: usize,

    frame_buffer: VecDeque<Vec<f32>>,
    hangover_counter: usize,
    onset_counter: usize,
    in_speech: bool,

    temp_out: Vec<f32>,
}

impl SmoothedVad {
    pub fn new(
        inner_vad: Box<dyn VoiceActivityDetector>,
        prefill_frames: usize,
        hangover_frames: usize,
        onset_frames: usize,
    ) -> Self {
        Self {
            inner_vad,
            prefill_frames,
            hangover_frames,
            onset_frames,
            frame_buffer: VecDeque::new(),
            hangover_counter: 0,
            onset_counter: 0,
            in_speech: false,
            temp_out: Vec::new(),
        }
    }
}

impl VoiceActivityDetector for SmoothedVad {
    fn push_frame<'a>(&'a mut self, frame: &'a [f32]) -> Result<VadFrame<'a>> {
        // Only unpublished frames may become pre-roll. Keeping frames that
        // were already emitted as hangover would replay the end of a phrase.
        let is_voice = self.inner_vad.is_voice(frame)?;
        if !self.in_speech || (!is_voice && self.hangover_counter == 0) {
            self.frame_buffer.push_back(frame.to_vec());
            while self.frame_buffer.len() > self.prefill_frames + 1 {
                self.frame_buffer.pop_front();
            }
        }

        match (self.in_speech, is_voice) {
            // Potential start of speech - need to accumulate onset frames
            (false, true) => {
                self.onset_counter += 1;
                if self.onset_counter >= self.onset_frames {
                    // We have enough consecutive voice frames to trigger speech
                    self.in_speech = true;
                    self.hangover_counter = self.hangover_frames;
                    self.onset_counter = 0; // Reset for next time

                    // Collect prefill + current frame
                    self.temp_out.clear();
                    for buf in self.frame_buffer.drain(..) {
                        self.temp_out.extend(buf);
                    }
                    Ok(VadFrame::Speech(&self.temp_out))
                } else {
                    // Not enough frames yet, still silence
                    Ok(VadFrame::Noise)
                }
            }

            // Ongoing Speech
            (true, true) => {
                self.hangover_counter = self.hangover_frames;
                Ok(VadFrame::Speech(frame))
            }

            // End of Speech or interruption during onset phase
            (true, false) => {
                if self.hangover_counter > 0 {
                    self.hangover_counter -= 1;
                    Ok(VadFrame::Speech(frame))
                } else {
                    self.in_speech = false;
                    Ok(VadFrame::Noise)
                }
            }

            // Silence or broken onset sequence
            (false, false) => {
                self.onset_counter = 0; // Reset onset counter on silence
                Ok(VadFrame::Noise)
            }
        }
    }

    fn last_probability(&self) -> Option<f32> {
        self.inner_vad.last_probability()
    }

    fn reset(&mut self) {
        self.inner_vad.reset();
        self.frame_buffer.clear();
        self.hangover_counter = 0;
        self.onset_counter = 0;
        self.in_speech = false;
        self.temp_out.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    struct Tagged(usize);
    impl VoiceActivityDetector for Tagged {
        fn push_frame<'a>(&'a mut self, f: &'a [f32]) -> Result<VadFrame<'a>> {
            self.0 += 1;
            Ok(if matches!(self.0, 1 | 2 | 19 | 20) {
                VadFrame::Speech(f)
            } else {
                VadFrame::Noise
            })
        }
        fn reset(&mut self) {
            self.0 = 0;
        }
    }

    #[test]
    fn prefill_does_not_replay_hangover_and_reset_reaches_inner_detector() {
        let mut detector = SmoothedVad::new(Box::new(Tagged(0)), 15, 15, 2);
        for _ in 0..2 {
            let tags: Vec<_> = (1..=20).map(|v| v as f32).collect();
            let mut out = Vec::new();
            for tag in tags.chunks(1) {
                if let VadFrame::Speech(s) = detector.push_frame(tag).unwrap() {
                    out.extend_from_slice(s);
                }
            }
            assert_eq!(out, tags);
            detector.reset();
        }
    }
}
