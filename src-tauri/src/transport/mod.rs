pub mod elm327;
pub mod isotp;
pub mod simulator;

use crate::vehicle::schema::TransportConfig;
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SerialPortInfo {
    pub name: String,
    pub description: String,
    pub port_type: String,
}

#[derive(Debug, Error)]
pub enum TransportError {
    #[error("Serial port error: {0}")]
    Serial(#[from] serialport::Error),
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Invalid request: {0}")]
    InvalidRequest(String),
    #[error("Not connected")]
    NotConnected,
    #[error("Transport error: {0}")]
    Other(String),
}

/// Unified transport interface implemented by real ELM327/STN hardware and the simulator.
pub trait ObdTransport: Send {
    fn initialize(&mut self, cfg: &TransportConfig) -> Result<(), TransportError>;

    /// Send UDS Service 0x22 or OBD-II Mode 01/09 and return decoded payload bytes
    /// (stripped of positive response SID + DID/PID bytes).
    fn read_uds(
        &mut self,
        tx_header: &str,
        rx_header: &str,
        service: &str,
        id: &str,
        expected_frames: u8,
    ) -> Result<Option<Vec<u8>>, TransportError>;

    /// Read standard OBD-II Mode 09 PID 02 (17-character VIN) if supported.
    fn read_vin(&mut self) -> Result<Option<String>, TransportError>;

    fn start_passive_monitor(
        &mut self,
        can_filter: &str,
        can_mask: &str,
    ) -> Result<(), TransportError>;

    fn read_passive_frame(&mut self) -> Result<Option<(String, Vec<u8>)>, TransportError>;

    fn stop_passive_monitor(&mut self) -> Result<(), TransportError>;

    fn close(&mut self);
}

/// List available serial ports on Windows, Linux, and macOS.
pub fn list_serial_ports() -> Vec<SerialPortInfo> {
    let Ok(ports) = serialport::available_ports() else {
        return Vec::new();
    };
    ports
        .into_iter()
        .map(|p| {
            let (port_type, description) = match p.port_type {
                serialport::SerialPortType::UsbPort(info) => {
                    let desc = info
                        .product
                        .or(info.manufacturer)
                        .unwrap_or_else(|| format!("USB {:04X}:{:04X}", info.vid, info.pid));
                    ("usb".to_string(), desc)
                }
                serialport::SerialPortType::BluetoothPort => {
                    ("bluetooth".to_string(), "Bluetooth SPP".to_string())
                }
                serialport::SerialPortType::PciPort => ("pci".to_string(), "PCI Serial".to_string()),
                serialport::SerialPortType::Unknown => {
                    ("unknown".to_string(), "Serial Port".to_string())
                }
            };
            SerialPortInfo {
                name: p.port_name,
                description,
                port_type,
            }
        })
        .collect()
}
