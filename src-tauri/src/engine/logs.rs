use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

/// Verbose entries have their own limit, so that they cannot push out the important ones.
const MAX_ENTRIES: usize = 500;
const MAX_VERBOSE: usize = 5000;
const MAX_MESSAGE: usize = 1000;
/// Entries from an earlier start get lower numbers than all entries of this start.
const FIRST_ID: u64 = 1_000_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum LogLevel {
    Verbose,
    Info,
    Warn,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct AppLogEntry {
    #[serde(default)]
    pub id: u64,
    pub timestamp_ms: u64,
    pub level: LogLevel,
    pub component: String,
    pub message: String,
    /// The entry is from an earlier start of the app.
    #[serde(default)]
    pub earlier: bool,
}

/// The newest entries of one kind. A copy on disk survives a crash.
struct Shelf {
    limit: usize,
    entries: VecDeque<AppLogEntry>,
    file: Option<LogFile>,
}

struct LogFile {
    path: PathBuf,
    out: File,
    lines: usize,
}

fn json_line(entry: &AppLogEntry) -> std::io::Result<String> {
    Ok(serde_json::to_string(entry)? + "\n")
}

impl Shelf {
    fn new(limit: usize) -> Self {
        Self { limit, entries: VecDeque::new(), file: None }
    }

    fn push(&mut self, entry: AppLogEntry) -> std::io::Result<()> {
        let line = json_line(&entry);
        self.entries.push_back(entry);
        self.trim();
        let Some(file) = &mut self.file else { return Ok(()) };
        file.out.write_all(line?.as_bytes())?;
        file.lines += 1;
        if file.lines >= 2 * self.limit {
            let path = file.path.clone();
            self.rewrite(path)?;
        }
        Ok(())
    }

    fn trim(&mut self) {
        while self.entries.len() > self.limit {
            self.entries.pop_front();
        }
    }

    /// Write the kept entries to a new file, so that the file stays small.
    fn rewrite(&mut self, path: PathBuf) -> std::io::Result<()> {
        self.file = None;
        let body = self.entries.iter().map(json_line).collect::<std::io::Result<String>>()?;
        let next = path.with_extension("new");
        fs::write(&next, body)?;
        fs::rename(&next, &path)?;
        let out = OpenOptions::new().append(true).open(&path)?;
        self.file = Some(LogFile { path, out, lines: self.entries.len() });
        Ok(())
    }

    /// Put the entries of the file before the present ones. A crash can leave an incomplete line.
    fn open(&mut self, path: PathBuf) -> std::io::Result<()> {
        let saved = match fs::read(&path) {
            Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
            Err(e) => return Err(e),
        };
        let mut all: VecDeque<AppLogEntry> = saved.lines().filter_map(|l| serde_json::from_str(l).ok()).collect();
        for entry in &mut all {
            entry.earlier = true;
        }
        all.append(&mut self.entries);
        self.entries = all;
        self.trim();
        self.rewrite(path)
    }
}

struct Entries {
    next_id: u64,
    normal: Shelf,
    verbose: Shelf,
}

pub struct AppLogStore(Mutex<Entries>);

impl Default for AppLogStore {
    fn default() -> Self {
        Self::new()
    }
}

impl AppLogStore {
    pub fn new() -> Self {
        Self(Mutex::new(Entries {
            next_id: FIRST_ID,
            normal: Shelf::new(MAX_ENTRIES),
            verbose: Shelf::new(MAX_VERBOSE),
        }))
    }

    /// Load the entries of earlier starts and keep the new ones in the same folder.
    pub fn open(&self, dir: &Path) -> std::io::Result<()> {
        fs::create_dir_all(dir)?;
        let mut all = self.0.lock().expect("log mutex poisoned");
        let Entries { normal, verbose, .. } = &mut *all;
        let opened = normal.open(dir.join("app.jsonl")).and_then(|_| verbose.open(dir.join("verbose.jsonl")));
        let mut old: Vec<_> = normal.entries.iter_mut().chain(&mut verbose.entries).filter(|e| e.earlier).collect();
        old.sort_by_key(|e| e.timestamp_ms);
        for (id, entry) in (1..).zip(old) {
            entry.id = id;
        }
        opened
    }

    pub fn push(
        &self,
        app: Option<&AppHandle>,
        level: LogLevel,
        component: &str,
        message: impl Into<String>,
    ) {
        let mut message: String = message.into();
        if let Some((end, _)) = message.char_indices().nth(MAX_MESSAGE) {
            message.truncate(end);
            message.push('…');
        }
        let mut new = vec![(level, component.to_string(), message)];
        while let Some((level, component, message)) = new.pop() {
            let Ok(mut all) = self.0.lock() else { return };
            let timestamp_ms = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            let entry = AppLogEntry { id: all.next_id, timestamp_ms, level, component, message, earlier: false };
            all.next_id += 1;
            let shelf = if level == LogLevel::Verbose { &mut all.verbose } else { &mut all.normal };
            if let Err(e) = shelf.push(entry.clone()) {
                // The page still shows the entries. Report the problem once.
                shelf.file = None;
                new.push((LogLevel::Warn, "app".into(), format!("New log entries are lost when the app closes. {e}")));
            }
            drop(all);
            if let Some(handle) = app {
                let _ = handle.emit("app_log", &entry);
            }
        }
    }

    pub fn list(&self) -> Vec<AppLogEntry> {
        let Ok(all) = self.0.lock() else { return Vec::new() };
        let mut list: Vec<_> = all.normal.entries.iter().chain(&all.verbose.entries).cloned().collect();
        list.sort_by_key(|e| e.id);
        list
    }

    pub fn clear(&self) -> Result<(), String> {
        let mut all = self.0.lock().map_err(|e| e.to_string())?;
        let Entries { normal, verbose, .. } = &mut *all;
        for shelf in [normal, verbose] {
            shelf.entries.clear();
            if let Some(path) = shelf.file.as_ref().map(|f| f.path.clone()) {
                shelf.rewrite(path).map_err(|e| format!("Could not clear the log file. {e}"))?;
            }
        }
        Ok(())
    }
}
