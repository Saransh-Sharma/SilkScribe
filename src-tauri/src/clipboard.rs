use crate::input::{self, EnigoState};
#[cfg(target_os = "linux")]
use crate::settings::TypingTool;
use crate::settings::{get_settings, AutoSubmitKey, ClipboardHandling, PasteMethod};
use enigo::{Direction, Enigo, Key, Keyboard};
use log::info;
#[cfg(any(target_os = "linux", not(feature = "mac-app-store")))]
use std::process::Command;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;

#[cfg(target_os = "linux")]
use crate::utils::{is_kde_wayland, is_wayland};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EffectivePasteStrategy {
    None,
    Direct,
    ClipboardHotkey,
    /// Paste through the clipboard, then put back what was on it (macOS).
    #[cfg(target_os = "macos")]
    ClipboardRestore,
    #[cfg(not(feature = "mac-app-store"))]
    ExternalScript,
}

/// How long after the paste keys to put the old clipboard back. The target app
/// reads the clipboard when it handles the keystroke, which a busy app (Electron
/// under load, a browser) can take well over half a second to do. Restoring too
/// early pastes the old clipboard instead of the dictation.
#[cfg(target_os = "macos")]
const RESTORE_DELAY: Duration = Duration::from_millis(1000);

/// Apps that forward the clipboard to another computer, which reads it at its
/// own pace. Restoring under them races the remote paste, so the dictation is
/// left on the clipboard instead.
#[cfg(target_os = "macos")]
const NO_RESTORE_APPS: [&str; 11] = [
    "com.apple.ScreenSharing",
    "com.p5sys.jump.mac.viewer",
    "com.parallels.desktop.console",
    "com.parallels.winapp",
    "com.vmware.fusion",
    "com.utmapp.UTM",
    "com.citrix.receiver.icaviewer.mac",
    "com.microsoft.rdc.macos",
    "com.microsoft.rdc.mac",
    "com.realvnc.vncviewer",
    "com.teamviewer.TeamViewer",
];

/// Whether pasting into this app should leave the dictation on the clipboard.
#[cfg(target_os = "macos")]
fn skips_restore(bundle_id: &str) -> bool {
    NO_RESTORE_APPS.contains(&bundle_id)
}

/// How long to wait for the frontmost app to answer a simulated copy. A busy
/// app that answers later reads as "nothing selected".
#[cfg(target_os = "macos")]
const COPY_WAIT: Duration = Duration::from_millis(800);

/// Why a simulated copy didn't run.
#[cfg(target_os = "macos")]
pub const KEYS_STILL_HELD: &str = "A modifier key is still held";

fn resolve_paste_strategy(
    paste_method: PasteMethod,
    clipboard_handling: ClipboardHandling,
) -> EffectivePasteStrategy {
    match paste_method {
        PasteMethod::None => EffectivePasteStrategy::None,
        PasteMethod::Direct => EffectivePasteStrategy::Direct,
        #[cfg(feature = "mac-app-store")]
        PasteMethod::ExternalScript => EffectivePasteStrategy::None,
        #[cfg(not(feature = "mac-app-store"))]
        PasteMethod::ExternalScript => EffectivePasteStrategy::ExternalScript,
        PasteMethod::CtrlV | PasteMethod::CtrlShiftV | PasteMethod::ShiftInsert => {
            // Only macOS can snapshot and restore the whole clipboard. Elsewhere
            // a clipboard paste leaves the text on it.
            #[cfg(target_os = "macos")]
            if clipboard_handling == ClipboardHandling::DontModify {
                return EffectivePasteStrategy::ClipboardRestore;
            }
            #[cfg(not(target_os = "macos"))]
            let _ = clipboard_handling;
            EffectivePasteStrategy::ClipboardHotkey
        }
    }
}

/// Sends the paste keystroke for a clipboard paste method.
fn send_paste_keys(enigo: &mut Enigo, paste_method: &PasteMethod) -> Result<(), String> {
    match paste_method {
        PasteMethod::CtrlV => input::send_paste_ctrl_v(enigo),
        PasteMethod::CtrlShiftV => input::send_paste_ctrl_shift_v(enigo),
        PasteMethod::ShiftInsert => input::send_paste_shift_insert(enigo),
        _ => Err("Invalid paste method for clipboard paste".into()),
    }
}

/// Pastes through the clipboard and then puts back whatever was on it. Our text
/// is marked transient and concealed so clipboard managers skip it, and the old
/// contents come back only if nothing else has written to the clipboard since —
/// something the user copies in the meantime wins.
#[cfg(target_os = "macos")]
fn paste_and_restore(
    enigo: &mut Enigo,
    text: &str,
    app_handle: &AppHandle,
    paste_method: &PasteMethod,
    paste_delay_ms: u64,
) -> Result<(), String> {
    let target = crate::app_context::frontmost_app();
    let saved = match target.as_ref() {
        Some(app) if skips_restore(&app.bundle_id) => pasteboard::Snapshot::Skip,
        _ => pasteboard::snapshot(),
    };
    let written = pasteboard::write_transient_text(text);
    std::thread::sleep(Duration::from_millis(paste_delay_ms));
    send_paste_keys(enigo, paste_method)?;
    if !saved.restorable() {
        info!(
            "Leaving the dictation on the clipboard ({})",
            saved.reason()
        );
        return Ok(());
    }

    // Restore off this (main) thread's critical path, back on the main thread.
    let app = app_handle.clone();
    std::thread::spawn(move || {
        std::thread::sleep(RESTORE_DELAY);
        let _ = app.run_on_main_thread(move || {
            if !pasteboard::restore(saved, written) {
                info!("Clipboard changed after pasting; leaving the new contents");
            }
        });
    });
    Ok(())
}

