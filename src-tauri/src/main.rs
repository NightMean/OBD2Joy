#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    obd2joy_lib::run();
}
