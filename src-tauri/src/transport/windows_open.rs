use super::TransportError;
use std::collections::BTreeSet;
use std::sync::{mpsc, Mutex};
use std::time::Duration;

static OPENING: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

struct Opening(String);

impl Drop for Opening {
    fn drop(&mut self) {
        OPENING.lock().unwrap().remove(&self.0);
    }
}

// Windows can wait for a Bluetooth notification before serial I/O timeouts apply.
// Only open the handle here. A late result must never start a diagnostic session.
pub(super) fn open<T: Send + 'static>(
    name: &str,
    timeout: Duration,
    acquire: impl FnOnce() -> Result<T, TransportError> + Send + 'static,
) -> Result<T, TransportError> {
    let key = name.trim_start_matches(r"\\.\").to_ascii_uppercase();
    if !OPENING.lock().unwrap().insert(key.clone()) {
        return Err(TransportError::Other(
            "Windows is still opening this port. Finish or cancel pairing before retrying.".into(),
        ));
    }
    let pending = Opening(key);
    let (tx, rx) = mpsc::sync_channel(0);
    std::thread::Builder::new()
        .name("obd-open".into())
        .spawn(move || {
            let result = acquire();
            // If the caller timed out, dropping the unsent result closes the handle.
            drop(tx.send(result));
            drop(pending);
        })?;
    rx.recv_timeout(timeout).map_err(|error| {
        TransportError::Other(match error {
            mpsc::RecvTimeoutError::Timeout => "Windows did not open the port in time. Check pairing or reconnect the adapter and try again.".into(),
            mpsc::RecvTimeoutError::Disconnected => "Could not open the port. Reconnect the adapter and try again.".into(),
        })
    })?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timeout_blocks_duplicate_open_and_closes_late_handle() {
        let (release, wait) = mpsc::channel();
        let (handle, closed) = mpsc::channel::<()>();
        let result = open("delayed", Duration::ZERO, move || {
            wait.recv().unwrap();
            Ok(handle)
        });
        assert!(result.is_err());
        let duplicate = open("DELAYED", Duration::from_secs(3), || Ok(()));
        assert!(
            matches!(duplicate, Err(TransportError::Other(reason)) if reason.contains("still opening"))
        );
        release.send(()).unwrap();
        assert_eq!(
            closed.recv_timeout(Duration::from_secs(3)),
            Err(mpsc::RecvTimeoutError::Disconnected)
        );
        assert_eq!(
            open("other", Duration::from_secs(3), || Ok(42)).unwrap(),
            42
        );
    }
}
