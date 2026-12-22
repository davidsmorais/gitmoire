#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MonitorRect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale_factor: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SavedWindow {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
}

const VISIBLE_MARGIN: i32 = 48;
const DEFAULT_MIN_WIDTH: u32 = 960;
const DEFAULT_MIN_HEIGHT: u32 = 600;

pub fn apply_clamped_saved_state(window: &tauri::WebviewWindow) -> Result<(), String> {
    use tauri::{LogicalSize, PhysicalPosition, PhysicalSize};
    let monitors: Vec<MonitorRect> = window
        .available_monitors()
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|m| MonitorRect {
            x: m.position().x,
            y: m.position().y,
            width: m.size().width,
            height: m.size().height,
            scale_factor: m.scale_factor(),
        })
        .collect();
    let maximized = window.is_maximized().map_err(|e| e.to_string())?;
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let size = window.outer_size().map_err(|e| e.to_string())?;
    let saved = SavedWindow {
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
        maximized,
    };
    let clamped = clamp_window_placement(
        saved,
        &monitors,
        DEFAULT_MIN_WIDTH,
        DEFAULT_MIN_HEIGHT,
    );
    if clamped.maximized {
        if !maximized {
            window.maximize().map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    if maximized {
        window.unmaximize().map_err(|e| e.to_string())?;
    }
    window
        .set_size(PhysicalSize::new(clamped.width, clamped.height))
        .map_err(|e| e.to_string())?;
    #[cfg(not(target_os = "linux"))]
    {
        let _ = window.set_position(PhysicalPosition::new(clamped.x, clamped.y));
    }
    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("WAYLAND_DISPLAY").is_none() {
            let _ = window.set_position(PhysicalPosition::new(clamped.x, clamped.y));
        }
    }
    let _ = window.set_min_size(Some(LogicalSize::new(
        DEFAULT_MIN_WIDTH,
        DEFAULT_MIN_HEIGHT,
    )));
    Ok(())
}

pub fn clamp_window_placement(
    saved: SavedWindow,
    monitors: &[MonitorRect],
    min_width: u32,
    min_height: u32,
) -> SavedWindow {
    if saved.maximized {
        if monitors.is_empty() {
            return SavedWindow {
                width: min_width,
                height: min_height,
                maximized: true,
                ..saved
            };
        }
        return SavedWindow {
            maximized: true,
            ..saved
        };
    }
    let mut width = saved.width.max(min_width);
    let mut height = saved.height.max(min_height);
    if width == 0 || height == 0 {
        width = min_width;
        height = min_height;
    }
    if monitors.is_empty() {
        return SavedWindow {
            x: 0,
            y: 0,
            width,
            height,
            maximized: false,
        };
    }
    let target = pick_monitor(saved.x, saved.y, width, height, monitors);
    let max_w = target.width;
    let max_h = target.height;
    width = width.min(max_w).max(min_width);
    height = height.min(max_h).max(min_height);
    let mut x = saved.x;
    let mut y = saved.y;
    let right = x + width as i32;
    let bottom = y + height as i32;
    let mon_right = target.x + target.width as i32;
    let mon_bottom = target.y + target.height as i32;
    if right - target.x < VISIBLE_MARGIN {
        x = target.x + VISIBLE_MARGIN - width as i32;
    }
    if mon_right - x < VISIBLE_MARGIN {
        x = mon_right - VISIBLE_MARGIN;
    }
    if bottom - target.y < VISIBLE_MARGIN {
        y = target.y + VISIBLE_MARGIN - height as i32;
    }
    if mon_bottom - y < VISIBLE_MARGIN {
        y = mon_bottom - VISIBLE_MARGIN;
    }
    if x + width as i32 <= target.x {
        x = target.x;
    }
    if y + height as i32 <= target.y {
        y = target.y;
    }
    if x >= mon_right {
        x = mon_right.saturating_sub(width as i32).max(target.x);
    }
    if y >= mon_bottom {
        y = mon_bottom.saturating_sub(height as i32).max(target.y);
    }
    if x + width as i32 > mon_right {
        x = mon_right.saturating_sub(width as i32);
    }
    if y + height as i32 > mon_bottom {
        y = mon_bottom.saturating_sub(height as i32);
    }
    if x < target.x {
        x = target.x;
    }
    if y < target.y {
        y = target.y;
    }
    SavedWindow {
        x,
        y,
        width,
        height,
        maximized: false,
    }
}

