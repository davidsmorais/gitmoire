use base64::Engine;
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OmarchyWallpaper {
    pub path: Option<String>,
    pub signature: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OmarchyTheme {
    pub wallpaper: Option<OmarchyWallpaper>,
    pub wallpapers: Vec<OmarchyWallpaper>,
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

fn background_link() -> Option<PathBuf> {
    current_base().map(|b| b.join("background"))
}

fn backgrounds_dir() -> Option<PathBuf> {
    theme_dir().map(|d| d.join("backgrounds"))
}

const OMARCHY_WALLPAPER_MAX_BYTES: u64 = 6_000_000;
const OMARCHY_THEME_WALLPAPER_COUNT: usize = 2;

fn wallpaper_mime(path: &str) -> Option<&'static str> {
    let ext = Path::new(path).extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "jpg" | "jpeg" => Some("image/jpeg"),
        "png" => Some("image/png"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "bmp" => Some("image/bmp"),
        "avif" => Some("image/avif"),
        _ => None,
    }
}

fn resolve_link_target(link: &Path) -> Option<PathBuf> {
    let target = std::fs::read_link(link).ok()?;
    let resolved = if target.is_absolute() {
        target
    } else {
        link.parent()?.join(target)
    };
    let meta = std::fs::metadata(&resolved).ok()?;
    if !meta.is_file() {
        return None;
    }
    Some(resolved)
}

fn wallpaper_from_path(resolved: &Path) -> Option<OmarchyWallpaper> {
    let meta = std::fs::metadata(resolved).ok()?;
    if !meta.is_file() {
        return None;
    }
    let path_str = resolved.to_string_lossy().to_string();
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let signature = fnv_hash(&[&path_str, &mtime.to_string(), &meta.len().to_string()]);
    Some(OmarchyWallpaper {
        path: Some(path_str),
        signature,
        bytes: meta.len(),
    })
}

fn is_image_file(path: &Path) -> bool {
    wallpaper_mime(&path.to_string_lossy()).is_some()
}

pub fn pick_theme_wallpapers(background: Option<&Path>, folder: &Path) -> Vec<PathBuf> {
    let mut picked: Vec<PathBuf> = Vec::new();
    if let Some(bg) = background {
        if is_image_file(bg) && bg.is_file() {
            picked.push(bg.to_path_buf());
        }
    }
    let mut entries: Vec<PathBuf> = match std::fs::read_dir(folder) {
        Ok(rd) => rd
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .filter(|p| p.is_file() && is_image_file(p))
            .collect(),
        Err(_) => Vec::new(),
    };
    entries.sort_by_key(|p| {
        p.file_name()
            .map(|n| n.to_string_lossy().to_lowercase())
            .unwrap_or_default()
    });
    for path in entries {
        if picked.len() >= OMARCHY_THEME_WALLPAPER_COUNT {
            break;
        }
        if picked.iter().any(|p| p == &path) {
            continue;
        }
        picked.push(path);
    }
    picked
}

pub fn read_theme_wallpapers() -> Vec<OmarchyWallpaper> {
    if !cfg!(target_os = "linux") {
        return Vec::new();
    }
    let Some(folder) = backgrounds_dir() else {
        return Vec::new();
    };
    let background = background_link().and_then(|l| resolve_link_target(&l));
    pick_theme_wallpapers(background.as_deref(), &folder)
        .iter()
        .filter_map(|p| wallpaper_from_path(p))
        .collect()
}

pub fn read_wallpaper() -> Option<OmarchyWallpaper> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    if let Some(link) = background_link() {
        if let Some(resolved) = resolve_link_target(&link) {
            if let Some(w) = wallpaper_from_path(&resolved) {
                return Some(w);
            }
        }
    }
    read_theme_wallpapers().into_iter().next()
}

