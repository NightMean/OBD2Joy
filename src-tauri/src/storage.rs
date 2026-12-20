use std::fs;
use std::io::Write;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};

// Only replace the last usable file once all bytes have reached disk.
pub(crate) fn atomic_write(path: &Path, body: &[u8]) -> Result<(), String> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let parent = path.parent().ok_or("Missing destination folder")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let mut retries = 8;
    let (tmp, mut file) = loop {
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let tmp = path.with_extension(format!("{}-{n}.tmp", std::process::id()));
        match fs::File::create_new(&tmp) {
            Ok(file) => break (tmp, file),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists && retries > 0 => retries -= 1,
            Err(e) => return Err(e.to_string()),
        }
    };
    let written = file.write_all(body).and_then(|_| file.sync_all());
    drop(file);
    if let Err(e) = written.and_then(|_| fs::rename(&tmp, path)) {
        let mut message =
            format!("Could not save the file. Check free space and folder permissions. {e}");
        if let Err(cleanup) = fs::remove_file(&tmp) {
            message.push_str(&format!(" Temporary file cleanup failed. {cleanup}"));
        }
        return Err(message);
    }
    Ok(())
}
