//! The adapter at a serial port. The app finds out its type after it opens the port.
use super::elm327::Elm327Transport;
use super::slcan::{self, SlcanTransport};
use super::{ObdTransport, TransportError};
use crate::vehicle::policy;
use crate::vehicle::schema::{CanProtocol, CombinedRead, TransportConfig};
use log::info;
use serialport::{SerialPort, SerialPortType};
use std::time::Duration;

pub struct SerialAdapter {
    port_name: String,
    baud_rate: u32,
    timeout_ms: u64,
    adapter: Option<Box<dyn ObdTransport>>,
}

impl SerialAdapter {
    pub fn new(port_name: String, baud_rate: u32, timeout_ms: u64) -> Self {
        Self { port_name, baud_rate, timeout_ms, adapter: None }
    }

    fn find(&self) -> Result<Box<dyn ObdTransport>, TransportError> {
        let mut port = self.open_port()?;
        // CAN adapters have a USB plug. Do not delay a Bluetooth adapter, or send a command that it could
        // answer too late.
        let ports = serialport::available_ports().unwrap_or_default();
        if let Some(SerialPortType::UsbPort(usb)) = ports.into_iter().find(|p| p.port_name == self.port_name).map(|p| p.port_type) {
            let canable = matches!((usb.vid, usb.pid), (0xAD50, 0x60C4) | (0x16D0, 0x117E));
            if let Some(version) = slcan::identify(port.as_mut(), canable)? {
                return Ok(Box::new(SlcanTransport::new(self.port_name.clone(), port, version)));
            }
        }
        Ok(Box::new(Elm327Transport::new(self.port_name.clone(), self.baud_rate, self.timeout_ms, port)))
    }

    fn open_port(&self) -> Result<Box<dyn SerialPort>, TransportError> {
        info!("Opening serial port {} at {} baud", self.port_name, self.baud_rate);
        let builder = serialport::new(&self.port_name, self.baud_rate).timeout(Duration::from_millis(50));
        #[cfg(windows)]
        return super::windows_open::open(&self.port_name, Duration::from_secs(20), move || {
            builder.open().map_err(open_error)
        });
        #[cfg(not(windows))]
        builder.open().map_err(open_error)
    }

    fn connected(&mut self) -> Result<&mut dyn ObdTransport, TransportError> {
        match &mut self.adapter {
            Some(adapter) => Ok(adapter.as_mut()),
            None => Err(TransportError::NotConnected),
        }
    }
}

/// The advice for a port that does not open. The adapter itself did not answer yet.
fn open_error(error: serialport::Error) -> TransportError {
    let denied = error.kind() == serialport::ErrorKind::Io(std::io::ErrorKind::PermissionDenied);
    let advice = if cfg!(target_os = "linux") && denied {
        "Add your user to the dialout group, then sign out and sign in again."
    } else {
        "Check that the adapter has power and that no other app uses it, then try again."
    };
    TransportError::Other(format!("The port did not open. {advice} ({})", error.to_string().trim()))
}

impl ObdTransport for SerialAdapter {
    fn initialize(&mut self, cfg: &TransportConfig) -> Result<(), TransportError> {
        policy::transport(cfg).map_err(TransportError::InvalidRequest)?;
        // Detection initializes again to try another protocol. Ports open exclusively, so keep the handle.
        if self.adapter.is_none() {
            self.adapter = Some(self.find()?);
        }
        self.connected()?.initialize(cfg)
    }

    fn supports_protocol(&self, protocol: CanProtocol) -> bool {
        self.adapter.as_ref().is_some_and(|adapter| adapter.supports_protocol(protocol))
    }

    fn share_filter(&mut self, routes: &[(String, String)]) -> Result<(), TransportError> {
        self.connected()?.share_filter(routes)
    }

    fn adapter(&self) -> String {
        self.adapter.as_ref().map_or_else(|| "not connected".into(), |adapter| adapter.adapter())
    }

    fn read_uds(&mut self, tx: &str, rx: &str, service: &str, id: &str, frames: u8) -> Result<Option<Vec<u8>>, TransportError> {
        self.connected()?.read_uds(tx, rx, service, id, frames)
    }

    fn read_combined(&mut self, tx: &str, reads: &[CombinedRead]) -> Result<Vec<Option<Vec<u8>>>, TransportError> {
        self.connected()?.read_combined(tx, reads)
    }

    fn read_vin(&mut self) -> Result<Option<String>, TransportError> {
        self.connected()?.read_vin()
    }

    fn start_passive_monitor(&mut self, filter: &str, mask: &str) -> Result<(), TransportError> {
        self.connected()?.start_passive_monitor(filter, mask)
    }

    fn read_passive_frame(&mut self) -> Result<Option<(String, Vec<u8>)>, TransportError> {
        self.connected()?.read_passive_frame()
    }

    fn stop_passive_monitor(&mut self) -> Result<(), TransportError> {
        self.connected()?.stop_passive_monitor()
    }

    fn close(&mut self) {
        if let Some(mut adapter) = self.adapter.take() {
            adapter.close();
        }
    }
}
