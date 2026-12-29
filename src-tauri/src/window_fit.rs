//! The size of the interface. It also shrinks when the window has less space than the pages need.

use crate::engine::logs::LogLevel;
use crate::record;
use std::sync::atomic::{AtomicU32, Ordering};
use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewWindow, Window, WindowEvent};

/// The smallest size that every page fits in at 100%.
const PAGES: LogicalSize<f64> = LogicalSize { width: 900.0, height: 600.0 };

/// The chosen size in percent. The configuration describes the window at 100%.
static CHOSEN: AtomicU32 = AtomicU32::new(100);

fn zoom(window: LogicalSize<f64>, chosen: u32) -> f64 {
    (window.width / PAGES.width).min(window.height / PAGES.height).min(f64::from(chosen) / 100.0)
}

/// A minimized window has no size and keeps its zoom.
fn fit(window: &WebviewWindow) -> tauri::Result<()> {
    let size = window.inner_size()?;
    if size.width == 0 || size.height == 0 {
        return Ok(());
    }
    window.set_zoom(zoom(size.to_logical(window.scale_factor()?), CHOSEN.load(Ordering::Relaxed)))
}

/// Resizes the window around its center and keeps it inside the free space of the screen.
fn scale(window: &WebviewWindow, factor: f64) -> tauri::Result<()> {
    if window.is_maximized()? || window.is_minimized()? || window.is_fullscreen()? {
        return Ok(());
    }
    let Some(monitor) = window.current_monitor()?.or(window.primary_monitor()?) else { return Ok(()) };
    let (inner, outer, position, area) = (window.inner_size()?, window.outer_size()?, window.outer_position()?, monitor.work_area());
    let side = |inner: u32, outer: u32, free: u32| {
        let frame = outer.saturating_sub(inner);
        ((f64::from(inner) * factor).round() as u32).min(free.saturating_sub(frame))
    };
    let size = PhysicalSize::new(side(inner.width, outer.width, area.size.width), side(inner.height, outer.height, area.size.height));
    let place = |at: i32, before: u32, after: u32, outer: u32, start: i32, free: u32| {
        let grown = after as i32 - before as i32;
        (at - grown / 2).min(start + free as i32 - outer as i32 - grown).max(start)
    };
    window.set_size(size)?;
    window.set_position(PhysicalPosition::new(
        place(position.x, inner.width, size.width, outer.width, area.position.x, area.size.width),
        place(position.y, inner.height, size.height, outer.height, area.position.y, area.size.height),
    ))
}

pub fn choose(app: &AppHandle, percent: u32) {
    let Some(window) = app.get_webview_window("main") else { return };
    let before = CHOSEN.swap(percent, Ordering::Relaxed);
    let resized = if percent == before { Ok(()) } else { scale(&window, f64::from(percent) / f64::from(before)) };
    if let Err(e) = resized.and_then(|_| fit(&window)) {
        record(app, LogLevel::Warn, "app", format!("Could not change the interface size. {e}"));
    }
}

pub fn on_event(window: &Window, event: &WindowEvent) {
    if !matches!(event, WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. }) {
        return;
    }
    let app = window.app_handle();
    let Some(window) = app.get_webview_window(window.label()) else { return };
    if let Err(e) = fit(&window) {
        record(app, LogLevel::Warn, "app", format!("Could not fit the interface to the window. {e}"));
    }
}
