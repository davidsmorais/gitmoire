use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OmarchyTheme {
    pub available: bool,
    pub id: Option<String>,
    pub display_name: Option<String>,
    pub mode: String,
    pub schema: String,
    pub background: String,
    pub foreground: String,
    pub accent: String,
    pub selection: String,
    pub muted: String,
    pub surface: String,
    pub surface_raised: String,
    pub surface_overlay: String,
    pub border: String,
    pub border_subtle: String,
    pub muted_foreground: String,
    pub faint_foreground: String,
    pub light_foreground: String,
    pub bright_foreground: String,
    pub cursor: String,
    pub red: String,
    pub green: String,
    pub yellow: String,
    pub orange: String,
    pub blue: String,
    pub magenta: String,
    pub cyan: String,
    pub brown: String,
    pub hash: String,
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

fn current_base() -> Option<PathBuf> {
    home_dir().map(|h| {
        h.join(".local")
            .join("state")
            .join("omarchy")
            .join("current")
    })
}

fn theme_dir() -> Option<PathBuf> {
    current_base().map(|b| b.join("theme"))
}

fn theme_name_file() -> Option<PathBuf> {
    current_base().map(|b| b.join("theme.name"))
}

fn colors_file() -> Option<PathBuf> {
    theme_dir().map(|d| d.join("colors.toml"))
}

fn alacritty_file() -> Option<PathBuf> {
    theme_dir().map(|d| d.join("alacritty.toml"))
}

pub fn is_available() -> bool {
    if !cfg!(target_os = "linux") {
        return false;
    }
    if let Some(f) = colors_file() {
        if f.is_file() {
            return true;
        }
    }
    if let Some(f) = alacritty_file() {
        if f.is_file() {
            return true;
        }
    }
    if let Some(h) = home_dir() {
        if h.join(".config").join("omarchy").join("themes").is_dir() {
            return true;
        }
    }
    PathBuf::from("/usr/share/omarchy").is_dir()
}

fn read_text(path: &PathBuf) -> Option<String> {
    std::fs::read_to_string(path).ok()
}

fn clean_value(raw: &str) -> String {
    let t = raw.trim();
    if (t.starts_with('"') && t.ends_with('"') && t.len() >= 2)
        || (t.starts_with('\'') && t.ends_with('\'') && t.len() >= 2)
    {
        return t[1..t.len() - 1].trim().to_string();
    }
    t.split_whitespace().next().unwrap_or("").to_string()
}

fn is_hex_color(v: &str) -> bool {
    let t = v.trim();
    if !t.starts_with('#') {
        return false;
    }
    let h = &t[1..];
    (h.len() == 6 || h.len() == 3) && h.chars().all(|c| c.is_ascii_hexdigit())
}

fn parse_flat_toml(text: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with('[') {
            continue;
        }
        let Some(eq) = line.find('=') else { continue };
        let key = line[..eq].trim().to_lowercase();
        let val = clean_value(&line[eq + 1..]);
        if is_hex_color(&val) || key == "mode" {
            out.insert(key, val);
        }
    }
    out
}

fn parse_alacritty(text: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let mut section = String::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if line.starts_with('[') && line.ends_with(']') {
            section = line[1..line.len() - 1].trim().to_lowercase();
            continue;
        }
        let Some(eq) = line.find('=') else { continue };
        let key = line[..eq].trim().to_lowercase();
        let val = clean_value(&line[eq + 1..]);
        if !is_hex_color(&val) {
            continue;
        }
        let full = if section.is_empty() {
            key
        } else {
            format!("{}:{}", section.replace('.', ":"), key)
        };
        out.insert(full, val);
    }
    out
}

fn alacritty_get(map: &HashMap<String, String>, keys: &[&str]) -> Option<String> {
    for k in keys {
        if let Some(v) = map.get(*k) {
            return Some(v.clone());
        }
    }
    None
}

fn pick(first: Option<String>, fallback: impl Into<String>) -> String {
    first.unwrap_or_else(|| fallback.into())
}

fn hex_luminance(hex: &str) -> Option<f64> {
    let h = hex.trim().trim_start_matches('#');
    let full = if h.len() == 3 {
        h.chars().flat_map(|c| [c, c]).collect::<String>()
    } else if h.len() == 6 {
        h.to_string()
    } else {
        return None;
    };
    let r = u8::from_str_radix(&full[0..2], 16).ok()? as f64 / 255.0;
    let g = u8::from_str_radix(&full[2..4], 16).ok()? as f64 / 255.0;
    let b = u8::from_str_radix(&full[4..6], 16).ok()? as f64 / 255.0;
    let lin = |c: f64| {
        if c <= 0.03928 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    };
    Some(0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b))
}

