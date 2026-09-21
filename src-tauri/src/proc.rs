use std::ffi::{OsStr, OsString};
use std::path::PathBuf;
use std::process::Command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const APPIMAGE_RUNTIME_VARS: &[&str] = &["APPIMAGE", "APPDIR", "OWD"];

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

pub(crate) fn library_path_without_appdir(value: &OsStr, appdir: &str) -> Option<OsString> {
    let trimmed = appdir.trim_end_matches('/');
    if trimmed.is_empty() {
        return Some(value.to_os_string());
    }
    let prefix = format!("{trimmed}/");
    let kept: Vec<_> = std::env::split_paths(value)
        .filter(|entry| {
            let text = entry.to_string_lossy();
            text != trimmed && !text.starts_with(&prefix)
        })
        .collect();
    if kept.is_empty() {
        return None;
    }
    std::env::join_paths(kept).ok()
}

fn strip_appimage_runtime_env(command: &mut Command) {
    for var in APPIMAGE_RUNTIME_VARS {
        command.env_remove(var);
    }
    if let Some(appdir) = appimage_runtime_dir() {
        let name = OsStr::new("LD_LIBRARY_PATH");
        if let Some(current) = std::env::var_os(name) {
            match library_path_without_appdir(&current, &appdir.to_string_lossy()) {
                Some(scrubbed) => {
                    command.env(name, scrubbed);
                }
                None => {
                    command.env_remove(name);
                }
            }
        }
    }
}

pub(crate) fn strip_appimage_runtime_env_for_pty(cmd: &mut portable_pty::CommandBuilder) {
    for var in APPIMAGE_RUNTIME_VARS {
        cmd.env_remove(*var);
    }
    if let Some(appdir) = appimage_runtime_dir() {
        let name = OsStr::new("LD_LIBRARY_PATH");
        if let Some(current) = std::env::var_os(name) {
            match library_path_without_appdir(&current, &appdir.to_string_lossy()) {
                Some(scrubbed) => {
                    cmd.env(name, scrubbed);
                }
                None => {
                    cmd.env_remove(name);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::ffi::{OsStr, OsString};
    use std::path::Path;

    use super::library_path_without_appdir;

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

    #[test]
    fn library_path_keeps_entries_outside_the_appdir() {
        let scrubbed = library_path_without_appdir(
            OsStr::new("/tmp/.mount_ab12/usr/lib:/usr/lib"),
            "/tmp/.mount_ab12",
        )
        .expect("keeps system entries");
        assert_eq!(scrubbed, OsString::from("/usr/lib"));
    }

    #[test]
    fn library_path_drops_exact_appdir_and_children_only() {
        assert_eq!(
            library_path_without_appdir(OsStr::new("/tmp/.mount_ab12"), "/tmp/.mount_ab12"),
            None
        );
        assert_eq!(
            library_path_without_appdir(
                OsStr::new("/tmp/.mount_ab12/usr/lib:/tmp/.mount_ab12-extra/lib"),
                "/tmp/.mount_ab12"
            )
            .as_deref(),
            Some(OsStr::new("/tmp/.mount_ab12-extra/lib"))
        );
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
