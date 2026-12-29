use clap::Parser;

#[derive(Parser, Debug, Clone, Default)]
#[command(
    name = "silkscribe",
    about = "SilkScribe — local-first meeting notes, transcripts and voice typing"
)]
pub struct CliArgs {
    /// Start with the main window hidden
    #[arg(long)]
    pub start_hidden: bool,

    /// Disable the system tray icon
    #[arg(long)]
    pub no_tray: bool,

    /// Toggle transcription on/off (sent to running instance)
    #[arg(long)]
    pub toggle_transcription: bool,

    /// Toggle transcription with post-processing on/off (sent to running instance)
    #[arg(long)]
    pub toggle_post_process: bool,

    /// Cancel the current operation (sent to running instance)
    #[arg(long)]
    pub cancel: bool,

    /// Enable debug mode with verbose logging
    #[arg(long)]
    pub debug: bool,

    /// Serve the library to an AI app over the Model Context Protocol
    /// (stdin/stdout) instead of starting the app
    #[arg(long)]
    pub mcp: bool,
}
