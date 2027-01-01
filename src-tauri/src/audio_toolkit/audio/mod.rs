// Re-export all audio components
mod gain;
pub(crate) mod quiet;
pub use gain::MeetingGain;
mod device;
mod recorder;
mod retention;
pub use retention::RecordedTake;
mod resampler;
mod utils;
mod visualizer;

pub use device::{list_input_devices, list_output_devices, CpalDeviceInfo};
pub use recorder::AudioRecorder;
pub use resampler::FrameResampler;
pub use utils::save_wav_file;
pub use visualizer::AudioVisualiser;