/// The general pasteboard, read and written item by item so a restore keeps
/// images, rich text and files, not just plain text.
#[cfg(target_os = "macos")]
pub(crate) mod pasteboard {
    use tauri_nspanel::objc2::rc::Retained;
    use tauri_nspanel::objc2::runtime::ProtocolObject;
    use tauri_nspanel::objc2_app_kit::{
        NSPasteboard, NSPasteboardItem, NSPasteboardTypeString, NSPasteboardWriting,
    };
    use tauri_nspanel::objc2_foundation::{NSArray, NSData, NSString};

    /// Markers from nspasteboard.org that clipboard managers honour.
    const MARKERS: [&str; 2] = [
        "org.nspasteboard.TransientType",
        "org.nspasteboard.ConcealedType",
    ];

    /// Clipboards bigger than this aren't copied aside; the dictation stays.
    const MAX_SNAPSHOT_BYTES: usize = 32 * 1024 * 1024;

    /// What was on the clipboard before a paste.
    pub enum Snapshot {
        /// Each pasteboard item as its (type, data) pairs.
        Items(Vec<Vec<(String, Vec<u8>)>>),
        /// A password manager's (concealed or transient) item. Putting it back
        /// would undo the manager clearing it, so it isn't kept.
        Sensitive,
        /// Larger than `MAX_SNAPSHOT_BYTES`.
        TooLarge,
        /// Not taken, e.g. for a remote-desktop app.
        Skip,
    }

    impl Snapshot {
        pub fn restorable(&self) -> bool {
            matches!(self, Snapshot::Items(_))
        }

        pub fn reason(&self) -> &'static str {
            match self {
                Snapshot::Items(_) => "restorable",
                Snapshot::Sensitive => "the clipboard held a concealed item",
                Snapshot::TooLarge => "the clipboard was too large to keep",
                Snapshot::Skip => "this app reads the clipboard remotely",
            }
        }
    }

    /// Whether an item's types mark it as something clipboard tools must not
    /// keep, like a password.
    pub(crate) fn is_sensitive<'a>(mut types: impl Iterator<Item = &'a str>) -> bool {
        types.any(|kind| MARKERS.contains(&kind))
    }

    pub fn snapshot() -> Snapshot {
        let pasteboard = NSPasteboard::generalPasteboard();
        let Some(items) = pasteboard.pasteboardItems() else {
            return Snapshot::Items(Vec::new());
        };
        let mut kept = Vec::new();
        let mut total = 0usize;
        for item in items.iter() {
            let types: Vec<String> = item.types().iter().map(|kind| kind.to_string()).collect();
            if is_sensitive(types.iter().map(String::as_str)) {
                return Snapshot::Sensitive;
            }
            let mut pairs = Vec::new();
            for kind in types {
                let Some(data) = item.dataForType(&NSString::from_str(&kind)) else {
                    continue;
                };
                total += data.len();
                if total > MAX_SNAPSHOT_BYTES {
                    return Snapshot::TooLarge;
                }
                pairs.push((kind, data.to_vec()));
            }
            kept.push(pairs);
        }
        Snapshot::Items(kept)
    }

    /// Replaces the clipboard with `text`. Returns the change count after the
    /// write, so a later restore can tell whether anyone wrote since.
    pub fn write_transient_text(text: &str) -> isize {
        let pasteboard = NSPasteboard::generalPasteboard();
        pasteboard.clearContents();
        let item = NSPasteboardItem::new();
        // SAFETY: a constant AppKit provides for the lifetime of the process.
        let string_type = unsafe { NSPasteboardTypeString };
        item.setString_forType(&NSString::from_str(text), string_type);
        let marker_data = NSData::with_bytes(&[]);
        for marker in MARKERS {
            item.setData_forType(&marker_data, &NSString::from_str(marker));
        }
        pasteboard.writeObjects(&NSArray::from_retained_slice(&[
            ProtocolObject::from_retained(item),
        ]));
        pasteboard.changeCount()
    }

    pub fn change_count() -> isize {
        NSPasteboard::generalPasteboard().changeCount()
    }

    /// The clipboard's plain text, if it holds any.
    pub fn read_string() -> Option<String> {
        // SAFETY: a constant AppKit provides for the lifetime of the process.
        let string_type = unsafe { NSPasteboardTypeString };
        NSPasteboard::generalPasteboard()
            .stringForType(string_type)
            .map(|text| text.to_string())
    }

    /// Puts a snapshot back unless the clipboard changed since `written`.
    /// Returns whether it was restored.
    pub fn restore(snapshot: Snapshot, written: isize) -> bool {
        let Snapshot::Items(saved) = snapshot else {
            return false;
        };
        let pasteboard = NSPasteboard::generalPasteboard();
        if pasteboard.changeCount() != written {
            return false;
        }
        pasteboard.clearContents();
        let items: Vec<Retained<ProtocolObject<dyn NSPasteboardWriting>>> = saved
            .into_iter()
            .map(|types| {
                let item = NSPasteboardItem::new();
                for (kind, data) in types {
                    item.setData_forType(&NSData::from_vec(data), &NSString::from_str(&kind));
                }
                ProtocolObject::from_retained(item)
            })
            .collect();
        if !items.is_empty() {
            pasteboard.writeObjects(&NSArray::from_retained_slice(&items));
        }
        true
    }
}

