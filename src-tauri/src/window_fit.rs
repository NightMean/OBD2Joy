//! Shrinks the interface when the window has less space than the pages need.

use crate::engine::logs::LogLevel;
use crate::record;
use tauri::{AppHandle, LogicalSize, Manager, Window, WindowEvent};

/// The smallest size that every page fits in at its normal size.
const PAGES: LogicalSize<f64> = LogicalSize { width: 900.0, height: 600.0 };

fn zoom(window: LogicalSize<f64>) -> f64 {
    (window.width / PAGES.width).min(window.height / PAGES.height).min(1.0)
}

/// A minimized window has no size and keeps its zoom.
pub fn fit(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    let result = window.inner_size().and_then(|size| {
        if size.width == 0 || size.height == 0 {
            return Ok(());
        }
        window.set_zoom(zoom(size.to_logical(window.scale_factor()?)))
    });
    if let Err(e) = result {
        record(app, LogLevel::Warn, "app", format!("Could not fit the interface to the window. {e}"));
    }
}

pub fn on_event(window: &Window, event: &WindowEvent) {
    if matches!(event, WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. }) {
        fit(window.app_handle());
    }
}
