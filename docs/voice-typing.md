# Voice typing in other apps

Dictate a reply while your cursor is in Mail, turn a spoken shortcut into a saved snippet or capture an idea in a text editor. The same speech engine can provide a quick live preview while you record a meeting. Final meeting transcription has [its own models and settings](./product/meeting-inference.md).

## First dictation

1. Choose **Try voice typing** on Welcome or **Voice typing** in the sidebar. First light shows incomplete steps. Select a step to work on it or choose **All voice controls and history**. Select a speech model for your languages. Download it while online. Try a smaller model first if memory is limited.
2. Select your input device. Allow microphone access. On macOS, enable **System Settings → Privacy & Security → Accessibility** for the copy you actually launched so SilkScribe can insert text. Reopen the app if prompted.
3. Follow the shortcut shown above the line. In hold mode, speak while holding the keys and release to finish. In tap mode, press once to begin and again to finish. Change your keys or microphone in **Shortcut & mic**.
4. Edit the postcard and choose **Keep as note** to save the line privately. To practice in Mail instead, choose **Open blank email**. Your postcard stays in SilkScribe.
5. In a blank document, put the cursor where you want the words. Dictate “Send the revised launch plan by Thursday.” Check that the line appears once. Try cancelling a second take.
6. Add an unusual name to your dictionary. Try a replacement for a regularly misheard term and a snippet for a phrase you reuse. Retest in a plain text editor before using it in a form.

