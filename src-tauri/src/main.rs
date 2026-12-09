#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::{
    collections::HashSet,
    io::{BufRead, BufReader},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};
use tauri::{Emitter, Manager, State};
use url::Url;
mod process_tree;
use process_tree::ProcessTree;

const REPOSITORY: &str = "https://github.com/FrostTorrents/bunkr-harbor-downloader";

#[derive(Clone, Copy, Deserialize, Serialize)]
struct Selection {
    videos: bool,
    images: bool,
    other: bool,
}

#[derive(Default)]
struct Runner {
    active: AtomicBool,
    stopped: AtomicBool,
    child: Mutex<Option<(Child, ProcessTree)>>,
}

impl Runner {
    fn stop(&self) {
        self.stopped.store(true, Ordering::SeqCst);
        if let Some((_, tree)) = self.child.lock().unwrap().as_ref() {
            tree.terminate();
        }
    }
}

fn validate_links(text: &str) -> Result<Vec<String>, String> {
    let mut seen = HashSet::new();
    let mut links = Vec::new();
    for value in text.split_whitespace() {
        let url = Url::parse(value).map_err(|_| format!("Invalid link: {value}"))?;
        let host = url
            .host_str()
            .unwrap_or("")
            .strip_prefix("app.")
            .unwrap_or(url.host_str().unwrap_or(""));
        let (name, tld) = host.split_once('.').unwrap_or(("", ""));
        let parts: Vec<_> = url.path().trim_matches('/').split('/').collect();
        if !matches!(url.scheme(), "http" | "https")
            || !url.username().is_empty()
            || url.password().is_some()
            || url.port().is_some()
            || !name.starts_with("bunkr")
            || !name[5..].chars().all(|c| c == 'r')
            || tld.is_empty()
            || !tld.chars().all(|c| c.is_ascii_alphabetic())
            || parts.len() != 2
            || !matches!(parts[0], "a" | "f" | "v" | "i" | "d")
            || parts[1].is_empty()
        {
            return Err(format!(
                "Use a Bunkr album or file link, one per line: {value}"
            ));
        }
        // Queries and fragments do not identify a different album or file.
        let canonical = format!("https://{host}/{}", parts.join("/"));
        if seen.insert(canonical.clone()) {
            links.push(canonical);
        }
    }
    if links.is_empty() {
        return Err("Paste at least one Bunkr album or video link.".into());
    }
    if links.len() > 1000 {
        return Err("Please use at most 1,000 links per queue.".into());
    }
    Ok(links)
}

fn engine_path() -> Result<PathBuf, String> {
    let beside_app = std::env::current_exe()
        .map_err(|e| e.to_string())?
        .with_file_name("bunkr-engine.exe");
    if beside_app.is_file() {
        return Ok(beside_app);
    }
    if cfg!(debug_assertions) {
        let development = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("binaries/bunkr-engine-x86_64-pc-windows-msvc.exe");
        if development.is_file() {
            return Ok(development);
        }
    }
    Err("The bundled download engine is missing. Reinstall the app or run npm run engine when developing.".into())
}

