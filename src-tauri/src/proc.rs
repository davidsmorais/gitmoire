use std::ffi::{OsStr, OsString};
use std::path::PathBuf;
use std::process::Command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

// Set by the AppImage runtime, linuxdeploy's AppRun + GTK hook, or by
// `prepare_linux_appimage_webview_env`, with values that only make sense for the
// bundled webview. Children get them removed outright; every other variable whose
// value points into the mount is filtered entry-by-entry (see `appimage_env_overrides`).
const APPIMAGE_LAUNCHER_VARS: &[&str] = &[
    "APPIMAGE",
    "APPDIR",
    "OWD",
    "ARGV0",
    "GDK_BACKEND",
    "GTK_THEME",
    "PYTHONDONTWRITEBYTECODE",
    "WEBKIT_DISABLE_DMABUF_RENDERER",
    "WEBKIT_DISABLE_GPU_RENDERING",
    "LIBGL_ALWAYS_INDIRECT",
];

#[cfg(target_os = "linux")]
pub(crate) fn prepare_linux_appimage_webview_env() {
    if std::env::var_os("APPIMAGE").is_some() {
        unsafe {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
            std::env::set_var("WEBKIT_DISABLE_GPU_RENDERING", "1");
            std::env::set_var("LIBGL_ALWAYS_INDIRECT", "1");
        }
    }
}

pub fn hidden<S: AsRef<OsStr>>(program: S) -> Command {
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    strip_appimage_runtime_env(&mut command);
    command
}

pub(crate) fn appimage_runtime_dir() -> Option<PathBuf> {
    std::env::var_os("APPDIR")
        .map(PathBuf::from)
        .filter(|dir| !dir.as_os_str().is_empty())
}

/// Drops every `:`-separated entry that lives inside `appdir` (plus empty entries,
/// which PATH-style lookups treat as the cwd). `None` when nothing is left.
pub(crate) fn path_list_without_appdir(value: &OsStr, appdir: &str) -> Option<OsString> {
    let trimmed = appdir.trim_end_matches('/');
    if trimmed.is_empty() {
        return Some(value.to_os_string());
    }
    let prefix = format!("{trimmed}/");
    let kept: Vec<_> = std::env::split_paths(value)
        .filter(|entry| {
            let text = entry.to_string_lossy();
            !text.is_empty() && text != trimmed && !text.starts_with(&prefix)
        })
        .collect();
    if kept.is_empty() {
        return None;
    }
    std::env::join_paths(kept).ok()
}

/// Env edits that undo the AppImage launcher for a child process: `Some` sets the
/// scrubbed value, `None` removes the variable. Empty outside an AppImage.
///
/// linuxdeploy's AppRun prepends the mount to PATH, LD_LIBRARY_PATH, XDG_DATA_DIRS,
/// PYTHONPATH, PERLLIB, QT_PLUGIN_PATH, GST_PLUGIN_SYSTEM_PATH* and sets PYTHONHOME;
/// the GTK hook adds GTK_*/GDK_*/GIO_*/GSETTINGS_* pointing into it. Inherited by a
/// shell, PYTHONHOME alone breaks every Python script (zsh plugins such as
/// alias-tips) and the bundled `usr/bin/xdg-open` shadows the system one.
fn appimage_env_overrides() -> Vec<(OsString, Option<OsString>)> {
    match appimage_runtime_dir() {
        Some(appdir) => env_overrides_for_appdir(&appdir.to_string_lossy(), std::env::vars_os()),
        None => Vec::new(),
    }
}

fn env_overrides_for_appdir(
    appdir: &str,
    vars: impl Iterator<Item = (OsString, OsString)>,
) -> Vec<(OsString, Option<OsString>)> {
    let appdir = appdir.trim_end_matches('/');
    if appdir.is_empty() {
        return Vec::new();
    }
    let mut overrides: Vec<(OsString, Option<OsString>)> = APPIMAGE_LAUNCHER_VARS
        .iter()
        .map(|name| (OsString::from(name), None))
        .collect();
    for (name, value) in vars {
        if APPIMAGE_LAUNCHER_VARS.iter().any(|v| OsStr::new(v) == name) {
            continue;
        }
        if !value.to_string_lossy().contains(appdir) {
            continue;
        }
        overrides.push((name, path_list_without_appdir(&value, appdir)));
    }
    overrides
}

fn strip_appimage_runtime_env(command: &mut Command) {
    for (name, value) in appimage_env_overrides() {
        match value {
            Some(value) => command.env(name, value),
            None => command.env_remove(name),
        };
    }
}

pub(crate) fn strip_appimage_runtime_env_for_pty(cmd: &mut portable_pty::CommandBuilder) {
    for (name, value) in appimage_env_overrides() {
        match value {
            Some(value) => cmd.env(name, value),
            None => cmd.env_remove(name),
        };
    }
}

#[cfg(test)]
mod tests {
    use std::ffi::{OsStr, OsString};
    use std::path::Path;

    use super::{env_overrides_for_appdir, path_list_without_appdir};

