use serde::Serialize;
use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

const MAX_LOG_ENTRIES: usize = 300;

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LogLevel {
    Info,
    Warn,
    Error,
}

#[derive(Debug, Clone, Serialize)]
pub struct AppLogEntry {
    pub id: u64,
    pub timestamp_ms: u64,
    pub level: LogLevel,
    pub component: String,
    pub message: String,
}

pub struct AppLogStore {
    next_id: AtomicU64,
    entries: Mutex<VecDeque<AppLogEntry>>,
}

impl Default for AppLogStore {
    fn default() -> Self {
        Self::new()
    }
}

impl AppLogStore {
    pub fn new() -> Self {
        Self {
            next_id: AtomicU64::new(1),
            entries: Mutex::new(VecDeque::with_capacity(MAX_LOG_ENTRIES)),
        }
    }

    pub fn push(
        &self,
        app: Option<&AppHandle>,
        level: LogLevel,
        component: &str,
        message: impl Into<String>,
    ) {
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let entry = AppLogEntry {
            id: self.next_id.fetch_add(1, Ordering::Relaxed),
            timestamp_ms: now_ms,
            level,
            component: component.to_string(),
            message: message.into(),
        };

        if let Ok(mut buf) = self.entries.lock() {
            if buf.len() >= MAX_LOG_ENTRIES {
                buf.pop_front();
            }
            buf.push_back(entry.clone());
        }

        if let Some(handle) = app {
            let _ = handle.emit("app_log", &entry);
        }
    }

    pub fn list(&self) -> Vec<AppLogEntry> {
        self.entries
            .lock()
            .map(|b| b.iter().cloned().collect())
            .unwrap_or_default()
    }

    pub fn clear(&self) {
        if let Ok(mut buf) = self.entries.lock() {
            buf.clear();
        }
    }
}