fn run_engine(
    app: &tauri::AppHandle,
    runner: &Runner,
    engine: &Path,
    folder: &Path,
    selection: Selection,
    mode: &str,
    link: (usize, &str),
) -> Result<(bool, Option<Value>), String> {
    let (index, url) = link;
    if runner.stopped.load(Ordering::SeqCst) {
        return Ok((false, None));
    }
    let mut command = Command::new(engine);
    command
        .arg(folder)
        .arg(serde_json::to_string(&selection).map_err(|e| e.to_string())?)
        .args([mode, url])
        .env("PYTHONIOENCODING", "utf-8")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    command.creation_flags(process_tree::SPAWN_FLAGS);
    let tree = ProcessTree::new().map_err(|e| format!("Cannot create process group: {e}"))?;
    let mut child = command
        .spawn()
        .map_err(|e| format!("Could not start download engine: {e}"))?;
    if let Err(error) = tree.attach(&child) {
        let _ = child.kill();
        let _ = child.wait();
        return Err(format!("Cannot contain the download process: {error}"));
    }
    let stdout = child.stdout.take().ok_or("Engine output unavailable")?;
    let stderr = child
        .stderr
        .take()
        .ok_or("Engine diagnostics unavailable")?;
    {
        let mut slot = runner.child.lock().unwrap();
        if runner.stopped.load(Ordering::SeqCst) {
            tree.terminate();
        }
        *slot = Some((child, tree));
    }
    let log_app = app.clone();
    let log_thread = std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            let _ = log_app.emit(
                "download-event",
                json!({"event":"log", "message":line, "index":index}),
            );
        }
    });
    let mut scan = None;
    let mut read_error = None;
    for line in BufReader::new(stdout).lines() {
        let line = match line {
            Ok(line) => line,
            Err(e) => {
                read_error = Some(e.to_string());
                break;
            }
        };
        let mut event: Value =
            serde_json::from_str(&line).unwrap_or_else(|_| json!({"event":"log", "message":line}));
        if event["event"] == "scan_result" {
            scan = Some(event);
        } else {
            event["index"] = json!(index);
            let _ = app.emit("download-event", event);
        }
    }
    let status = {
        let mut slot = runner.child.lock().unwrap();
        let (mut child, tree) = slot.take().ok_or("Engine process unavailable")?;
        if read_error.is_some() {
            tree.terminate();
        }
        // stdout is closed, so wait is short; Stop remains responsive during network waits.
        child.wait().map_err(|e| e.to_string())?
    };
    let _ = log_thread.join();
    if let Some(error) = read_error {
        return Err(format!("Engine connection failed: {error}"));
    }
    Ok((status.success(), scan))
}

fn queue(
    app: &tauri::AppHandle,
    runner: &Runner,
    engine: &Path,
    links: &[String],
    folder: &Path,
    selection: Selection,
) -> Result<(), String> {
    let mut total = 0u64;
    let mut bytes = 0u64;
    let mut known = 0u64;
    let mut excluded = json!({"videos":0, "images":0, "other":0});
    for (index, url) in links.iter().enumerate() {
        if runner.stopped.load(Ordering::SeqCst) {
            return Ok(());
        }
        let _ = app.emit(
            "download-event",
            json!({"event":"scan_link", "index":index, "url":url}),
        );
        let (ok, scan) = run_engine(app, runner, engine, folder, selection, "scan", (index, url))?;
        if runner.stopped.load(Ordering::SeqCst) {
            return Ok(());
        }
        let scan = scan.filter(|s| s["ok"] == true);
        if !ok || scan.is_none() {
            return Err(format!("Could not fully scan link {}. Downloads have not started. See Activity for details.", index + 1));
        }
        let scan = scan.unwrap();
        total += scan["count"].as_u64().unwrap_or(0);
        bytes += scan["bytes_total"].as_u64().unwrap_or(0);
        known += scan["known_sizes"].as_u64().unwrap_or(0);
        for kind in ["videos", "images", "other"] {
            excluded[kind] = json!(
                excluded[kind].as_u64().unwrap_or(0) + scan["excluded"][kind].as_u64().unwrap_or(0)
            );
        }
        let _ = app.emit(
            "download-event",
            json!({"event":"scanned", "index":index, "count":scan["count"]}),
        );
    }
    let _ = app.emit("download-event", json!({"event":"queue_ready", "total":total, "bytes_total":bytes, "sizes_known":total == known, "excluded":excluded}));
    let mut errors = 0;
    for (index, url) in links.iter().enumerate() {
        if runner.stopped.load(Ordering::SeqCst) {
            return Ok(());
        }
        let _ = app.emit(
            "download-event",
            json!({"event":"link", "index":index, "url":url}),
        );
        let (ok, _) = run_engine(
            app,
            runner,
            engine,
            folder,
            selection,
            "download",
            (index, url),
        )?;
        if runner.stopped.load(Ordering::SeqCst) {
            return Ok(());
        }
        if !ok {
            errors += 1;
        }
        let _ = app.emit(
            "download-event",
            json!({"event":"link_done", "index":index, "ok":ok}),
        );
    }
    if errors > 0 {
        Err(format!(
            "{errors} link(s) finished with errors. Retry to resume unfinished files."
        ))
    } else {
        Ok(())
    }
}