    fn rust_sources(dir: &Path, out: &mut Vec<std::path::PathBuf>) {
        for entry in std::fs::read_dir(dir).expect("read src dir").flatten() {
            let path = entry.path();
            if path.is_dir() {
                rust_sources(&path, out);
            } else if path.extension().is_some_and(|ext| ext == "rs") {
                out.push(path);
            }
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn library_path_keeps_entries_outside_the_appdir() {
        let scrubbed = path_list_without_appdir(
            OsStr::new("/tmp/.mount_ab12/usr/lib:/usr/lib"),
            "/tmp/.mount_ab12",
        )
        .expect("keeps system entries");
        assert_eq!(scrubbed, OsString::from("/usr/lib"));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn library_path_drops_exact_appdir_and_children_only() {
        assert_eq!(
            path_list_without_appdir(OsStr::new("/tmp/.mount_ab12"), "/tmp/.mount_ab12"),
            None
        );
        assert_eq!(
            path_list_without_appdir(
                OsStr::new("/tmp/.mount_ab12/usr/lib:/tmp/.mount_ab12-extra/lib"),
                "/tmp/.mount_ab12"
            )
            .as_deref(),
            Some(OsStr::new("/tmp/.mount_ab12-extra/lib"))
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn path_list_drops_double_slash_and_empty_entries() {
        assert_eq!(
            path_list_without_appdir(
                OsStr::new("/tmp/.mount_ab12//usr/lib/gtk-3.0:/usr/lib64/gtk-3.0:"),
                "/tmp/.mount_ab12/"
            )
            .as_deref(),
            Some(OsStr::new("/usr/lib64/gtk-3.0"))
        );
        assert_eq!(
            path_list_without_appdir(OsStr::new("/tmp/.mount_ab12/usr/"), "/tmp/.mount_ab12"),
            None
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn overrides_undo_the_linuxdeploy_launcher_env() {
        // Captured from a real Arch AppImage launch (0.5.0).
        let m = "/tmp/.mount_gitmoiBBoBEl";
        let vars = [
            ("PYTHONHOME", format!("{m}/usr/")),
            ("PYTHONPATH", format!("{m}/usr/share/pyshared/:")),
            (
                "PERLLIB",
                format!("{m}/usr/share/perl5/:{m}/usr/lib/perl5/:"),
            ),
            (
                "PATH",
                format!("{m}/usr/bin/:{m}/bin/:/home/u/.local/bin:/usr/bin"),
            ),
            (
                "XDG_DATA_DIRS",
                format!("{m}/usr/share/:{m}/usr/share:/usr/share:/usr/local/share"),
            ),
            (
                "GTK_PATH",
                format!("{m}//usr/lib/gtk-3.0:/usr/lib64/gtk-3.0"),
            ),
            (
                "GDK_PIXBUF_MODULE_FILE",
                format!("{m}//usr/lib/gdk-pixbuf-2.0/2.10.0/loaders.cache"),
            ),
            (
                "GST_PLUGIN_SYSTEM_PATH_1_0",
                format!("{m}/usr/lib/gstreamer-1.0:"),
            ),
            ("GDK_BACKEND", "x11".to_string()),
            ("ARGV0", "/home/u/gitmoire.AppImage".to_string()),
            ("HOME", "/home/u".to_string()),
        ]
        .map(|(k, v)| (OsString::from(k), OsString::from(v)));
        let overrides = env_overrides_for_appdir(m, vars.into_iter());
        let get = |name: &str| {
            overrides
                .iter()
                .find(|(k, _)| k == name)
                .map(|(_, v)| v.as_ref().map(|v| v.to_string_lossy().to_string()))
        };
        assert_eq!(get("PYTHONHOME"), Some(None));
        assert_eq!(get("PYTHONPATH"), Some(None));
        assert_eq!(get("PERLLIB"), Some(None));
        assert_eq!(get("GDK_PIXBUF_MODULE_FILE"), Some(None));
        assert_eq!(get("GST_PLUGIN_SYSTEM_PATH_1_0"), Some(None));
        assert_eq!(get("GDK_BACKEND"), Some(None));
        assert_eq!(get("ARGV0"), Some(None));
        assert_eq!(get("APPDIR"), Some(None));
        assert_eq!(
            get("PATH"),
            Some(Some("/home/u/.local/bin:/usr/bin".into()))
        );
        assert_eq!(
            get("XDG_DATA_DIRS"),
            Some(Some("/usr/share:/usr/local/share".into()))
        );
        assert_eq!(get("GTK_PATH"), Some(Some("/usr/lib64/gtk-3.0".into())));
        assert_eq!(get("HOME"), None);
        assert!(env_overrides_for_appdir("", std::iter::empty()).is_empty());
    }

    #[test]
    fn every_spawn_goes_through_hidden() {
        let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut files = Vec::new();
        rust_sources(&src, &mut files);
        let mut offenders = Vec::new();
        for file in files {
            if file.file_name().is_some_and(|name| name == "proc.rs") {
                continue;
            }
            let text = std::fs::read_to_string(&file).expect("read source");
            for (index, line) in text.lines().enumerate() {
                if line.contains("Command::new(") {
                    offenders.push(format!("{}:{}", file.display(), index + 1));
                }
            }
        }
        assert!(
            offenders.is_empty(),
            "spawn without proc::hidden (flashes a console window on Windows): {}",
            offenders.join(", ")
        );
    }
}
