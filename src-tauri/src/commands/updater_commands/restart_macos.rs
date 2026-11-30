#[cfg(any(target_os = "macos", test))]
use std::path::{Path, PathBuf};

#[cfg(any(target_os = "macos", all(test, unix)))]
use std::ffi::OsString;

#[cfg(target_os = "macos")]
use std::process::Command;

#[cfg(target_os = "macos")]
use tauri::{AppHandle, Manager};

#[cfg(any(target_os = "macos", all(test, unix)))]
const RELAUNCH_SCRIPT: &str = r#"
bundle="$1"
pid="$2"
bundle_id="$3"
log_path="$4"
open_command="$5"
lsappinfo_command="$6"
sleep_command="$7"
pid_polls="$8"
ls_polls="$9"
shift 9
open_attempts="$1"
poll_delay="$2"
retry_delay="$3"
shift 3

log() {
    if [ -n "$log_path" ]; then
        printf '%s %s\n' "$(/bin/date '+%Y-%m-%dT%H:%M:%S%z' 2>/dev/null)" "$*" 2>/dev/null >> "$log_path" || :
    fi
}

if [ -n "$log_path" ] && [ -f "$log_path" ]; then
    log_size=$(/usr/bin/wc -c 2>/dev/null < "$log_path")
    if [ "${log_size:-0}" -gt 262144 ] 2>/dev/null; then
        printf '' 2>/dev/null > "$log_path" || :
    fi
fi
log "relaunch helper started; pid=$pid"

remaining="$pid_polls"
while [ "$remaining" -gt 0 ] && kill -0 "$pid" 2>/dev/null; do
    "$sleep_command" "$poll_delay"
    remaining=$((remaining - 1))
done
if kill -0 "$pid" 2>/dev/null; then
    log "PID wait exhausted"
else
    log "PID exited"
fi

# LaunchServices can retain the registration after the process has exited.
remaining="$ls_polls"
while [ "$remaining" -gt 0 ]; do
    registration=$("$lsappinfo_command" find "bundleid=$bundle_id" 2>/dev/null)
    status=$?
    if [ "$status" -ne 0 ]; then
        log "LaunchServices wait skipped; lsappinfo exit=$status"
        break
    fi
    if [ -z "$registration" ]; then
        log "LaunchServices registration cleared"
        break
    fi
    "$sleep_command" "$poll_delay"
    remaining=$((remaining - 1))
done
if [ "$remaining" -eq 0 ]; then
    log "LaunchServices wait exhausted"
fi

launch() {
    if [ "$mode" = fallback ]; then
        set -- -n "$bundle" "$@"
    else
        set -- "$bundle" "$@"
    fi
    output=$("$open_command" "$@" 2>&1)
    status=$?
    log "open mode=$mode attempt=$attempt exit=$status"
    if [ -n "$output" ]; then
        log "$output"
    fi
    return "$status"
}

# An empty argument list must not introduce --args.
if [ "$#" -gt 0 ]; then
    set -- --args "$@"
fi
mode=normal
attempt=1
while [ "$attempt" -le "$open_attempts" ]; do
    if launch "$@"; then
        log "relaunch succeeded"
        exit 0
    fi
    if [ "$attempt" -lt "$open_attempts" ]; then
        "$sleep_command" "$retry_delay"
    fi
    attempt=$((attempt + 1))
done

log "normal open attempts exhausted; trying -n fallback"
mode=fallback
attempt=1
launch "$@"
status=$?
log "relaunch finished; exit=$status"
exit "$status"
"#;

#[cfg(any(target_os = "macos", all(test, unix)))]
struct RelaunchOptions<'a> {
    open_command: &'a Path,
    lsappinfo_command: &'a Path,
    sleep_command: &'a Path,
    pid_polls: u32,
    ls_polls: u32,
    open_attempts: u32,
    poll_delay: &'a str,
    retry_delay: &'a str,
}

#[cfg(any(target_os = "macos", all(test, unix)))]
impl Default for RelaunchOptions<'_> {
    fn default() -> Self {
        Self {
            open_command: Path::new("/usr/bin/open"),
            lsappinfo_command: Path::new("/usr/bin/lsappinfo"),
            sleep_command: Path::new("/bin/sleep"),
            pid_polls: 100,
            ls_polls: 30,
            open_attempts: 5,
            poll_delay: "0.1",
            retry_delay: "0.5",
        }
    }
}

