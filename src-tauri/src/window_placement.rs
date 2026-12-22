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

const TITLEBAR_WIDTH: i32 = 100;
const TITLEBAR_HEIGHT: i32 = 48;
const DEFAULT_MIN_WIDTH: u32 = 960;
const DEFAULT_MIN_HEIGHT: u32 = 600;

pub fn titlebar_visible_on_any_monitor(
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    monitors: &[MonitorRect],
) -> bool {
    if monitors.is_empty() {
        return false;
    }
    let bar_w = TITLEBAR_WIDTH.min(width as i32);
    let bar_h = TITLEBAR_HEIGHT.min(height as i32);
    monitors
        .iter()
        .any(|m| rects_intersect(x, y, bar_w, bar_h, m.x, m.y, m.width, m.height))
}

fn rects_intersect(ax: i32, ay: i32, aw: i32, ah: i32, bx: i32, by: i32, bw: u32, bh: u32) -> bool {
    let ar = ax.saturating_add(aw);
    let ab = ay.saturating_add(ah);
    let br = bx + bw as i32;
    let bb = by + bh as i32;
    ax < br && ar > bx && ay < bb && ab > by
}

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
    let scale_factor = window.scale_factor().map_err(|e| e.to_string())?;
    let maximized = window.is_maximized().map_err(|e| e.to_string())?;
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let inner = window.inner_size().map_err(|e| e.to_string())?;
    let saved = SavedWindow {
        x: pos.x,
        y: pos.y,
        width: inner.width,
        height: inner.height,
        maximized,
    };
    if maximized {
        if titlebar_visible_on_any_monitor(saved.x, saved.y, saved.width, saved.height, &monitors) {
            return Ok(());
        }
        let _ = window.unmaximize();
    }
    let min_w = logical_min_physical(DEFAULT_MIN_WIDTH, scale_factor);
    let min_h = logical_min_physical(DEFAULT_MIN_HEIGHT, scale_factor);
    if titlebar_visible_on_any_monitor(saved.x, saved.y, saved.width, saved.height, &monitors) {
        return Ok(());
    }
    let clamped = clamp_window_placement(saved, &monitors, min_w, min_h);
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
    Ok(())
}

fn logical_min_physical(logical: u32, scale_factor: f64) -> u32 {
    (logical as f64 * scale_factor).round() as u32
}

pub fn clamp_window_placement(
    saved: SavedWindow,
    monitors: &[MonitorRect],
    min_width: u32,
    min_height: u32,
) -> SavedWindow {
    if monitors.is_empty() {
        return SavedWindow {
            x: 0,
            y: 0,
            width: saved.width.max(min_width),
            height: saved.height.max(min_height),
            maximized: false,
        };
    }
    if titlebar_visible_on_any_monitor(saved.x, saved.y, saved.width, saved.height, monitors) {
        return saved;
    }
    let mut width = saved.width.max(min_width);
    let mut height = saved.height.max(min_height);
    if width == 0 || height == 0 {
        width = min_width;
        height = min_height;
    }
    let target = pick_nearest_monitor(
        saved.x + width as i32 / 2,
        saved.y + height as i32 / 2,
        monitors,
    );
    width = width.min(target.width).max(min_width);
    height = height.min(target.height).max(min_height);
    let mut x = saved.x;
    let mut y = saved.y;
    let mon_right = target.x + target.width as i32;
    let mon_bottom = target.y + target.height as i32;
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

fn pick_nearest_monitor(cx: i32, cy: i32, monitors: &[MonitorRect]) -> MonitorRect {
    let mut best = monitors[0];
    let mut best_dist = i128::MAX;
    for m in monitors {
        let nx = cx.clamp(m.x, m.x + m.width as i32);
        let ny = cy.clamp(m.y, m.y + m.height as i32);
        let dx = (cx - nx) as i128;
        let dy = (cy - ny) as i128;
        let dist = dx * dx + dy * dy;
        if dist < best_dist {
            best_dist = dist;
            best = *m;
        }
    }
    best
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
    fn partly_off_edge_stays_put() {
        let saved = SavedWindow {
            x: 1820,
            y: 40,
            width: 1200,
            height: 800,
            maximized: false,
        };
        let out = clamp_window_placement(saved, &[mon(0, 0, 1920, 1080)], 960, 600);
        assert_eq!(out, saved);
    }

    #[test]
    fn across_two_monitors_stays_put() {
        let saved = SavedWindow {
            x: 1800,
            y: 200,
            width: 800,
            height: 600,
            maximized: false,
        };
        let out = clamp_window_placement(
            saved,
            &[mon(0, 0, 1920, 1080), mon(1920, 0, 1920, 1080)],
            960,
            600,
        );
        assert_eq!(out, saved);
    }

    #[test]
    fn titlebar_above_top_edge_moves_onto_monitor() {
        let saved = SavedWindow {
            x: 200,
            y: -60,
            width: 1100,
            height: 700,
            maximized: false,
        };
        let out = clamp_window_placement(saved, &[mon(0, 0, 1920, 1080)], 960, 600);
        assert!(titlebar_visible_on_any_monitor(
            out.x,
            out.y,
            out.width,
            out.height,
            &[mon(0, 0, 1920, 1080)]
        ));
        assert!(out.y >= 0);
    }

    #[test]
    fn unplugged_monitor_moves_to_nearest() {
        let saved = SavedWindow {
            x: 5000,
            y: 200,
            width: 1100,
            height: 700,
            maximized: false,
        };
        let monitors = [mon(0, 0, 1920, 1080)];
        let out = clamp_window_placement(saved, &monitors, 960, 600);
        assert!(titlebar_visible_on_any_monitor(
            out.x, out.y, out.width, out.height, &monitors
        ));
    }

    #[test]
    fn pick_nearest_not_first_monitor() {
        let saved = SavedWindow {
            x: 2500,
            y: 400,
            width: 800,
            height: 600,
            maximized: false,
        };
        let out = clamp_window_placement(
            saved,
            &[mon(0, 0, 1920, 1080), mon(1920, 0, 1920, 1080)],
            960,
            600,
        );
        assert!(out.x >= 1920);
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
        assert_eq!(out.width, 400.max(960));
        assert_eq!(out.height, 300.max(600));
    }
}