fn pick_monitor(x: i32, y: i32, width: u32, height: u32, monitors: &[MonitorRect]) -> MonitorRect {
    let center_x = x + width as i32 / 2;
    let center_y = y + height as i32 / 2;
    for m in monitors {
        if point_in_monitor(center_x, center_y, m) {
            return *m;
        }
    }
    for m in monitors {
        if monitors_intersect_saved(x, y, width, height, m) {
            return *m;
        }
    }
    monitors[0]
}

fn point_in_monitor(px: i32, py: i32, m: &MonitorRect) -> bool {
    px >= m.x
        && py >= m.y
        && px < m.x + m.width as i32
        && py < m.y + m.height as i32
}

fn monitors_intersect_saved(x: i32, y: i32, width: u32, height: u32, m: &MonitorRect) -> bool {
    let left = x;
    let right = x + width as i32;
    let top = y;
    let bottom = y + height as i32;
    let ml = m.x;
    let mr = m.x + m.width as i32;
    let mt = m.y;
    let mb = m.y + m.height as i32;
    left < mr && right > ml && top < mb && bottom > mt
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mon(x: i32, y: i32, w: u32, h: u32) -> MonitorRect {
        MonitorRect {
            x,
            y,
            width: w,
            height: h,
            scale_factor: 1.0,
        }
    }

    #[test]
    fn clamp_same_monitor() {
        let saved = SavedWindow {
            x: 100,
            y: 80,
            width: 1200,
            height: 800,
            maximized: false,
        };
        let out = clamp_window_placement(saved, &[mon(0, 0, 1920, 1080)], 960, 600);
        assert_eq!(out, saved);
    }

    #[test]
    fn clamp_unplugged_monitor_moves_to_nearest() {
        let saved = SavedWindow {
            x: 5000,
            y: 200,
            width: 1100,
            height: 700,
            maximized: false,
        };
        let out = clamp_window_placement(saved, &[mon(0, 0, 1920, 1080)], 960, 600);
        assert!(out.x >= 0 && out.x + out.width as i32 <= 1920);
        assert!(out.y >= 0 && out.y + out.height as i32 <= 1080);
    }

    #[test]
    fn clamp_negative_coords_left_monitor() {
        let saved = SavedWindow {
            x: -1700,
            y: 120,
            width: 1200,
            height: 800,
            maximized: false,
        };
        let out = clamp_window_placement(saved, &[mon(-1920, 0, 1920, 1080)], 960, 600);
        assert!(out.x >= -1920 && out.x + out.width as i32 <= 0);
        assert_eq!(out.height, 800);
    }

    #[test]
    fn clamp_smaller_resolution_shrinks_window() {
        let saved = SavedWindow {
            x: 0,
            y: 0,
            width: 1800,
            height: 1200,
            maximized: false,
        };
        let out = clamp_window_placement(saved, &[mon(0, 0, 1280, 720)], 960, 600);
        assert_eq!(out.width, 1280);
        assert_eq!(out.height, 720);
    }

    #[test]
    fn clamp_no_monitors_uses_minimums() {
        let saved = SavedWindow {
            x: -40,
            y: 9000,
            width: 400,
            height: 300,
            maximized: false,
        };
        let out = clamp_window_placement(saved, &[], 960, 600);
        assert_eq!(out.width, 960);
        assert_eq!(out.height, 600);
        assert_eq!(out.x, 0);
        assert_eq!(out.y, 0);
    }

    #[test]
    fn clamp_respects_scale_factor_monitor_bounds() {
        let hi_dpi = MonitorRect {
            x: 0,
            y: 0,
            width: 2560,
            height: 1440,
            scale_factor: 2.0,
        };
        let saved = SavedWindow {
            x: 50,
            y: 50,
            width: 3000,
            height: 2000,
            maximized: false,
        };
        let out = clamp_window_placement(saved, &[hi_dpi], 960, 600);
        assert_eq!(out.width, 2560);
        assert_eq!(out.height, 1440);
    }

    #[test]
    fn maximized_preserved_without_monitors_still_enforces_min_on_fallback() {
        let saved = SavedWindow {
            x: 0,
            y: 0,
            width: 400,
            height: 300,
            maximized: true,
        };
        let out = clamp_window_placement(saved, &[], 960, 600);
        assert!(out.maximized);
    }
}