#[cfg(any(target_os = "macos", all(test, unix)))]
fn relaunch_arguments(
    bundle: &Path,
    pid: u32,
    bundle_id: &str,
    log_path: Option<&Path>,
    args: &[OsString],
    options: &RelaunchOptions<'_>,
) -> Vec<OsString> {
    let mut parameters = vec![
        OsString::from("-c"),
        OsString::from(RELAUNCH_SCRIPT),
        OsString::from("relaunch-helper"),
        bundle.as_os_str().to_owned(),
        OsString::from(pid.to_string()),
        OsString::from(bundle_id),
        log_path.map_or_else(OsString::new, |path| path.as_os_str().to_owned()),
        options.open_command.as_os_str().to_owned(),
        options.lsappinfo_command.as_os_str().to_owned(),
        options.sleep_command.as_os_str().to_owned(),
        OsString::from(options.pid_polls.to_string()),
        OsString::from(options.ls_polls.to_string()),
        OsString::from(options.open_attempts.to_string()),
        OsString::from(options.poll_delay),
        OsString::from(options.retry_delay),
    ];
    parameters.extend_from_slice(args);
    parameters
}

/// Restarts through LaunchServices, preferring reuse of the existing Dock icon.
#[cfg(target_os = "macos")]
pub fn restart_preserving_dock_icon(app: &AppHandle) -> ! {
    use std::os::unix::process::CommandExt;

    // Gather all info before spawning or running cleanup
    let current_exe = match tauri::utils::platform::current_exe() {
        Ok(exe) => exe,
        Err(e) => {
            tracing::error!("failed to get current exe path: {e}");
            app.restart()
        }
    };

    let Some(bundle_path) = find_app_bundle(&current_exe) else {
        tracing::warn!(
            "could not determine .app bundle path from {}; using fallback restart",
            current_exe.display()
        );
        app.restart()
    };

    let current_pid = std::process::id();

    // Collect args before spawning (app.env() must not be called after cleanup)
    let args: Vec<std::ffi::OsString> = app.env().args_os.into_iter().skip(1).collect();

    let log_path = match app.path().app_log_dir() {
        Ok(directory) => match std::fs::create_dir_all(&directory) {
            Ok(()) => Some(directory.join("relaunch.log")),
            Err(error) => {
                tracing::warn!("failed to create relaunch log directory: {error}");
                None
            }
        },
        Err(error) => {
            tracing::warn!("failed to resolve relaunch log directory: {error}");
            None
        }
    };

    let mut cmd = Command::new("/bin/sh");
    cmd.args(relaunch_arguments(
        &bundle_path,
        current_pid,
        &app.config().identifier,
        log_path.as_deref(),
        &args,
        &RelaunchOptions::default(),
    ))
    .stdin(std::process::Stdio::null())
    .stdout(std::process::Stdio::null())
    .stderr(std::process::Stdio::null())
    .process_group(0); // Create new process group

    match cmd.spawn() {
        Ok(_) => {
            tracing::debug!(
                "spawned relaunch helper (waiting for PID {} to exit) for {}",
                current_pid,
                bundle_path.display()
            );
            // Only run cleanup after successful spawn
            app.cleanup_before_exit();
            std::process::exit(0);
        }
        Err(e) => {
            tracing::error!("failed to spawn relaunch helper: {e}; falling back to app.restart()");
            app.restart()
        }
    }
}

/// Finds the .app bundle path from a binary path.
/// Returns the path to the .app directory (e.g., /Applications/Ultra RSS Reader.app).
#[cfg(any(target_os = "macos", test))]
fn find_app_bundle(binary_path: &Path) -> Option<PathBuf> {
    let mut current = binary_path;

    // Walk up the directory tree to find the .app bundle
    while let Some(parent) = current.parent() {
        // Check if this directory is the Contents/MacOS directory
        if let Some(dir_name) = parent.file_name() {
            if dir_name == "MacOS" {
                // We're in Contents/MacOS, so go up to Contents, then to the .app
                if let Some(contents) = parent.parent() {
                    if let Some(contents_name) = contents.file_name() {
                        if contents_name == "Contents" {
                            // The parent of Contents is the .app bundle
                            if let Some(app_bundle) = contents.parent() {
                                return Some(app_bundle.to_path_buf());
                            }
                        }
                    }
                }
            }
        }
        current = parent;
    }

    None
}

#[cfg(test)]
mod tests;