#[tauri::command]
fn start_queue(
    app: tauri::AppHandle,
    state: State<'_, Arc<Runner>>,
    links: String,
    destination: String,
    selection: Selection,
) -> Result<(), String> {
    let links = validate_links(&links)?;
    if !selection.videos && !selection.images && !selection.other {
        return Err("Select at least one file type.".into());
    }
    let folder = PathBuf::from(destination.trim());
    if !folder.is_absolute() {
        return Err("Choose an absolute destination folder.".into());
    }
    let engine = engine_path()?;
    if state.active.swap(true, Ordering::SeqCst) {
        return Err("A queue is already running.".into());
    }
    if let Err(error) = std::fs::create_dir_all(&folder) {
        state.active.store(false, Ordering::SeqCst);
        return Err(format!("Cannot create destination folder: {error}"));
    }
    state.stopped.store(false, Ordering::SeqCst);
    let runner = state.inner().clone();
    std::thread::spawn(move || {
        let result = queue(&app, &runner, &engine, &links, &folder, selection);
        let stopped = runner.stopped.load(Ordering::SeqCst);
        runner.active.store(false, Ordering::SeqCst);
        let _ = app.emit(
            "download-event",
            json!({"event":"done", "stopped":stopped,
            "error":if stopped { None } else { result.err() }}),
        );
    });
    Ok(())
}

#[tauri::command]
fn stop_queue(state: State<'_, Arc<Runner>>) {
    state.stop();
}

#[tauri::command]
async fn choose_folder() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Choose download folder")
            .pick_folder()
            .map(|p| p.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn default_folder(app: tauri::AppHandle) -> Result<String, String> {
    app.path()
        .download_dir()
        .map(|p| p.join("Bunkr").to_string_lossy().into_owned())
        .map_err(|e| e.to_string())
}

fn open_external(value: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        Command::new("explorer.exe")
            .arg(value)
            .creation_flags(0x08000000)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    {
        let _ = value;
        return Err("This build supports Windows.".into());
    }
    Ok(())
}

#[tauri::command]
fn open_folder(destination: String) -> Result<(), String> {
    let folder = Path::new(&destination);
    if !folder.is_absolute() || !folder.is_dir() {
        return Err("The download folder does not exist yet.".into());
    }
    open_external(
        folder
            .canonicalize()
            .map_err(|e| e.to_string())?
            .to_str()
            .ok_or("Invalid path")?,
    )
}

#[tauri::command]
fn source_code() -> Result<(), String> {
    open_external(REPOSITORY)
}

#[tauri::command]
async fn import_links() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let Some(path) = rfd::FileDialog::new()
            .add_filter("Link lists", &["txt"])
            .pick_file()
        else {
            return Ok(None);
        };
        if path.metadata().map_err(|e| e.to_string())?.len() > 1_048_576 {
            return Err("Link list must be smaller than 1 MB.".into());
        }
        std::fs::read_to_string(path)
            .map(Some)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn main() {
    tauri::Builder::default()
        .manage(Arc::new(Runner::default()))
        .invoke_handler(tauri::generate_handler![
            start_queue,
            stop_queue,
            choose_folder,
            default_folder,
            open_folder,
            source_code,
            import_links
        ])
        .on_window_event(|window, event| {
            if matches!(
                event,
                tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed
            ) {
                window.state::<Arc<Runner>>().stop();
            }
        })
        .run(tauri::generate_context!())
        .expect("Could not start Bunkr Harbor");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_and_deduplicates_links() {
        let links = validate_links(
            "https://bunkr.cr/a/abc?x=1 https://bunkr.cr/a/abc#top https://bunkr.cr/v/def",
        )
        .unwrap();
        assert_eq!(links.len(), 2);
        for invalid in [
            "",
            "--help",
            "https://bunkr.cr.evil.com/a/a",
            "https://a@bunkr.cr/a/b",
            "file:///tmp/a",
            "https://bunkr.cr:8080/a/b",
            "https://bunkr.cr/",
        ] {
            assert!(validate_links(invalid).is_err(), "accepted {invalid}");
        }
    }
    #[test]
    fn stop_flag_is_immediate_without_a_child() {
        let runner = Runner::default();
        runner.stop();
        assert!(runner.stopped.load(Ordering::SeqCst));
    }
}
