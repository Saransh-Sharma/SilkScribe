use cpal::traits::{DeviceTrait, HostTrait};

pub struct CpalDeviceInfo {
    pub index: String,
    pub name: String,
    pub is_default: bool,
    pub device: cpal::Device,
}

fn device_name(device: &cpal::Device) -> Option<String> {
    device.description().ok().map(|info| info.name().to_owned())
}

pub fn list_input_devices() -> Result<Vec<CpalDeviceInfo>, Box<dyn std::error::Error>> {
    let host = crate::audio_toolkit::get_cpal_host();
    let default_name = host.default_input_device().as_ref().and_then(device_name);

    let mut out = Vec::<CpalDeviceInfo>::new();

    for (index, device) in host.input_devices()?.enumerate() {
        let name = device_name(&device).unwrap_or_else(|| "Unknown".into());

        let is_default = default_name.as_ref() == Some(&name);

        out.push(CpalDeviceInfo {
            index: index.to_string(),
            name,
            is_default,
            device,
        });
    }

    Ok(out)
}

pub fn list_output_devices() -> Result<Vec<CpalDeviceInfo>, Box<dyn std::error::Error>> {
    let host = crate::audio_toolkit::get_cpal_host();
    let default_name = host.default_output_device().as_ref().and_then(device_name);

    let mut out = Vec::<CpalDeviceInfo>::new();

    for (index, device) in host.output_devices()?.enumerate() {
        let name = device_name(&device).unwrap_or_else(|| "Unknown".into());

        let is_default = default_name.as_ref() == Some(&name);

        out.push(CpalDeviceInfo {
            index: index.to_string(),
            name,
            is_default,
            device,
        });
    }

    Ok(out)
}

#[cfg(all(test, target_os = "macos"))]
#[test]
fn core_audio_can_repeat_discovery_without_opening_a_stream() {
    // Exercise the same HAL device, stream and sample-rate queries as startup.
    // An empty device list is valid on a hosted Mac. Never request capture.
    for _ in 0..3 {
        list_input_devices().expect("enumerate audio inputs");
        list_output_devices().expect("enumerate audio outputs");
    }
}