fn infer_mode(background: &str) -> String {
    match hex_luminance(background) {
        Some(l) if l > 0.45 => "light".to_string(),
        _ => "dark".to_string(),
    }
}

fn prettify_id(id: &str) -> String {
    id.split('-')
        .filter(|w| !w.is_empty())
        .map(|w| {
            let mut c = w.chars();
            match c.next() {
                Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn fnv_hash(parts: &[&str]) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for p in parts {
        for b in p.as_bytes() {
            h ^= *b as u64;
            h = h.wrapping_mul(0x100000001b3);
        }
        h ^= 0xff;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{:x}", h)
}

fn unavailable() -> OmarchyTheme {
    OmarchyTheme {
        available: false,
        id: None,
        display_name: None,
        mode: "dark".to_string(),
        schema: "none".to_string(),
        background: "#000000".to_string(),
        foreground: "#ffffff".to_string(),
        accent: "#ffffff".to_string(),
        selection: "#000000".to_string(),
        muted: "#000000".to_string(),
        surface: "#000000".to_string(),
        surface_raised: "#000000".to_string(),
        surface_overlay: "#000000".to_string(),
        border: "#000000".to_string(),
        border_subtle: "#000000".to_string(),
        muted_foreground: "#ffffff".to_string(),
        faint_foreground: "#ffffff".to_string(),
        light_foreground: "#ffffff".to_string(),
        bright_foreground: "#ffffff".to_string(),
        cursor: "#ffffff".to_string(),
        red: "#ffffff".to_string(),
        green: "#ffffff".to_string(),
        yellow: "#ffffff".to_string(),
        orange: "#ffffff".to_string(),
        blue: "#ffffff".to_string(),
        magenta: "#ffffff".to_string(),
        cyan: "#ffffff".to_string(),
        brown: "#ffffff".to_string(),
        hash: "unavailable".to_string(),
    }
}

pub fn read() -> OmarchyTheme {
    if !is_available() {
        return unavailable();
    }
    let id = theme_name_file()
        .and_then(|p| read_text(&p))
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty());
    let display_name = id.clone().map(|v| prettify_id(&v));
    let colors_text = colors_file().and_then(|p| read_text(&p));
    let alacritty_text = alacritty_file().and_then(|p| read_text(&p));
    if colors_text.is_none() && alacritty_text.is_none() {
        let mut t = unavailable();
        t.id = id;
        t.display_name = display_name;
        return t;
    }
    let flat = colors_text
        .as_deref()
        .map(parse_flat_toml)
        .unwrap_or_default();
    let rich = flat.contains_key("dark_background")
        || flat.contains_key("lighter_background")
        || flat.contains_key("darker_background")
        || flat.contains_key("bright_foreground");
    let alac = alacritty_text
        .as_deref()
        .map(parse_alacritty)
        .unwrap_or_default();
    let get = |keys: &[&str], ali: &[&str]| -> Option<String> {
        for k in keys {
            if let Some(v) = flat.get(*k) {
                return Some(v.clone());
            }
        }
        alacritty_get(&alac, ali)
    };
    let background = pick(
        get(&["background"], &["colors:primary:background"]),
        "#0f0f17",
    );
    let foreground = pick(
        get(&["foreground"], &["colors:primary:foreground"]),
        "#e8f0ff",
    );
    let accent = pick(
        get(
            &["accent"],
            &[
                "colors:normal:blue",
                "colors:primary:foreground",
                "colors:bright:blue",
            ],
        ),
        "#6bc7f5",
    );
    let normal_red = get(&["red", "color1"], &["colors:normal:red"]);
    let normal_green = get(&["green", "color2"], &["colors:normal:green"]);
    let normal_yellow = get(&["yellow", "color3"], &["colors:normal:yellow"]);
    let normal_blue = get(&["blue", "color4"], &["colors:normal:blue"]);
    let normal_magenta = get(&["magenta", "color5"], &["colors:normal:magenta"]);
    let normal_cyan = get(&["cyan", "color6"], &["colors:normal:cyan"]);
    let white_dim = get(&["color7"], &["colors:normal:white"]);
    let bright_black = get(&["color8", "muted"], &["colors:bright:black"]);
    let selection = pick(
        get(
            &["selection", "selection_background", "lighter_background"],
            &["colors:selection:background", "colors:normal:black"],
        ),
        "#22222e",
    );
    let muted = pick(
        get(&["muted", "color8"], &["colors:bright:black"]),
        "#424260",
    );
    let surface = pick(
        get(
            &["lighter_background", "color0", "dark_background"],
            &["colors:normal:black", "colors:selection:background"],
        ),
        "#17171f",
    );
    let surface_raised = pick(
        get(
            &["selection", "selection_background", "lighter_background"],
            &["colors:selection:background"],
        ),
        selection.clone(),
    );
    let surface_overlay = pick(
        get(
            &["selection", "selection_background", "color8"],
            &["colors:bright:black", "colors:selection:background"],
        ),
        selection.clone(),
    );
    let border = pick(
        get(
            &["muted", "color8", "selection"],
            &["colors:bright:black", "colors:normal:black"],
        ),
        muted.clone(),
    );
    let border_subtle = pick(
        get(
            &[
                "selection",
                "selection_background",
                "color0",
                "dark_background",
            ],
            &["colors:normal:black", "colors:selection:background"],
        ),
        selection.clone(),
    );
    let muted_foreground = pick(
        get(
            &["dark_foreground", "color7", "muted"],
            &["colors:normal:white", "colors:bright:black"],
        ),
        white_dim.clone().unwrap_or_else(|| "#6b6b89".to_string()),
    );
    let faint_foreground = pick(
        get(
            &["muted", "color8", "dark_foreground"],
            &["colors:bright:black"],
        ),
        bright_black.clone().unwrap_or_else(|| muted.clone()),
    );
    let light_foreground = pick(
        get(
            &["light_foreground", "bright_foreground", "foreground"],
            &["colors:primary:foreground", "colors:bright:white"],
        ),
        foreground.clone(),
    );
    let bright_foreground = pick(
        get(
            &["bright_foreground", "light_foreground", "foreground"],
            &["colors:bright:white", "colors:primary:foreground"],
        ),
        foreground.clone(),
    );
    let cursor = pick(
        get(
            &["cursor"],
            &["colors:cursor:cursor", "colors:primary:foreground"],
        ),
        accent.clone(),
    );
    let red = pick(normal_red, "#bb324c");
    let green = pick(normal_green, "#b4f09e");
    let yellow = pick(normal_yellow, "#fbde66");
    let orange = pick(
        get(&["orange", "brown"], &["colors:bright:yellow"]),
        "#ff9d62",
    );
    let blue = pick(normal_blue, "#6bc7f5");
    let magenta = pick(normal_magenta, "#cfa3f5");
    let cyan = pick(normal_cyan, "#66eeaa");
    let brown = pick(get(&["brown", "orange"], &[]), "#c7c56c");
    let mode = flat
        .get("mode")
        .map(|m| m.to_lowercase())
        .filter(|m| m == "dark" || m == "light")
        .unwrap_or_else(|| infer_mode(&background));
    let schema = if rich {
        "rich"
    } else if !flat.is_empty() {
        "minimal"
    } else {
        "alacritty"
    }
    .to_string();
    let hash = fnv_hash(&[
        id.as_deref().unwrap_or(""),
        colors_text.as_deref().unwrap_or(""),
        alacritty_text.as_deref().unwrap_or(""),
    ]);
    OmarchyTheme {
        available: true,
        id,
        display_name,
        mode,
        schema,
        background,
        foreground,
        accent,
        selection,
        muted,
        surface,
        surface_raised,
        surface_overlay,
        border,
        border_subtle,
        muted_foreground,
        faint_foreground,
        light_foreground,
        bright_foreground,
        cursor,
        red,
        green,
        yellow,
        orange,
        blue,
        magenta,
        cyan,
        brown,
        hash,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flat_parses_both_schemas() {
        let rich = "mode = \"dark\"\naccent = \"#66eeaa\"\ndark_background = \"#07070f\"\n";
        let m = parse_flat_toml(rich);
        assert_eq!(m.get("accent").map(String::as_str), Some("#66eeaa"));
        let minimal = "accent = \"#0073ff\"\ncolor0 = \"#212130\"\n";
        let n = parse_flat_toml(minimal);
        assert_eq!(n.get("color0").map(String::as_str), Some("#212130"));
    }

    #[test]
    fn alacritty_sections_stay_distinct() {
        let t = "[colors.primary]\nbackground = '#0d0d1a'\n[colors.normal]\nblack = '#212130'\n";
        let m = parse_alacritty(t);
        assert_eq!(
            m.get("colors:primary:background").map(String::as_str),
            Some("#0d0d1a")
        );
        assert_eq!(
            m.get("colors:normal:black").map(String::as_str),
            Some("#212130")
        );
    }

    #[test]
    fn mode_inference_matches_luminance() {
        assert_eq!(infer_mode("#0d0d1a"), "dark");
        assert_eq!(infer_mode("#f5f5f5"), "light");
    }
}