fn file_data_url(path: &Path, max_bytes: u64) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > max_bytes {
        return None;
    }
    let mime = wallpaper_mime(&path.to_string_lossy())?;
    let bytes = std::fs::read(path).ok()?;
    Some(format!(
        "data:{};base64,{}",
        mime,
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

pub fn wallpapers_data_urls() -> Vec<String> {
    read_theme_wallpapers()
        .iter()
        .filter_map(|w| w.path.as_deref())
        .filter_map(|p| file_data_url(Path::new(p), OMARCHY_WALLPAPER_MAX_BYTES))
        .collect()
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
        wallpaper: None,
        wallpapers: Vec::new(),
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
    let wallpapers = read_theme_wallpapers();
    let wallpaper = read_wallpaper();
    let colors_text = colors_file().and_then(|p| read_text(&p));
    let alacritty_text = alacritty_file().and_then(|p| read_text(&p));
    if colors_text.is_none() && alacritty_text.is_none() {
        let mut t = unavailable();
        t.id = id;
        t.display_name = display_name;
        t.wallpaper = wallpaper.clone();
        t.wallpapers = wallpapers.clone();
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
    let mut hash_parts: Vec<&str> = vec![
        id.as_deref().unwrap_or(""),
        colors_text.as_deref().unwrap_or(""),
        alacritty_text.as_deref().unwrap_or(""),
        wallpaper
            .as_ref()
            .map(|w| w.signature.as_str())
            .unwrap_or(""),
    ];
    for w in &wallpapers {
        hash_parts.push(w.signature.as_str());
    }
    let hash = fnv_hash(&hash_parts);
    OmarchyTheme {
        wallpaper,
        wallpapers,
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

    #[test]
    fn wallpaper_mime_matches_common_backgrounds() {
        assert_eq!(wallpaper_mime("/x/1-kanagawa.jpg"), Some("image/jpeg"));
        assert_eq!(wallpaper_mime("photo.PNG"), Some("image/png"));
        assert_eq!(wallpaper_mime("art.webp"), Some("image/webp"));
        assert_eq!(wallpaper_mime("notes.txt"), None);
        assert_eq!(wallpaper_mime("noext"), None);
    }

    #[cfg(unix)]
    #[test]
    fn background_links_resolve_through_symlinks() {
        use std::os::unix::fs::symlink;
        let base = std::env::temp_dir().join(format!("gitmoire-omarchy-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(base.join("nested")).unwrap();
        let real = base.join("nested").join("wall.jpg");
        std::fs::write(&real, b"imagedata").unwrap();
        let link = base.join("background");
        let _ = std::fs::remove_file(&link);
        symlink(&real, &link).unwrap();
        let resolved = resolve_link_target(&link).expect("symlink resolves");
        assert_eq!(resolved, real);
        let expected = format!(
            "data:image/jpeg;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(b"imagedata")
        );
        assert_eq!(file_data_url(&real, 100), Some(expected));
        assert_eq!(file_data_url(&real, 4), None);
        let missing = base.join("nested").join("absent.jpg");
        symlink(&missing, base.join("background-missing")).unwrap();
        assert!(resolve_link_target(&base.join("background-missing")).is_none());
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn theme_wallpaper_pick_prefers_current_background_then_sorted_folder() {
        let base =
            std::env::temp_dir().join(format!("gitmoire-omarchy-pick-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let folder = base.join("backgrounds");
        std::fs::create_dir_all(&folder).unwrap();
        for name in ["b.png", "a.jpg", "c.webp"] {
            std::fs::write(folder.join(name), b"img").unwrap();
        }
        std::fs::write(folder.join("notes.txt"), b"not an image").unwrap();

        let background = folder.join("b.png");
        let picked = pick_theme_wallpapers(Some(&background), &folder);
        assert_eq!(picked.len(), 2);
        assert_eq!(picked[0], background);
        assert_eq!(picked[1], folder.join("a.jpg"));

        let no_background = pick_theme_wallpapers(None, &folder);
        assert_eq!(no_background.len(), 2);
        assert_eq!(no_background[0], folder.join("a.jpg"));
        assert_eq!(no_background[1], folder.join("b.png"));
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn theme_wallpaper_pick_handles_single_and_missing_folders() {
        let base = std::env::temp_dir().join(format!(
            "gitmoire-omarchy-pick-single-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&base);
        let folder = base.join("backgrounds");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("only.png"), b"img").unwrap();

        let picked = pick_theme_wallpapers(None, &folder);
        assert_eq!(picked.len(), 1);
        assert_eq!(picked[0], folder.join("only.png"));

        let missing = pick_theme_wallpapers(None, &base.join("absent"));
        assert!(missing.is_empty());

        let outside = base.join("desktop.jpg");
        std::fs::write(&outside, b"img").unwrap();
        let external = pick_theme_wallpapers(Some(&outside), &folder);
        assert_eq!(external.len(), 2);
        assert_eq!(external[0], outside);
        assert_eq!(external[1], folder.join("only.png"));
        let _ = std::fs::remove_dir_all(&base);
    }
}
