//! Sends the messages of the `log` crate to the Logs page. Warnings always go there. Details go
//! there only while the user has verbose logging on.
use crate::engine::logs::LogLevel;
use crate::record;
use log::{Level, LevelFilter, Log, Metadata, Record};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use tauri::AppHandle;

struct Logger {
    /// `RUST_LOG` still works in a terminal.
    console: env_logger::Logger,
    app: OnceLock<AppHandle>,
    verbose: AtomicBool,
}

static LOGGER: OnceLock<Logger> = OnceLock::new();

/// The name that the Logs page shows for a part of this app. Other libraries have none.
fn component(module: &str) -> Option<&str> {
    let mut parts = module.split("::");
    if parts.next() != Some("obd2joy_lib") {
        return None;
    }
    Some(match parts.next() {
        Some("transport") => "adapter",
        Some("engine") => "runtime",
        Some("discovery") => "developer tools",
        Some(other) => other,
        None => "app",
    })
}

/// The update library reports a failed check without the cause or the effect. These texts replace it.
fn failed_update_check(entry: &Record) -> Option<&'static str> {
    if !entry.target().starts_with("tauri_plugin_updater") {
        return None;
    }
    let message = entry.args().to_string();
    if message.starts_with("update endpoint did not respond with a successful status code") {
        Some("GitHub has no update information for OBD2Joy at the moment. The app works without it.")
    } else if message.starts_with("failed to check for updates") {
        Some("The app could not reach GitHub to check for updates. The app works without it.")
    } else {
        None
    }
}

impl Logger {
    fn level(&self, level: Level) -> Option<LogLevel> {
        match level {
            Level::Error => Some(LogLevel::Error),
            Level::Warn => Some(LogLevel::Warn),
            Level::Info | Level::Debug => self.verbose.load(Ordering::Relaxed).then_some(LogLevel::Verbose),
            Level::Trace => None,
        }
    }

    fn update_max_level(&self) {
        let own = if self.verbose.load(Ordering::Relaxed) { LevelFilter::Debug } else { LevelFilter::Warn };
        log::set_max_level(self.console.filter().max(own));
    }
}

impl Log for Logger {
    fn enabled(&self, metadata: &Metadata) -> bool {
        self.console.enabled(metadata) || self.level(metadata.level()).is_some()
    }

    fn log(&self, entry: &Record) {
        if let (Some(app), Some(text)) = (self.app.get(), failed_update_check(entry)) {
            return record(app, LogLevel::Info, "app", text);
        }
        if self.console.matches(entry) {
            self.console.log(entry);
        }
        let part = entry.module_path().and_then(component);
        if let (Some(app), Some(part), Some(level)) = (self.app.get(), part, self.level(entry.level())) {
            record(app, level, part, entry.args().to_string());
        }
    }

    fn flush(&self) {}
}

pub fn init() {
    let logger = LOGGER.get_or_init(|| Logger {
        console: env_logger::Builder::from_default_env().build(),
        app: OnceLock::new(),
        verbose: AtomicBool::new(false),
    });
    if log::set_logger(logger).is_ok() {
        logger.update_max_level();
    }
}

/// Start to send messages to the Logs page. A crash is recorded too, because users see no terminal.
pub fn attach(app: &AppHandle) {
    if let Some(logger) = LOGGER.get() {
        let _ = logger.app.set(app.clone());
    }
    let app = app.clone();
    let default = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        record(&app, LogLevel::Error, "app", format!("The app had an internal error. {info}"));
        default(info);
    }));
}

pub fn set_verbose(app: &AppHandle, on: bool) {
    let Some(logger) = LOGGER.get() else { return };
    if logger.verbose.swap(on, Ordering::Relaxed) != on {
        record(app, LogLevel::Info, "app", if on {
            "Verbose logging is on. It records the commands to the adapter and the replies."
        } else {
            "Verbose logging is off."
        });
    }
    logger.update_max_level();
}