/// What a simulated copy of the selection found.
#[cfg(target_os = "macos")]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CopiedSelection {
    /// The clipboard didn't change: nothing was selected.
    Nothing,
    Text(String),
    /// Something other than text was copied, like a file in Finder.
    NotText,
}

/// Copies the frontmost app's selection with Cmd+C and reads it, then puts the
/// clipboard back. For apps whose text the Accessibility API can't read. Call
/// it off the main thread: it waits for the shortcut's keys to come up (a held
/// modifier would turn Cmd+C into something else) and for the app to answer.
#[cfg(target_os = "macos")]
pub fn copy_selection(app_handle: &AppHandle) -> Result<CopiedSelection, String> {
    // In toggle and hands-free modes the stop press can still be down here.
    if !input::wait_for_modifiers_released(input::MODIFIER_RELEASE_WAIT) {
        return Err(KEYS_STILL_HELD.to_string());
    }
    let (sender, receiver) = std::sync::mpsc::channel();
    let app = app_handle.clone();
    app_handle
        .run_on_main_thread(move || {
            let result = (|| {
                let saved = pasteboard::snapshot();
                let before = pasteboard::change_count();
                let state = app
                    .try_state::<EnigoState>()
                    .ok_or("Enigo state not initialized")?;
                let mut enigo = state
                    .0
                    .lock()
                    .map_err(|e| format!("Failed to lock Enigo: {}", e))?;
                input::send_copy(&mut enigo)?;
                Ok::<_, String>((saved, before))
            })();
            let _ = sender.send(result);
        })
        .map_err(|e| format!("Failed to run copy on main thread: {}", e))?;
    let (saved, before) = receiver
        .recv_timeout(Duration::from_secs(2))
        .map_err(|_| "The copy keystroke didn't run".to_string())??;

    let deadline = std::time::Instant::now() + COPY_WAIT;
    while pasteboard::change_count() == before && std::time::Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(20));
    }
    if pasteboard::change_count() == before {
        return Ok(CopiedSelection::Nothing);
    }
    // Some apps write a copy in more than one step; let it settle.
    std::thread::sleep(Duration::from_millis(40));
    let copied = pasteboard::read_string();
    let after = pasteboard::change_count();
    let _ = app_handle.run_on_main_thread(move || {
        pasteboard::restore(saved, after);
    });
    Ok(match copied {
        Some(text) if text.is_empty() => CopiedSelection::Nothing,
        Some(text) => CopiedSelection::Text(text),
        None => CopiedSelection::NotText,
    })
}

/// Pastes text using the clipboard: writes text, waits for clipboard sync, then sends the paste keystroke.
fn paste_via_clipboard(
    enigo: &mut Enigo,
    text: &str,
    app_handle: &AppHandle,
    paste_method: &PasteMethod,
    paste_delay_ms: u64,
) -> Result<(), String> {
    let clipboard = app_handle.clipboard();

    // Write text to clipboard first
    // On Wayland, prefer wl-copy for better compatibility (especially with umlauts)
    #[cfg(target_os = "linux")]
    let write_result = if is_wayland() && is_wl_copy_available() {
        info!("Using wl-copy for clipboard write on Wayland");
        write_clipboard_via_wl_copy(text)
    } else {
        clipboard
            .write_text(text)
            .map_err(|e| format!("Failed to write to clipboard: {}", e))
    };

    #[cfg(not(target_os = "linux"))]
    let write_result = clipboard
        .write_text(text)
        .map_err(|e| format!("Failed to write to clipboard: {}", e));

    write_result?;

    std::thread::sleep(Duration::from_millis(paste_delay_ms));

    // Send paste key combo
    #[cfg(target_os = "linux")]
    let key_combo_sent = try_send_key_combo_linux(paste_method)?;

    #[cfg(not(target_os = "linux"))]
    let key_combo_sent = false;

    // Fall back to enigo if no native tool handled it
    if !key_combo_sent {
        send_paste_keys(enigo, paste_method)?;
    }

    Ok(())
}

/// Attempts to send a key combination using Linux-native tools.
/// Returns `Ok(true)` if a native tool handled it, `Ok(false)` to fall back to enigo.
#[cfg(target_os = "linux")]
fn try_send_key_combo_linux(paste_method: &PasteMethod) -> Result<bool, String> {
    if is_wayland() {
        // Wayland: prefer wtype (but not on KDE), then dotool, then ydotool
        // Note: wtype doesn't work on KDE (no zwp_virtual_keyboard_manager_v1 support)
        if !is_kde_wayland() && is_wtype_available() {
            info!("Using wtype for key combo");
            send_key_combo_via_wtype(paste_method)?;
            return Ok(true);
        }
        if is_dotool_available() {
            info!("Using dotool for key combo");
            send_key_combo_via_dotool(paste_method)?;
            return Ok(true);
        }
        if is_ydotool_available() {
            info!("Using ydotool for key combo");
            send_key_combo_via_ydotool(paste_method)?;
            return Ok(true);
        }
    } else {
        // X11: prefer xdotool, then ydotool
        if is_xdotool_available() {
            info!("Using xdotool for key combo");
            send_key_combo_via_xdotool(paste_method)?;
            return Ok(true);
        }
        if is_ydotool_available() {
            info!("Using ydotool for key combo");
            send_key_combo_via_ydotool(paste_method)?;
            return Ok(true);
        }
    }

    Ok(false)
}

