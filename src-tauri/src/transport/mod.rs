mod elm327;
#[cfg(test)]
mod fake_port;
mod isotp;
mod rules;
mod serial;
#[cfg(any(test, debug_assertions))]
pub mod simulator;
mod slcan;
mod trace;
#[cfg(any(windows, test))]
mod windows_open;

use crate::vehicle::schema::{CanProtocol, CombinedRead, TransportConfig};
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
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
    /// The app cannot use this address in this car or with this adapter. Other addresses still work.
    #[error("{0}")]
    Address(String),
    #[error("Not connected")]
    NotConnected,
    #[error("{0}")]
    Other(String),
}

/// An adapter with an ELM327 or STN chip, or a CAN adapter. Development builds and tests also have a simulator.
pub trait ObdTransport: Send {
    fn initialize(&mut self, cfg: &TransportConfig) -> Result<(), TransportError>;

    /// Can the adapter start a profile with this protocol? Call it after `initialize`.
    fn supports_protocol(&self, _protocol: CanProtocol) -> bool {
        true
    }

    /// Prepare the adapter for a session that reads the modules at these request and reply
    /// addresses. Call it after `initialize`. Without it, each change of module costs more time.
    fn share_filter(&mut self, _routes: &[(String, String)]) -> Result<(), TransportError> {
        Ok(())
    }

    /// The adapter in words, for the log. Call it after `initialize`.
    fn adapter(&self) -> String;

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

