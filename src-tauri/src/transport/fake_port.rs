//! A serial port for tests, with an emulated adapter behind it.
use serialport::{ClearBuffer, DataBits, FlowControl, Parity, Result as PortResult, SerialPort, StopBits};
use std::io::{Error, ErrorKind, Read, Result as IoResult, Write};
use std::sync::{Arc, Mutex};
use std::time::Duration;

pub const LONG: [u8; 20] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];

/// The request and reply addresses of the modules in the car. Each has `1000` (short) and `2000` (long).
pub const MODULES: [(&str, &str); 9] = [
    ("7E0", "7E8"),
    ("712", "77C"),
    ("6F1:12", "612:F1"), // BMW
    ("6F1:30", "630:F1"),
    ("750:0F", "758:0F"), // Toyota
    ("61A", "483"),       // Smart and Mercedes
    ("24B", "64B"),       // General Motors
    ("18DA30F1", "18DAF130"),
    ("17FC0076", "17FE0076"), // VW Group
];

/// An adapter together with its car.
pub trait Device: Send + 'static {
    fn write_len(&mut self, buf: &[u8]) -> IoResult<usize> { Ok(buf.len()) }
    /// Take the text that the app sent and return the answer.
    fn receive(&mut self, text: &str) -> String;
    /// What the adapter sends by itself while the app waits.
    fn idle(&mut self) -> String { String::new() }
}

pub struct Port<D>(Arc<Mutex<D>>, Arc<Mutex<Vec<u8>>>);

impl<D: Device> Port<D> {
    pub fn open(device: D) -> (Box<dyn SerialPort>, Arc<Mutex<D>>) {
        let device = Arc::new(Mutex::new(device));
        (Box::new(Self(device.clone(), Arc::default())), device)
    }
}

impl<D: Device> Read for Port<D> {
    fn read(&mut self, buf: &mut [u8]) -> IoResult<usize> {
        let mut output = self.1.lock().unwrap();
        if output.is_empty() {
            output.extend(self.0.lock().unwrap().idle().bytes());
        }
        if output.is_empty() {
            std::thread::sleep(Duration::from_millis(1));
            return Err(Error::from(ErrorKind::TimedOut));
        }
        // USB packets have 64 bytes, so a line can come in two parts.
        let count = output.len().min(buf.len()).min(64);
        buf[..count].copy_from_slice(&output[..count]);
        output.drain(..count);
        Ok(count)
    }
}

impl<D: Device> Write for Port<D> {
    fn write(&mut self, buf: &[u8]) -> IoResult<usize> {
        let mut output = self.1.lock().unwrap();
        let mut device = self.0.lock().unwrap();
        let count = device.write_len(buf)?;
        let answer = device.receive(std::str::from_utf8(&buf[..count]).unwrap());
        output.extend(answer.bytes());
        Ok(count)
    }
    fn flush(&mut self) -> IoResult<()> { Ok(()) }
}

/// The adapter code only clears, reads and writes. The other functions have no effect.
impl<D: Device> SerialPort for Port<D> {
    fn clear(&self, _: ClearBuffer) -> PortResult<()> { self.1.lock().unwrap().clear(); Ok(()) }
    fn name(&self) -> Option<String> { None }
    fn baud_rate(&self) -> PortResult<u32> { Ok(115_200) }
    fn data_bits(&self) -> PortResult<DataBits> { Ok(DataBits::Eight) }
    fn flow_control(&self) -> PortResult<FlowControl> { Ok(FlowControl::None) }
    fn parity(&self) -> PortResult<Parity> { Ok(Parity::None) }
    fn stop_bits(&self) -> PortResult<StopBits> { Ok(StopBits::One) }
    fn timeout(&self) -> Duration { Duration::ZERO }
    fn set_baud_rate(&mut self, _: u32) -> PortResult<()> { Ok(()) }
    fn set_data_bits(&mut self, _: DataBits) -> PortResult<()> { Ok(()) }
    fn set_flow_control(&mut self, _: FlowControl) -> PortResult<()> { Ok(()) }
    fn set_parity(&mut self, _: Parity) -> PortResult<()> { Ok(()) }
    fn set_stop_bits(&mut self, _: StopBits) -> PortResult<()> { Ok(()) }
    fn set_timeout(&mut self, _: Duration) -> PortResult<()> { Ok(()) }
    fn write_request_to_send(&mut self, _: bool) -> PortResult<()> { Ok(()) }
    fn write_data_terminal_ready(&mut self, _: bool) -> PortResult<()> { Ok(()) }
    fn read_clear_to_send(&mut self) -> PortResult<bool> { Ok(true) }
    fn read_data_set_ready(&mut self) -> PortResult<bool> { Ok(true) }
    fn read_ring_indicator(&mut self) -> PortResult<bool> { Ok(false) }
    fn read_carrier_detect(&mut self) -> PortResult<bool> { Ok(true) }
    fn bytes_to_read(&self) -> PortResult<u32> { Ok(self.1.lock().unwrap().len() as u32) }
    fn bytes_to_write(&self) -> PortResult<u32> { Ok(0) }
    fn try_clone(&self) -> PortResult<Box<dyn SerialPort>> { Ok(Box::new(Self(self.0.clone(), self.1.clone()))) }
    fn set_break(&self) -> PortResult<()> { Ok(()) }
    fn clear_break(&self) -> PortResult<()> { Ok(()) }
}