/// Attempts to type text directly using Linux-native tools.
/// Returns `Ok(true)` if a native tool handled it, `Ok(false)` to fall back to enigo.
#[cfg(target_os = "linux")]
fn try_direct_typing_linux(text: &str, preferred_tool: TypingTool) -> Result<bool, String> {
    // If user specified a tool, try only that one
    if preferred_tool != TypingTool::Auto {
        return match preferred_tool {
            TypingTool::Wtype if is_wtype_available() => {
                info!("Using user-specified wtype");
                type_text_via_wtype(text)?;
                Ok(true)
            }
            TypingTool::Kwtype if is_kwtype_available() => {
                info!("Using user-specified kwtype");
                type_text_via_kwtype(text)?;
                Ok(true)
            }
            TypingTool::Dotool if is_dotool_available() => {
                info!("Using user-specified dotool");
                type_text_via_dotool(text)?;
                Ok(true)
            }
            TypingTool::Ydotool if is_ydotool_available() => {
                info!("Using user-specified ydotool");
                type_text_via_ydotool(text)?;
                Ok(true)
            }
            TypingTool::Xdotool if is_xdotool_available() => {
                info!("Using user-specified xdotool");
                type_text_via_xdotool(text)?;
                Ok(true)
            }
            _ => Err(format!(
                "Typing tool {:?} is not available on this system",
                preferred_tool
            )),
        };
    }

    // Auto mode - existing fallback chain
    if is_wayland() {
        // KDE Wayland: prefer kwtype (uses KDE Fake Input protocol, supports umlauts)
        if is_kde_wayland() && is_kwtype_available() {
            info!("Using kwtype for direct text input on KDE Wayland");
            type_text_via_kwtype(text)?;
            return Ok(true);
        }
        // Wayland: prefer wtype, then dotool, then ydotool
        // Note: wtype doesn't work on KDE (no zwp_virtual_keyboard_manager_v1 support)
        if !is_kde_wayland() && is_wtype_available() {
            info!("Using wtype for direct text input");
            type_text_via_wtype(text)?;
            return Ok(true);
        }
        if is_dotool_available() {
            info!("Using dotool for direct text input");
            type_text_via_dotool(text)?;
            return Ok(true);
        }
        if is_ydotool_available() {
            info!("Using ydotool for direct text input");
            type_text_via_ydotool(text)?;
            return Ok(true);
        }
    } else {
        // X11: prefer xdotool, then ydotool
        if is_xdotool_available() {
            info!("Using xdotool for direct text input");
            type_text_via_xdotool(text)?;
            return Ok(true);
        }
        if is_ydotool_available() {
            info!("Using ydotool for direct text input");
            type_text_via_ydotool(text)?;
            return Ok(true);
        }
    }

    Ok(false)
}

/// Returns the list of available typing tools on this system.
/// Always includes "auto" as the first entry.
#[cfg(target_os = "linux")]
pub fn get_available_typing_tools() -> Vec<String> {
    let mut tools = vec!["auto".to_string()];
    if is_wtype_available() {
        tools.push("wtype".to_string());
    }
    if is_kwtype_available() {
        tools.push("kwtype".to_string());
    }
    if is_dotool_available() {
        tools.push("dotool".to_string());
    }
    if is_ydotool_available() {
        tools.push("ydotool".to_string());
    }
    if is_xdotool_available() {
        tools.push("xdotool".to_string());
    }
    tools
}

/// Check if wtype is available (Wayland text input tool)
#[cfg(target_os = "linux")]
fn is_wtype_available() -> bool {
    Command::new("which")
        .arg("wtype")
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false)
}

/// Check if dotool is available (another Wayland text input tool)
#[cfg(target_os = "linux")]
fn is_dotool_available() -> bool {
    Command::new("which")
        .arg("dotool")
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false)
}

/// Check if ydotool is available (uinput-based, works on both Wayland and X11)
#[cfg(target_os = "linux")]
fn is_ydotool_available() -> bool {
    Command::new("which")
        .arg("ydotool")
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false)
}

#[cfg(target_os = "linux")]
fn is_xdotool_available() -> bool {
    Command::new("which")
        .arg("xdotool")
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false)
}

/// Check if kwtype is available (KDE Wayland virtual keyboard input tool)
#[cfg(target_os = "linux")]
fn is_kwtype_available() -> bool {
    Command::new("which")
        .arg("kwtype")
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false)
}

/// Check if wl-copy is available (Wayland clipboard tool)
#[cfg(target_os = "linux")]
fn is_wl_copy_available() -> bool {
    Command::new("which")
        .arg("wl-copy")
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false)
}