The [Signal indicator](product/motion-and-avatars.md#voice-typing-over-another-app) shows your mic level while you speak. A pen stroke appears during transcription. With Reduce Motion, look for a text label. When the words arrive, check them at the cursor. If the mic stays quiet, check the selected input.

If **Possible background voice** appears, the field stays untouched. Choose **Review** to check the transcript without switching apps. Listen or retry when audio is available. Copy, discard or insert only into the original eligible field. A changed destination may leave only Copy available. The review is temporary and stays out of history. It expires after two minutes or when replaced by a new take.

Turn on **Adaptive engine selection** in Models for installed backups. To pin a compact download or a custom engine, choose it manually. See [engine choices and measured limits](product/model-guide.md).

During a meeting, **Dictate here** returns the cursor to your notes. Use the shortcut shown in Voice typing. The meeting orb shows elapsed time and warns when dictation temporarily takes the microphone away from the recording.

Speech recognition can run locally. Optional post-processing may send text, selected text or context to the provider you configure. Check the provider and prompt before using it with confidential content. Leave remote cleanup off for a local-only test. Review history and retention settings before using a shared machine.

## Teach a spelling

In **Settings → Dictionary**, add a name directly or turn on **Suggest spellings from transcript edits**. Correct the same spelling in two different passages and save each edit. Review the suggestion, edit it if necessary, then approve or dismiss it. You can edit or remove saved words at any time. Saved spellings apply to future dictations, meetings and audio imports.

**Include edits in other Mac apps** is a separate choice. It checks only supported insertions in empty TextEdit or Mail text areas for up to ten seconds. See [the review example and data limits](product/field-notes.md#review-a-spelling).

Voice typing can start a second take while the first finishes. Leave the cursor in the intended field. If the destination changes, look in Recent. For example, “Monday, sorry, Tuesday” can become “Tuesday” while a meeting transcript keeps the whole revision. See [how cleanup and quiet speech work](product/transcription-quality.md).

## Check voice typing at any time

Open Home or Voice typing to see the missing permission, device, shortcut or model. When setup finishes, the postcard opens. To practice again, choose **Try your shortcut** in Voice typing. A folder shortcut on Home is optional. Your portrait celebrates when voice typing is ready, unless motion is paused or reduced. In **Settings → Audio**, choose **Refresh devices** to rescan. The circular arrows beside the individual controls reset them. A microphone is needed for dictation. Computer audio is a separate choice for meetings.

SilkScribe checks again when you return to the window and once a minute while it is visible. It can recreate the app’s missing model directory, reuse a compatible installed voice model when none is selected, and restore the shortcut registration. It leaves your explicit choices in place. If model files are missing, select another downloaded model or download the missing files. To create a sidebar folder shortcut, file a note in that folder.

## When something goes wrong

| Symptom                                           | Check                                                                                                                                                               |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No sound                                          | Check the selected microphone, mute switch, permission and input meter. Compare with the system recorder.                                                           |
| Shortcut does nothing                             | Rebind it away from system shortcuts. Check the keyboard backend and the desktop-specific instructions below.                                                       |
| Words appear in history but the field stays empty | Refocus a normal text editor. Check the insertion method and Accessibility access. Some apps restrict synthetic input, especially password fields.                  |
| First words take time                             | Complete the download and compare a second dictation. The selected model can be unloaded while idle. Keeping the microphone active trades privacy for startup time. |
| Mixed speech is inaccurate                        | Pick a multilingual engine for preview. For final Hindi-English meetings use the dedicated Hinglish setup and check the transcript against audio.                   |

### Linux shortcuts and insertion

Install the [native dependencies](../BUILD.md#native-requirements) for the distribution. For X11, try `xdotool`. For Wayland, try `wtype` if the compositor supports virtual keyboard input. `dotool` is another option when configured for the system's input permissions. Use your distribution's instructions for access to input devices.

If the desktop intercepts global keys, bind `silkscribe --toggle-transcription` to an unused combination in the desktop's shortcut settings. Start SilkScribe first. For Sway use `bindsym $mod+o exec silkscribe --toggle-transcription`. For Hyprland use `bind = $mainMod, O, exec, silkscribe --toggle-transcription`. Adjust the executable path to match your installation.

### Keyboard and launch controls

Use the installed executable or, on a standard Mac installation, `/Applications/SilkScribe.app/Contents/MacOS/silkscribe`. The first three commands address the running instance.

| Option                   | Use                                                                                                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--toggle-transcription` | Start or finish voice typing.                                                                                                                                          |
| `--toggle-post-process`  | Toggle dictation with the configured cleanup step.                                                                                                                     |
| `--cancel`               | Cancel the active operation.                                                                                                                                           |
| `--start-hidden`         | Start with the main window hidden.                                                                                                                                     |
| `--no-tray`              | Hide the menu bar or tray icon. Keep a way to reopen the app.                                                                                                          |
| `--debug`                | Start with verbose logging. Inspect and redact logs before sharing.                                                                                                    |
| `--mcp`                  | Run the read-only library service over standard input and output instead of the desktop UI. A connected client can read private notes. Use only with trusted software. |

Toggle debug mode with **Command-Shift-D** on macOS or **Ctrl-Shift-D** on Windows and Linux. See the [CLI argument definitions](../src-tauri/src/cli.rs).

## Restricted networks and custom models

Prefer the in-app downloader. For an offline transfer, locate the exact filename, model family and source in the [dictation model catalog](../src-tauri/src/managers/model.rs). Obtain the compatible file from a trusted source, verify its checksum when supplied and quit SilkScribe before installing it. A custom Whisper model must be compatible GGML in a visible `.bin` file. A packaged directory model needs its extracted directory and expected files. Renaming an unrelated model does not convert it.

Put dictation files in the `models` folder under the appropriate application data directory, then reopen the model picker.

| Platform | Standard installation                                                                      |
| -------- | ------------------------------------------------------------------------------------------ |
| macOS    | `~/Library/Application Support/com.silkscribe.app/models/`                                 |
| Linux    | `$XDG_DATA_HOME/com.silkscribe.app/models/` or `~/.local/share/com.silkscribe.app/models/` |
| Windows  | `%APPDATA%\\com.silkscribe.app\\models\\`                                                  |

A custom identifier changes the directory name. Portable builds use their portable data folder. Keep this separate from `local-models`, where meeting packs have manifests and verified artifacts. [Return to the local trial](./product/local-testing.md).
