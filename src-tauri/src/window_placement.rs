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

const TITLEBAR_HEIGHT_LOGICAL: f64 = 48.0;
const TITLEBAR_MIN_WIDTH_LOGICAL: f64 = 100.0;
const TITLEBAR_MIN_HEIGHT_LOGICAL: f64 = 24.0;
const DEFAULT_MIN_WIDTH: u32 = 960;
const DEFAULT_MIN_HEIGHT: u32 = 600;

pub fn titlebar_visible_on_any_monitor(
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    scale_factor: f64,
    monitors: &[MonitorRect],
) -> bool {
    if monitors.is_empty() {
        return false;
    }
    let bar_h = (TITLEBAR_HEIGHT_LOGICAL * scale_factor).round() as i32;
    let min_w = (TITLEBAR_MIN_WIDTH_LOGICAL * scale_factor).round() as i32;
    let min_h = (TITLEBAR_MIN_HEIGHT_LOGICAL * scale_factor).round() as i32;
    let bar_w = width as i32;
    let bar_h = bar_h.min(height as i32);
    monitors.iter().any(|m| {
        let (overlap_w, overlap_h) = overlap_size(
            x,
            y,
            bar_w,
            bar_h,
            m.x,
            m.y,
            m.width as i32,
            m.height as i32,
        );
        overlap_w >= min_w && overlap_h >= min_h
    })
}

fn saved_titlebar_usable(window: &tauri::WebviewWindow) -> Result<bool, String> {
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
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let inner = window.inner_size().map_err(|e| e.to_string())?;
    if inner.width < 64 || inner.height < 48 {
        return Ok(false);
    }
    Ok(titlebar_visible_on_any_monitor(
        pos.x,
        pos.y,
        inner.width,
        inner.height,
        scale_factor,
        &monitors,
    ))
}

pub fn try_settle_window_clamp(window: &tauri::WebviewWindow) -> Result<bool, String> {
    if saved_titlebar_usable(window)? {
        return Ok(true);
    }
    let _ = apply_clamped_saved_state(window);
    saved_titlebar_usable(window)
}

fn overlap_size(
    ax: i32,
    ay: i32,
    aw: i32,
    ah: i32,
    bx: i32,
    by: i32,
    bw: i32,
    bh: i32,
) -> (i32, i32) {
    let left = ax.max(bx);
    let top = ay.max(by);
    let right = (ax + aw).min(bx + bw);
    let bottom = (ay + ah).min(by + bh);
    let w = (right - left).max(0);
    let h = (bottom - top).max(0);
    (w, h)
}

pub fn apply_clamped_saved_state(window: &tauri::WebviewWindow) -> Result<(), String> {
    use tauri::{PhysicalPosition, PhysicalSize};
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
    let was_maximized = window.is_maximized().map_err(|e| e.to_string())?;
    if was_maximized {
        window.unmaximize().map_err(|e| e.to_string())?;
    }
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let inner = window.inner_size().map_err(|e| e.to_string())?;
    let saved = SavedWindow {
        x: pos.x,
        y: pos.y,
        width: inner.width,
        height: inner.height,
        maximized: was_maximized,
    };
    let visible = titlebar_visible_on_any_monitor(
        saved.x,
        saved.y,
        saved.width,
        saved.height,
        scale_factor,
        &monitors,
    );
    if visible {
        if was_maximized {
            let _ = window.maximize();
        }
        return Ok(());
    }
    let min_w = logical_min_physical(DEFAULT_MIN_WIDTH, scale_factor);
    let min_h = logical_min_physical(DEFAULT_MIN_HEIGHT, scale_factor);
    let clamped = clamp_window_placement(
        SavedWindow {
            maximized: false,
            ..saved
        },
        scale_factor,
        &monitors,
        min_w,
        min_h,
    );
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
    if was_maximized {
        let _ = window.maximize();
    }
    Ok(())
}

fn logical_min_physical(logical: u32, scale_factor: f64) -> u32 {
    (logical as f64 * scale_factor).round() as u32
}

pub fn clamp_window_placement(
    saved: SavedWindow,
    scale_factor: f64,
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
    if titlebar_visible_on_any_monitor(
        saved.x,
        saved.y,
        saved.width,
        saved.height,
        scale_factor,
        monitors,
    ) {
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
    fn partly_off_right_edge_stays_put() {
        let saved = SavedWindow {
            x: 1820,
            y: 40,
            width: 1200,
            height: 800,
            maximized: false,
        };
        let out = clamp_window_placement(saved, 1.0, &[mon(0, 0, 1920, 1080)], 960, 600);
        assert_eq!(out, saved);
    }

    #[test]
    fn off_left_edge_with_usable_titlebar_stays_put() {
        let saved = SavedWindow {
            x: -80,
            y: 100,
            width: 1200,
            height: 800,
            maximized: false,
        };
        let monitors = [mon(0, 0, 1920, 1080)];
        assert!(titlebar_visible_on_any_monitor(
            saved.x,
            saved.y,
            saved.width,
            saved.height,
            1.0,
            &monitors
        ));
        let out = clamp_window_placement(saved, 1.0, &monitors, 960, 600);
        assert_eq!(out, saved);
    }

    #[test]
    fn one_pixel_corner_visible_moves() {
        let saved = SavedWindow {
            x: -1199,
            y: 0,
            width: 1200,
            height: 800,
            maximized: false,
        };
        let monitors = [mon(0, 0, 1920, 1080)];
        assert!(!titlebar_visible_on_any_monitor(
            saved.x,
            saved.y,
            saved.width,
            saved.height,
            1.0,
            &monitors
        ));
        let out = clamp_window_placement(saved, 1.0, &monitors, 960, 600);
        assert!(titlebar_visible_on_any_monitor(
            out.x,
            out.y,
            out.width,
            out.height,
            1.0,
            &monitors
        ));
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
            1.0,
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
        let monitors = [mon(0, 0, 1920, 1080)];
        let out = clamp_window_placement(saved, 1.0, &monitors, 960, 600);
        assert!(titlebar_visible_on_any_monitor(
            out.x,
            out.y,
            out.width,
            out.height,
            1.0,
            &monitors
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
        let out = clamp_window_placement(saved, 1.0, &monitors, 960, 600);
        assert!(titlebar_visible_on_any_monitor(
            out.x,
            out.y,
            out.width,
            out.height,
            1.0,
            &monitors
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
            1.0,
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
        let out = clamp_window_placement(saved, 1.0, &[], 960, 600);
        assert_eq!(out.width, 400.max(960));
        assert_eq!(out.height, 300.max(600));
    }
}