/// Type text directly via wtype on Wayland.
#[cfg(target_os = "linux")]
fn type_text_via_wtype(text: &str) -> Result<(), String> {
    let output = Command::new("wtype")
        .arg("--") // Protect against text starting with -
        .arg(text)
        .output()
        .map_err(|e| format!("Failed to execute wtype: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("wtype failed: {}", stderr));
    }

    Ok(())
}

/// Type text directly via xdotool on X11.
#[cfg(target_os = "linux")]
fn type_text_via_xdotool(text: &str) -> Result<(), String> {
    let output = Command::new("xdotool")
        .arg("type")
        .arg("--clearmodifiers")
        .arg("--")
        .arg(text)
        .output()
        .map_err(|e| format!("Failed to execute xdotool: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("xdotool failed: {}", stderr));
    }

    Ok(())
}

/// Type text directly via dotool (works on both Wayland and X11 via uinput).
#[cfg(target_os = "linux")]
fn type_text_via_dotool(text: &str) -> Result<(), String> {
    use std::io::Write;
    use std::process::Stdio;

    let mut child = Command::new("dotool")
        .stdin(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to spawn dotool: {}", e))?;

    if let Some(mut stdin) = child.stdin.take() {
        // dotool uses "type <text>" command
        writeln!(stdin, "type {}", text)
            .map_err(|e| format!("Failed to write to dotool stdin: {}", e))?;
    }

    let output = child
        .wait_with_output()
        .map_err(|e| format!("Failed to wait for dotool: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("dotool failed: {}", stderr));
    }

    Ok(())
}

/// Type text directly via ydotool (uinput-based, requires ydotoold daemon).
#[cfg(target_os = "linux")]
fn type_text_via_ydotool(text: &str) -> Result<(), String> {
    let output = Command::new("ydotool")
        .arg("type")
        .arg("--")
        .arg(text)
        .output()
        .map_err(|e| format!("Failed to execute ydotool: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("ydotool failed: {}", stderr));
    }

    Ok(())
}

/// Type text directly via kwtype (KDE Wayland virtual keyboard, uses KDE Fake Input protocol).
#[cfg(target_os = "linux")]
fn type_text_via_kwtype(text: &str) -> Result<(), String> {
    let output = Command::new("kwtype")
        .arg("--")
        .arg(text)
        .output()
        .map_err(|e| format!("Failed to execute kwtype: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("kwtype failed: {}", stderr));
    }

    Ok(())
}

/// Write text to clipboard via wl-copy (Wayland clipboard tool).
/// Uses Stdio::null() to avoid blocking on repeated calls — wl-copy forks a
/// daemon that inherits piped fds, causing read_to_end to hang indefinitely.
#[cfg(target_os = "linux")]
fn write_clipboard_via_wl_copy(text: &str) -> Result<(), String> {
    use std::process::Stdio;
    let status = Command::new("wl-copy")
        .arg("--")
        .arg(text)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|e| format!("Failed to execute wl-copy: {}", e))?;

    if !status.success() {
        return Err("wl-copy failed".into());
    }

    Ok(())
}

/// Send a key combination (e.g., Ctrl+V) via wtype on Wayland.
#[cfg(target_os = "linux")]
fn send_key_combo_via_wtype(paste_method: &PasteMethod) -> Result<(), String> {
    let args: Vec<&str> = match paste_method {
        PasteMethod::CtrlV => vec!["-M", "ctrl", "-k", "v"],
        PasteMethod::ShiftInsert => vec!["-M", "shift", "-k", "Insert"],
        PasteMethod::CtrlShiftV => vec!["-M", "ctrl", "-M", "shift", "-k", "v"],
        _ => return Err("Unsupported paste method".into()),
    };

    let output = Command::new("wtype")
        .args(&args)
        .output()
        .map_err(|e| format!("Failed to execute wtype: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("wtype failed: {}", stderr));
    }

    Ok(())
}

/// Send a key combination (e.g., Ctrl+V) via dotool.
#[cfg(target_os = "linux")]
fn send_key_combo_via_dotool(paste_method: &PasteMethod) -> Result<(), String> {
    let command;
    match paste_method {
        PasteMethod::CtrlV => command = "echo key ctrl+v | dotool",
        PasteMethod::ShiftInsert => command = "echo key shift+insert | dotool",
        PasteMethod::CtrlShiftV => command = "echo key ctrl+shift+v | dotool",
        _ => return Err("Unsupported paste method".into()),
    }
    use std::process::Stdio;
    let status = Command::new("sh")
        .arg("-c")
        .arg(command)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|e| format!("Failed to execute dotool: {}", e))?;
    if !status.success() {
        return Err("dotool failed".into());
    }

    Ok(())
}

/// Send a key combination (e.g., Ctrl+V) via ydotool (requires ydotoold daemon).
#[cfg(target_os = "linux")]
fn send_key_combo_via_ydotool(paste_method: &PasteMethod) -> Result<(), String> {
    // ydotool uses Linux input event keycodes with format <keycode>:<pressed>
    // where pressed is 1 for down, 0 for up. Keycodes: ctrl=29, shift=42, v=47, insert=110
    let args: Vec<&str> = match paste_method {
        PasteMethod::CtrlV => vec!["key", "29:1", "47:1", "47:0", "29:0"],
        PasteMethod::ShiftInsert => vec!["key", "42:1", "110:1", "110:0", "42:0"],
        PasteMethod::CtrlShiftV => vec!["key", "29:1", "42:1", "47:1", "47:0", "42:0", "29:0"],
        _ => return Err("Unsupported paste method".into()),
    };

    let output = Command::new("ydotool")
        .args(&args)
        .output()
        .map_err(|e| format!("Failed to execute ydotool: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("ydotool failed: {}", stderr));
    }

    Ok(())
}

/// Send a key combination (e.g., Ctrl+V) via xdotool on X11.
#[cfg(target_os = "linux")]
fn send_key_combo_via_xdotool(paste_method: &PasteMethod) -> Result<(), String> {
    let key_combo = match paste_method {
        PasteMethod::CtrlV => "ctrl+v",
        PasteMethod::CtrlShiftV => "ctrl+shift+v",
        PasteMethod::ShiftInsert => "shift+Insert",
        _ => return Err("Unsupported paste method".into()),
    };

    let output = Command::new("xdotool")
        .arg("key")
        .arg("--clearmodifiers")
        .arg(key_combo)
        .output()
        .map_err(|e| format!("Failed to execute xdotool: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("xdotool failed: {}", stderr));
    }

    Ok(())
}

/// Pastes text by invoking an external script.
/// The script receives the text to paste as a single argument.
#[cfg(not(feature = "mac-app-store"))]
fn paste_via_external_script(text: &str, script_path: &str) -> Result<(), String> {
    info!("Pasting via external script: {}", script_path);

    let output = Command::new(script_path)
        .arg(text)
        .output()
        .map_err(|e| format!("Failed to execute external script '{}': {}", script_path, e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        return Err(format!(
            "External script '{}' failed with exit code {:?}. stderr: {}, stdout: {}",
            script_path,
            output.status.code(),
            stderr.trim(),
            stdout.trim()
        ));
    }

    Ok(())
}

/// Types text directly by simulating individual key presses.
fn paste_direct(
    enigo: &mut Enigo,
    text: &str,
    #[cfg(target_os = "linux")] typing_tool: TypingTool,
) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        if try_direct_typing_linux(text, typing_tool)? {
            return Ok(());
        }
        info!("Falling back to enigo for direct text input");
    }

    input::paste_text_direct(enigo, text)
}

fn send_return_key(enigo: &mut Enigo, key_type: AutoSubmitKey) -> Result<(), String> {
    match key_type {
        AutoSubmitKey::Enter => {
            enigo
                .key(Key::Return, Direction::Press)
                .map_err(|e| format!("Failed to press Return key: {}", e))?;
            enigo
                .key(Key::Return, Direction::Release)
                .map_err(|e| format!("Failed to release Return key: {}", e))?;
        }
        AutoSubmitKey::CtrlEnter => {
            enigo
                .key(Key::Control, Direction::Press)
                .map_err(|e| format!("Failed to press Control key: {}", e))?;
            enigo
                .key(Key::Return, Direction::Press)
                .map_err(|e| format!("Failed to press Return key: {}", e))?;
            enigo
                .key(Key::Return, Direction::Release)
                .map_err(|e| format!("Failed to release Return key: {}", e))?;
            enigo
                .key(Key::Control, Direction::Release)
                .map_err(|e| format!("Failed to release Control key: {}", e))?;
        }
        AutoSubmitKey::CmdEnter => {
            enigo
                .key(Key::Meta, Direction::Press)
                .map_err(|e| format!("Failed to press Meta/Cmd key: {}", e))?;
            enigo
                .key(Key::Return, Direction::Press)
                .map_err(|e| format!("Failed to press Return key: {}", e))?;
            enigo
                .key(Key::Return, Direction::Release)
                .map_err(|e| format!("Failed to release Return key: {}", e))?;
            enigo
                .key(Key::Meta, Direction::Release)
                .map_err(|e| format!("Failed to release Meta/Cmd key: {}", e))?;
        }
    }

    Ok(())
}

fn should_send_auto_submit(auto_submit: bool, effective_strategy: EffectivePasteStrategy) -> bool {
    auto_submit && effective_strategy != EffectivePasteStrategy::None
}

/// Delivers a dictation: pastes it with the trailing space and auto-submit
/// the user chose.
pub fn paste(text: String, app_handle: AppHandle) -> Result<(), String> {
    paste_with(text, app_handle, true)
}

/// Delivers a command's result, usually over a selection. A trailing space or
/// a submitted message would be wrong there, so neither is added.
pub fn paste_replacement(text: String, app_handle: AppHandle) -> Result<(), String> {
    paste_with(text, app_handle, false)
}

fn paste_with(text: String, app_handle: AppHandle, as_dictation: bool) -> Result<(), String> {
    let settings = get_settings(&app_handle);
    let paste_method = settings.paste_method;
    let paste_delay_ms = settings.paste_delay_ms;
    let effective_strategy = resolve_paste_strategy(paste_method, settings.clipboard_handling);

    // Append trailing space if setting is enabled
    let text = if as_dictation && settings.append_trailing_space {
        format!("{} ", text)
    } else {
        text
    };

    info!(
        "Using paste method: {:?}, delay: {}ms",
        paste_method, paste_delay_ms
    );

    // Get the managed Enigo instance
    let enigo_state = app_handle
        .try_state::<EnigoState>()
        .ok_or("Enigo state not initialized")?;
    let mut enigo = enigo_state
        .0
        .lock()
        .map_err(|e| format!("Failed to lock Enigo: {}", e))?;

    // Perform the paste operation
    match effective_strategy {
        EffectivePasteStrategy::None => {
            info!("PasteMethod::None selected - skipping paste action");
        }
        EffectivePasteStrategy::Direct => {
            paste_direct(
                &mut enigo,
                &text,
                #[cfg(target_os = "linux")]
                settings.typing_tool,
            )?;
        }
        EffectivePasteStrategy::ClipboardHotkey => paste_via_clipboard(
            &mut enigo,
            &text,
            &app_handle,
            &paste_method,
            paste_delay_ms,
        )?,
        #[cfg(target_os = "macos")]
        EffectivePasteStrategy::ClipboardRestore => paste_and_restore(
            &mut enigo,
            &text,
            &app_handle,
            &paste_method,
            paste_delay_ms,
        )?,
        #[cfg(not(feature = "mac-app-store"))]
        EffectivePasteStrategy::ExternalScript => {
            let script_path = settings
                .external_script_path
                .as_ref()
                .filter(|p| !p.is_empty())
                .ok_or("External script path is not configured")?;
            paste_via_external_script(&text, script_path)?;
        }
    }

    if as_dictation && should_send_auto_submit(settings.auto_submit, effective_strategy) {
        std::thread::sleep(Duration::from_millis(50));
        send_return_key(&mut enigo, settings.auto_submit_key)?;
    }

    // After pasting, optionally copy to clipboard based on settings
    if settings.clipboard_handling == ClipboardHandling::CopyToClipboard {
        let clipboard = app_handle.clipboard();
        clipboard
            .write_text(&text)
            .map_err(|e| format!("Failed to copy to clipboard: {}", e))?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[cfg(target_os = "macos")]
    fn password_manager_items_are_never_put_back() {
        assert!(pasteboard::is_sensitive(
            ["public.utf8-plain-text", "org.nspasteboard.ConcealedType"].into_iter()
        ));
        assert!(pasteboard::is_sensitive(
            ["org.nspasteboard.TransientType"].into_iter()
        ));
        assert!(!pasteboard::is_sensitive(
            ["public.png", "public.utf8-plain-text"].into_iter()
        ));
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn remote_desktop_apps_keep_the_dictation_on_the_clipboard() {
        assert!(skips_restore("com.apple.ScreenSharing"));
        assert!(skips_restore("com.microsoft.rdc.macos"));
        assert!(!skips_restore("com.apple.Notes"));
        // Long enough for a busy app to read the clipboard before it's restored.
        assert!(RESTORE_DELAY >= Duration::from_millis(1000));
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn clipboard_hotkeys_restore_the_clipboard_on_macos() {
        assert_eq!(
            resolve_paste_strategy(PasteMethod::CtrlV, ClipboardHandling::DontModify),
            EffectivePasteStrategy::ClipboardRestore
        );
    }

    #[test]
    #[cfg(not(target_os = "macos"))]
    fn clipboard_hotkeys_keep_text_on_the_clipboard_elsewhere() {
        for method in [
            PasteMethod::CtrlV,
            PasteMethod::CtrlShiftV,
            PasteMethod::ShiftInsert,
        ] {
            assert_eq!(
                resolve_paste_strategy(method, ClipboardHandling::DontModify),
                EffectivePasteStrategy::ClipboardHotkey
            );
        }
    }

    #[test]
    fn clipboard_hotkeys_use_clipboard_when_copying_to_clipboard() {
        assert_eq!(
            resolve_paste_strategy(PasteMethod::CtrlV, ClipboardHandling::CopyToClipboard),
            EffectivePasteStrategy::ClipboardHotkey
        );
    }

    #[test]
    fn direct_paste_always_uses_direct_strategy() {
        assert_eq!(
            resolve_paste_strategy(PasteMethod::Direct, ClipboardHandling::DontModify),
            EffectivePasteStrategy::Direct
        );
        assert_eq!(
            resolve_paste_strategy(PasteMethod::Direct, ClipboardHandling::CopyToClipboard),
            EffectivePasteStrategy::Direct
        );
    }

    #[test]
    fn none_and_external_script_preserve_their_strategies() {
        assert_eq!(
            resolve_paste_strategy(PasteMethod::None, ClipboardHandling::DontModify),
            EffectivePasteStrategy::None
        );
        #[cfg(feature = "mac-app-store")]
        assert_eq!(
            resolve_paste_strategy(PasteMethod::ExternalScript, ClipboardHandling::DontModify),
            EffectivePasteStrategy::None
        );
        #[cfg(not(feature = "mac-app-store"))]
        assert_eq!(
            resolve_paste_strategy(PasteMethod::ExternalScript, ClipboardHandling::DontModify),
            EffectivePasteStrategy::ExternalScript
        );
    }

    #[test]
    fn auto_submit_requires_setting_enabled() {
        assert!(!should_send_auto_submit(
            false,
            EffectivePasteStrategy::ClipboardHotkey
        ));
        assert!(!should_send_auto_submit(
            false,
            EffectivePasteStrategy::Direct
        ));
    }

    #[test]
    fn auto_submit_skips_none_strategy() {
        assert!(!should_send_auto_submit(true, EffectivePasteStrategy::None));
    }

    #[test]
    fn auto_submit_runs_for_active_strategies() {
        assert!(should_send_auto_submit(
            true,
            EffectivePasteStrategy::ClipboardHotkey
        ));
        assert!(should_send_auto_submit(
            true,
            EffectivePasteStrategy::Direct
        ));
        #[cfg(not(feature = "mac-app-store"))]
        assert!(should_send_auto_submit(
            true,
            EffectivePasteStrategy::ExternalScript
        ));
    }
}

// Only the main queue writes or restores staged dictation. A second take may
// arrive before the first timer fires. Hand the original snapshot to the new
// owner only while the pasteboard still contains our previous generation.
#[cfg(target_os = "macos")]
thread_local! {
    static STAGED_RESTORE: std::cell::RefCell<Option<(isize, pasteboard::Snapshot)>> =
        const { std::cell::RefCell::new(None) };
}

#[cfg(target_os = "macos")]
fn take_restore(generation: isize) -> Option<pasteboard::Snapshot> {
    STAGED_RESTORE.with_borrow_mut(|slot| {
        slot.take_if(|(owner, _)| *owner == generation)
            .map(|(_, original)| original)
    })
}

#[cfg(all(test, target_os = "macos"))]
#[test]
fn clipboard_original_moves_once_and_stale_timers_do_nothing() {
    STAGED_RESTORE.set(Some((10, pasteboard::Snapshot::Items(vec![]))));
    assert!(take_restore(11).is_none());
    let original = take_restore(10).unwrap();
    STAGED_RESTORE.set(Some((12, original)));
    assert!(take_restore(10).is_none());
    assert!(take_restore(12).unwrap().restorable());
    assert!(take_restore(12).is_none());
}

/// Nonblocking delivery for the standard Mac shortcut. Keep the temporary
/// pasteboard generation and original destination together across each wait.
#[cfg(target_os = "macos")]
pub(crate) fn stage_dictation(
    app: &AppHandle,
    text: &str,
    settings: &crate::settings::AppSettings,
    verify: impl Fn() -> bool + Send + 'static,
    finish: impl FnOnce(Result<(), String>) + Send + 'static,
) {
    let text = if settings.append_trailing_space {
        format!("{text} ")
    } else {
        text.to_owned()
    };
    let saved = match crate::app_context::frontmost_app() {
        Some(target) if skips_restore(&target.bundle_id) => pasteboard::Snapshot::Skip,
        _ => take_restore(pasteboard::change_count()).unwrap_or_else(pasteboard::snapshot),
    };
    let written = pasteboard::write_transient_text(&text);
    let delay = settings.paste_delay_ms;
    let submit = settings.auto_submit.then_some(settings.auto_submit_key);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(delay)).await;
        let target = app.clone();
        let _ = app.run_on_main_thread(move || {
            if !verify()
                || input::modifiers_held()
                || pasteboard::change_count() != written
                || pasteboard::read_string().as_deref() != Some(text.as_str())
            {
                if saved.restorable() {
                    pasteboard::restore(saved, written);
                }
                finish(Err("target_changed".into()));
                return;
            }
            let press = (|| {
                let state = target.try_state::<EnigoState>().ok_or(())?;
                let mut keys = state.0.lock().map_err(|_| ())?;
                keys.key(Key::Meta, Direction::Press).map_err(|_| ())?;
                if keys.key(Key::Other(9), Direction::Click).is_err() {
                    let _ = keys.key(Key::Meta, Direction::Release);
                    return Err(());
                }
                Ok(())
            })();
            if press.is_err() {
                if saved.restorable() {
                    pasteboard::restore(saved, written);
                }
                finish(Err("paste_failed".into()));
                return;
            }
            // Restore only our own write. User copies take precedence.
            if saved.restorable() {
                STAGED_RESTORE.set(Some((written, saved)));
                let restore = target.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(RESTORE_DELAY).await;
                    let _ = restore.run_on_main_thread(move || {
                        if let Some(original) = take_restore(written) {
                            pasteboard::restore(original, written);
                        }
                    });
                });
            }
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_millis(100)).await;
                let submit_target = target.clone();
                let _ = target.run_on_main_thread(move || {
                    // Release even if a different app gained focus during the hold.
                    let released = submit_target.try_state::<EnigoState>().is_some_and(|s| {
                        s.0.lock()
                            .is_ok_and(|mut keys| keys.key(Key::Meta, Direction::Release).is_ok())
                    });
                    if !released {
                        finish(Err("paste_failed".into()));
                        return;
                    }
                    let Some(key) = submit else {
                        finish(Ok(()));
                        return;
                    };
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(Duration::from_millis(50)).await;
                        let final_app = submit_target.clone();
                        let _ = submit_target.run_on_main_thread(move || {
                            if !verify()
                                || input::modifiers_held()
                                || pasteboard::change_count() != written
                            {
                                finish(Err("target_changed".into()));
                                return;
                            }
                            let sent = final_app.try_state::<EnigoState>().is_some_and(|s| {
                                s.0.lock()
                                    .is_ok_and(|mut keys| send_return_key(&mut keys, key).is_ok())
                            });
                            if sent {
                                finish(Ok(()))
                            } else {
                                finish(Err("paste_failed".into()))
                            }
                        });
                    });
                });
            });
        });
    });
}
