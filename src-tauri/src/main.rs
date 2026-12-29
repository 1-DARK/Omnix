#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use calamine::Reader;
use rusqlite::Connection;
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Mutex,
    time::Duration,
};
use tauri::{ipc::Response, Manager, State};
use tauri_plugin_dialog::DialogExt;
use wait_timeout::ChildExt;
type Result<T> = std::result::Result<T, String>;
fn err(e: impl ToString) -> String {
    e.to_string()
}
struct Library {
    db: Mutex<Connection>,
    allowed: Mutex<HashSet<PathBuf>>,
}
#[derive(serde::Serialize)]
struct Entry {
    path: String,
    size: u64,
    opened: i64,
    star: bool,
}
#[tauri::command]
fn history(state: State<Library>) -> Result<Vec<Entry>> {
    let db = state.db.lock().unwrap();
    let mut stmt = db
        .prepare("SELECT path,size,opened,star FROM files ORDER BY opened DESC")
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Entry {
                path: r.get(0)?,
                size: r.get(1)?,
                opened: r.get(2)?,
                star: r.get(3)?,
            })
        })
        .map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}
#[tauri::command]
fn update(state: State<Library>, path: String, star: Option<bool>) -> Result<()> {
    let db = state.db.lock().unwrap();
    if let Some(value) = star {
        db.execute("UPDATE files SET star=?1 WHERE path=?2", (value, path))
    } else {
        db.execute("DELETE FROM files WHERE path=?1", [path])
    }
    .map_err(err)?;
    Ok(())
}
#[tauri::command]
async fn pick(app: tauri::AppHandle) -> Vec<PathBuf> {
    let paths: Vec<_> = app
        .dialog()
        .file()
        .blocking_pick_files()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|p| p.into_path().ok())
        .collect();
    app.state::<Library>()
        .allowed
        .lock()
        .unwrap()
        .extend(paths.clone());
    paths
}
fn convert(path: &Path) -> Result<Vec<u8>> {
    let tmp = tempfile::tempdir().map_err(err)?;
    let profile = url::Url::from_directory_path(tmp.path().join("profile"))
        .map_err(|_| "Invalid temporary folder")?;
    let program = std::env::var_os("OMNIX_SOFFICE")
        .map(PathBuf::from)
        .or_else(|| {
            [
                "/Applications/LibreOffice.app/Contents/MacOS/soffice",
                r"C:\Program Files\LibreOffice\program\soffice.com",
                "/usr/bin/soffice",
                "/snap/bin/libreoffice",
            ]
            .iter()
            .map(PathBuf::from)
            .find(|p| p.is_file())
        })
        .or_else(|| {
            option_env!("OMNIX_LOCAL_SOFFICE")
                .map(PathBuf::from)
                .filter(|p| p.is_file())
        })
        .unwrap_or_else(|| "soffice".into());
    let mut child = Command::new(program)
        .arg(format!("-env:UserInstallation={profile}"))
        .args([
            "--headless",
            "--norestore",
            "--convert-to",
            "pdf",
            "--outdir",
        ])
        .arg(tmp.path())
        .arg(path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .spawn()
        .map_err(|e| {
            format!("Install LibreOffice to preview this format, or set OMNIX_SOFFICE. {e}")
        })?;
    match child.wait_timeout(Duration::from_secs(90)).map_err(err)? {
        None => {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Conversion timed out".into());
        }
        Some(s) if !s.success() => return Err("LibreOffice conversion failed".into()),
        _ => (),
    }
    let out = tmp
        .path()
        .join(path.file_name().unwrap())
        .with_extension("pdf");
    fs::read(out).map_err(|_| "LibreOffice could not convert this document".into())
}
#[derive(serde::Serialize)]
struct Sheet {
    name: String,
    rows: Vec<Vec<String>>,
}
fn spreadsheet(path: &Path, csv: bool) -> Result<Vec<u8>> {
    let mut sheets = vec![];
    let mut budget = 500_000usize;
    if csv {
        let mut rows = vec![];
        for record in csv::ReaderBuilder::new()
            .has_headers(false)
            .flexible(true)
            .from_path(path)
            .map_err(err)?
            .records()
        {
            let r = record.map_err(err)?;
            budget = budget
                .checked_sub(r.len())
                .ok_or("Preview limit of 500,000 cells exceeded")?;
            rows.push(r.iter().map(String::from).collect());
        }
        sheets.push(Sheet {
            name: "CSV".into(),
            rows,
        });
    } else {
        let mut book = calamine::open_workbook_auto(path).map_err(err)?;
        for name in book.sheet_names() {
            let range = book.worksheet_range(&name).map_err(err)?;
            budget = budget
                .checked_sub(range.width().saturating_mul(range.height()))
                .ok_or("Preview limit of 500,000 cells exceeded")?;
            sheets.push(Sheet {
                name,
                rows: range
                    .rows()
                    .map(|r| r.iter().map(ToString::to_string).collect())
                    .collect(),
            });
        }
    }
    serde_json::to_vec(&sheets).map_err(err)
}
fn load(path: &Path) -> Result<Vec<u8>> {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase()
        .as_str()
    {
        "doc" | "rtf" | "odt" | "ppt" | "pptx" | "odp" => convert(path),
        "csv" => spreadsheet(path, true),
        "xls" | "xlsx" | "ods" => spreadsheet(path, false),
        "pdf" | "docx" | "txt" | "md" | "markdown" | "json" | "yaml" | "yml" | "xml" | "epub"
        | "png" | "jpg" | "jpeg" | "svg" | "webp" | "gif" => fs::read(path).map_err(err),
        _ => Err("Unsupported file format".into()),
    }
}
#[tauri::command]
async fn read_file(app: tauri::AppHandle, path: PathBuf) -> Result<Response> {
    tauri::async_runtime::spawn_blocking(move || open_selected(&app, &path))
        .await
        .map_err(err)?
}

fn open_selected(app: &tauri::AppHandle, path: &Path) -> Result<Response> {
    let state = app.state::<Library>();
    let key = path.to_str().ok_or("Invalid filename")?;
    if !state.allowed.lock().unwrap().contains(path)
        && !state
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM files WHERE path=?1)",
                [key],
                |r| r.get::<_, bool>(0),
            )
            .map_err(err)?
    {
        return Err("Choose this file using Open files".into());
    }
    let meta = fs::metadata(path).map_err(err)?;
    if !meta.is_file() || meta.len() > 128 * 1024 * 1024 {
        return Err("Choose a file up to 128 MiB".into());
    }
    let data = load(path)?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(err)?
        .as_millis() as i64;
    let db = state.db.lock().unwrap();
    db.execute("INSERT INTO files(path,size,opened) VALUES(?1,?2,?3) ON CONFLICT(path) DO UPDATE SET opened=excluded.opened,size=excluded.size",(key,meta.len(),now)).map_err(err)?;
    db.execute("DELETE FROM files WHERE star=0 AND path NOT IN (SELECT path FROM files ORDER BY opened DESC LIMIT 100)",[]).map_err(err)?;
    Ok(Response::new(data))
}
fn setup(app: &mut tauri::App) -> std::result::Result<(), Box<dyn std::error::Error>> {
    let dir = app.path().app_data_dir()?;
    fs::create_dir_all(&dir)?;
    let db = Connection::open(dir.join("library.sqlite"))?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS files(path TEXT PRIMARY KEY,size INTEGER,opened INTEGER,star INTEGER DEFAULT 0)")?;
    app.manage(Library {
        db: Mutex::new(db),
        allowed: Mutex::default(),
    });
    Ok(())
}
const MAC_UPDATES: bool = cfg!(all(target_os = "macos", target_arch = "aarch64"));