    /// Read values of several modules with one request to `tx`. Each `None` needs its own read.
    /// It works only after `share_filter`.
    fn read_combined(
        &mut self,
        _tx: &str,
        reads: &[CombinedRead],
    ) -> Result<Vec<Option<Vec<u8>>>, TransportError> {
        Ok(vec![None; reads.len()])
    }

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

/// Prepare the adapter at a serial port. `initialize` opens the port.
pub fn open(port_name: Option<String>, baud_rate: u32, timeout_ms: u64) -> Box<dyn ObdTransport> {
    let port = port_name.unwrap_or_default();
    #[cfg(debug_assertions)]
    if port == simulator::PORT {
        return Box::new(simulator::SimulatorTransport::new());
    }
    Box::new(serial::SerialAdapter::new(port, baud_rate, timeout_ms))
}

/// List available serial ports on Windows, Linux, and macOS.
pub fn list_serial_ports() -> Vec<SerialPortInfo> {
    let ports = serialport::available_ports().unwrap_or_default();
    #[cfg(target_os = "windows")]
    let win_meta = windows_port_metadata();

    let mut result: Vec<SerialPortInfo> = ports
        .into_iter()
        .map(|p| {
            let (mut port_type, mut description) = match p.port_type {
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

            #[cfg(target_os = "windows")]
            if let Some((wt, wd)) = win_meta.get(&p.port_name.to_uppercase()) {
                if port_type == "unknown" || port_type == "bluetooth" {
                    port_type = wt.clone();
                    description = wd.clone();
                }
            }

            SerialPortInfo {
                name: p.port_name,
                description,
                port_type,
            }
        })
        .collect();

    // Sort Bluetooth/USB OBD adapters before internal PCI/unknown ports.
    result.sort_by_key(|p| match p.port_type.as_str() {
        "bluetooth" if p.description.contains("Outgoing") => 0,
        "usb" => 1,
        "bluetooth" => 2,
        "unknown" => 3,
        _ => 4,
    });
    #[cfg(debug_assertions)]
    result.push(SerialPortInfo {
        name: simulator::PORT.into(),
        description: "Simulator (development build)".into(),
        port_type: "unknown".into(),
    });
    result
}

#[cfg(target_os = "windows")]
fn windows_port_metadata() -> std::collections::HashMap<String, (String, String)> {
    use std::collections::HashMap;
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_LOCAL_MACHINE,
        KEY_READ, REG_SZ, REG_VALUE_TYPE,
    };

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn enum_subkeys(root: HKEY, path: &str) -> Vec<String> {
        let mut hkey = HKEY::default();
        let wpath = to_wide(path);
        if unsafe { RegOpenKeyExW(root, PCWSTR(wpath.as_ptr()), 0, KEY_READ, &mut hkey) }.is_err() {
            return Vec::new();
        }
        let mut out = Vec::new();
        let mut idx = 0u32;
        loop {
            let mut buf = [0u16; 256];
            let mut len = buf.len() as u32;
            let res = unsafe {
                RegEnumKeyExW(
                    hkey,
                    idx,
                    windows::core::PWSTR(buf.as_mut_ptr()),
                    &mut len,
                    None,
                    windows::core::PWSTR::null(),
                    None,
                    None,
                )
            };
            if res.is_err() {
                break;
            }
            out.push(String::from_utf16_lossy(&buf[..len as usize]));
            idx += 1;
        }
        unsafe { let _ = RegCloseKey(hkey); }
        out
    }

    fn read_reg_str(root: HKEY, path: &str, value: &str) -> Option<String> {
        let mut hkey = HKEY::default();
        let wpath = to_wide(path);
        if unsafe { RegOpenKeyExW(root, PCWSTR(wpath.as_ptr()), 0, KEY_READ, &mut hkey) }.is_err() {
            return None;
        }
        let wval = to_wide(value);
        let mut ty = REG_VALUE_TYPE::default();
        let mut bytes = [0u8; 512];
        let mut len = bytes.len() as u32;
        let res = unsafe {
            RegQueryValueExW(
                hkey,
                PCWSTR(wval.as_ptr()),
                None,
                Some(&mut ty),
                Some(bytes.as_mut_ptr()),
                Some(&mut len),
            )
        };
        unsafe { let _ = RegCloseKey(hkey); }
        if res.is_err() || ty != REG_SZ || len < 2 {
            return None;
        }
        let u16s: Vec<u16> = bytes[..len as usize]
            .as_chunks::<2>().0.iter()
            .map(|c| u16::from_le_bytes(*c))
            .take_while(|&ch| ch != 0)
            .collect();
        Some(String::from_utf16_lossy(&u16s))
    }

    fn read_reg_bytes(root: HKEY, path: &str, value: &str) -> Option<Vec<u8>> {
        let mut hkey = HKEY::default();
        let wpath = to_wide(path);
        if unsafe { RegOpenKeyExW(root, PCWSTR(wpath.as_ptr()), 0, KEY_READ, &mut hkey) }.is_err() {
            return None;
        }
        let wval = to_wide(value);
        let mut bytes = [0u8; 256];
        let mut len = bytes.len() as u32;
        let res = unsafe {
            RegQueryValueExW(
                hkey,
                PCWSTR(wval.as_ptr()),
                None,
                None,
                Some(bytes.as_mut_ptr()),
                Some(&mut len),
            )
        };
        unsafe { let _ = RegCloseKey(hkey); }
        if res.is_err() || len == 0 {
            return None;
        }
        Some(bytes[..len as usize].to_vec())
    }

    let mut map = HashMap::new();

    // 1. Map Bluetooth MAC -> Friendly Device Name (e.g. "Android-Vlink")
    let mut bt_names: HashMap<String, String> = HashMap::new();
    let bth_devs = r"SYSTEM\CurrentControlSet\Services\BTHPORT\Parameters\Devices";
    for mac in enum_subkeys(HKEY_LOCAL_MACHINE, bth_devs) {
        let dev_path = format!(r"{}\{}", bth_devs, mac);
        if let Some(raw) = read_reg_bytes(HKEY_LOCAL_MACHINE, &dev_path, "Name") {
            let trimmed: Vec<u8> = raw.into_iter().take_while(|&b| b != 0).collect();
            if let Ok(name) = String::from_utf8(trimmed) {
                if !name.is_empty() {
                    bt_names.insert(mac.to_uppercase(), name);
                }
            }
        }
    }

    // 2. Scan BTHENUM SPP COM ports
    let bthenum = r"SYSTEM\CurrentControlSet\Enum\BTHENUM";
    for dev in enum_subkeys(HKEY_LOCAL_MACHINE, bthenum) {
        let dev_path = format!(r"{}\{}", bthenum, dev);
        for inst in enum_subkeys(HKEY_LOCAL_MACHINE, &dev_path) {
            let inst_path = format!(r"{}\{}", dev_path, inst);
            let param_path = format!(r"{}\Device Parameters", inst_path);
            if let Some(port) = read_reg_str(HKEY_LOCAL_MACHINE, &param_path, "PortName") {
                let inst_upper = inst.to_uppercase();
                let mac_match = bt_names.iter().find(|(mac, _)| inst_upper.contains(mac.as_str()));
                let desc = if let Some((_, bt_name)) = mac_match {
                    format!("{bt_name} (Outgoing Bluetooth SPP)")
                } else if dev.to_uppercase().contains("LOCALMFG&0000") {
                    "Bluetooth SPP (Incoming)".to_string()
                } else {
                    "Bluetooth SPP".to_string()
                };
                map.insert(port.to_uppercase(), ("bluetooth".to_string(), desc));
            }
        }
    }

    // 3. Scan PCI serial ports (e.g. Intel AMT SOL)
    let pci = r"SYSTEM\CurrentControlSet\Enum\PCI";
    for dev in enum_subkeys(HKEY_LOCAL_MACHINE, pci) {
        let dev_path = format!(r"{}\{}", pci, dev);
        for inst in enum_subkeys(HKEY_LOCAL_MACHINE, &dev_path) {
            let inst_path = format!(r"{}\{}", dev_path, inst);
            let param_path = format!(r"{}\Device Parameters", inst_path);
            if let Some(port) = read_reg_str(HKEY_LOCAL_MACHINE, &param_path, "PortName") {
                let friendly = read_reg_str(HKEY_LOCAL_MACHINE, &inst_path, "FriendlyName")
                    .or_else(|| read_reg_str(HKEY_LOCAL_MACHINE, &inst_path, "DeviceDesc"))
                    .unwrap_or_else(|| "PCI Serial Port".to_string());
                let clean = friendly.split(';').next_back().unwrap_or(&friendly).trim().to_string();
                map.entry(port.to_uppercase())
                    .or_insert(("pci".to_string(), clean));
            }
        }
    }

    map
}