#[tauri::command]
fn app_release_info(app: tauri::AppHandle) -> serde_json::Value {
    serde_json::json!({
        "version": app.package_info().version.to_string(),
        "platform": MAC_UPDATES.then_some("mac"),
    })
}

#[tauri::command]
fn open_mac_update(tag: String) -> Result<()> {
    let valid = tag.strip_prefix('v').is_some_and(|version| {
        let parts: Vec<_> = version.split('.').collect();
        parts.len() == 3
            && parts.iter().all(|part| {
                !part.is_empty()
                    && part.len() <= 16
                    && part.bytes().all(|b| b.is_ascii_digit())
                    && (part.len() == 1 || !part.starts_with('0'))
            })
    });
    if !MAC_UPDATES || !valid {
        return Err("Invalid Mac update".into());
    }
    let url = format!(
        "https://github.com/1-DARK/Omnix/releases/download/{tag}/Omnix-macOS-Apple-Silicon.zip"
    );
    let status = Command::new("/usr/bin/open")
        .arg(url)
        .status()
        .map_err(err)?;
    if !status.success() {
        return Err("Could not open the update in your browser".into());
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(setup)
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                window
                    .state::<Library>()
                    .allowed
                    .lock()
                    .unwrap()
                    .extend(paths.iter().cloned());
            }
        })
        .invoke_handler(tauri::generate_handler![
            pick,
            read_file,
            history,
            update,
            app_release_info,
            open_mac_update
        ])
        .run(tauri::generate_context!())
        .expect("Omnix failed to start");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn quoted_csv() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("notes.CSV");
        fs::write(&path, "name,notes\r\nAda,\"one, two\"\r\nJoe\r\n").unwrap();
        let result: serde_json::Value = serde_json::from_slice(&load(&path).unwrap()).unwrap();
        assert_eq!(result[0]["rows"][1][1], "one, two");
        assert_eq!(result[0]["rows"][2][0], "Joe");
    }
    #[test]
    fn workbook() {
        let bytes = load(Path::new("../tests/fixtures/route.xlsx")).unwrap();
        let result: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(result[0]["name"], "May");
        assert_eq!(result[1]["name"], "June");
        assert_eq!(result[1]["rows"][0][1], "142");
    }
    #[test]
    #[ignore = "requires LibreOffice"]
    fn office() {
        let ppt = Path::new("../tests/fixtures/route.pptx")
            .canonicalize()
            .unwrap();
        assert!(load(&ppt).unwrap().starts_with(b"%PDF"));
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("Test document.rtf");
        fs::write(&path, r"{\rtf1\ansi Preview test}").unwrap();
        assert!(load(&path).unwrap().starts_with(b"%PDF"));
    }
}
