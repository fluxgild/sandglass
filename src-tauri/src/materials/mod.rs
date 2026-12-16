//! 资料只从已保存的绑定进入。外部打开、预览和下钻共用路径检查。
pub mod delivery;
mod directory;
mod media;
mod office;
#[cfg(target_os = "macos")]
mod pdf;
#[cfg(windows)]
#[path = "pdf_windows.rs"]
mod pdf;

pub use media::{stream, Media};
use serde::{Deserialize, Serialize};
use sqlx::{Connection, SqliteConnection};
use std::{
    fs,
    io::{self, Read},
    path::{Component, Path, PathBuf},
};
use tauri::{Manager, WebviewWindow};

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Failure {
    Cancelled,
    NoSpace,
    Corrupt,
    Exists,
    Missing,
    Denied,
    Outside,
    Changed,
    TooLarge,
    OfficeLimit,
    OfficeInvalid,
    Unreadable,
    Unsupported,
}
impl From<io::Error> for Failure {
    fn from(err: io::Error) -> Self {
        match err.kind() {
            io::ErrorKind::StorageFull => Self::NoSpace,
            io::ErrorKind::NotFound => Self::Missing,
            io::ErrorKind::PermissionDenied => Self::Denied,
            _ => Self::Unreadable,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    project_id: String,
    id: String,
    root: String,
    relative: String,
    receipt: Option<String>,
    #[serde(default)]
    copy: bool,
}

impl Target {
    async fn binding(&self, db: &str) -> Result<String, Failure> {
        let mut conn = SqliteConnection::connect(db)
            .await
            .map_err(|_| Failure::Unreadable)?;
        sqlx::query_scalar(
            "SELECT json_extract(r.value, '$.kind') FROM sandglass_kv k,
             json_each(k.value,'$.projects') p, json_each(p.value,'$.localPaths') r
             WHERE k.key='snapshot' AND json_extract(p.value,'$.id')=?
             AND json_extract(r.value,'$.id')=? AND json_extract(r.value,'$.path')=? LIMIT 1",
        )
        .bind(&self.project_id)
        .bind(&self.id)
        .bind(&self.root)
        .fetch_optional(&mut conn)
        .await
        .map_err(|_| Failure::Unreadable)?
        .ok_or(Failure::Changed)
    }

    async fn resolve(&self, window: &WebviewWindow) -> Result<PathBuf, Failure> {
        if window.label() != "main" {
            return Err(Failure::Outside);
        }
        let db =
            crate::database::database_url(window.app_handle()).map_err(|_| Failure::Unreadable)?;
        let kind = if self.receipt.is_some() {
            let (kind, hash) = self.record_binding(&db).await?;
            if self.copy {
                let dir = delivery::directory(window)?;
                return blocking(move || delivery::existing(&dir, &hash.ok_or(Failure::Missing)?))
                    .await;
            }
            kind
        } else if self.copy {
            return Err(Failure::Outside);
        } else {
            self.binding(&db).await?
        };
        let path = crate::desktop::local_path(&self.root).map_err(|_| Failure::Outside)?;
        let relative = self.relative.clone();
        blocking(move || checked_path(&path, &relative, &kind)).await
    }
}

fn is_link(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // FILE_ATTRIBUTE_REPARSE_POINT covers junctions as well as symlinks.
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    meta.is_symlink()
}

fn checked_path(bound: &Path, relative: &str, kind: &str) -> Result<PathBuf, Failure> {
    if !bound.is_absolute() {
        return Err(Failure::Outside);
    }
    let root = bound.canonicalize()?;
    let meta = fs::metadata(&root)?;
    if (kind == "folder" && !meta.is_dir()) || (kind == "file" && !meta.is_file()) {
        return Err(Failure::Changed);
    }
    let mut path = root.clone();
    for part in Path::new(relative).components() {
        let Component::Normal(name) = part else {
            return Err(Failure::Outside);
        };
        if !meta.is_dir() || name.to_string_lossy().starts_with('.') {
            return Err(Failure::Outside);
        }
        #[cfg(windows)]
        if name.to_string_lossy().contains(':') {
            return Err(Failure::Outside);
        }
        path.push(name);
        if is_link(&fs::symlink_metadata(&path)?) {
            return Err(Failure::Outside);
        }
    }
    let path = path.canonicalize()?;
    if !path.starts_with(root) {
        return Err(Failure::Outside);
    }
    let meta = fs::metadata(&path)?;
    if !meta.is_dir() && !meta.is_file() {
        return Err(Failure::Unsupported);
    }
    Ok(path)
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, Failure> + Send + 'static,
) -> Result<T, Failure> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| Failure::Unreadable)?
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Inspect,
    Recent,
    Open,
    Reveal,
    SaveCopy,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ResultView {
    Directory(directory::Listing),
    File {
        format: &'static str,
        size: u64,
    },
    Text {
        text: String,
        truncated: bool,
    },
    Document {
        slides: bool,
        revision: String,
        pages: Vec<Vec<String>>,
        truncated: bool,
    },
    Table {
        sheets: Vec<office::Sheet>,
        truncated: bool,
    },
    Video {
        token: String,
    },
    Opened,
}

fn format(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "pdf" => "pdf",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "mp4" | "m4v" | "mov" => "video",
        "docx" => "docx",
        "pptx" => "pptx",
        "xlsx" => "xlsx",
        "csv" => "csv",
        "tsv" => "tsv",
        "md" | "markdown" | "txt" | "bib" | "rst" | "jsonl" | "xml" | "json" | "log" | "py"
        | "rs" | "swift" | "js" | "ts" | "tsx" | "jsx" | "sh" | "html" | "css" | "toml"
        | "yaml" | "yml" | "tex" | "sql" => "text",
        _ => "unsupported",
    }
}

fn text_preview(path: &Path) -> Result<ResultView, Failure> {
    const LIMIT: usize = 128 * 1024;
    let mut bytes = Vec::new();
    fs::File::open(path)?
        .take(LIMIT as u64 + 1)
        .read_to_end(&mut bytes)?;
    if bytes.contains(&0) {
        return Err(Failure::Unsupported);
    }
    let truncated = bytes.len() > LIMIT;
    bytes.truncate(LIMIT);
    let text = match std::str::from_utf8(&bytes) {
        Ok(s) => s,
        Err(err) if truncated && err.error_len().is_none() => {
            std::str::from_utf8(&bytes[..err.valid_up_to()]).map_err(|_| Failure::Unsupported)?
        }
        Err(_) => return Err(Failure::Unsupported),
    };
    Ok(ResultView::Text {
        text: text.into(),
        truncated,
    })
}

#[tauri::command]
pub async fn inspect_material(
    window: WebviewWindow,
    target: Target,
    action: Action,
    offset: usize,
) -> Result<ResultView, Failure> {
    let _write = if matches!(action, Action::SaveCopy) {
        Some(crate::updater::WRITES.read().await)
    } else {
        None
    };
    let path = target.resolve(&window).await?;
    blocking(move || {
        if matches!(action, Action::SaveCopy) {
            if !target.copy {
                return Err(Failure::Outside);
            }
            delivery::save_as(&window, &path, Path::new(&target.root))?;
            return Ok(ResultView::Opened);
        }
        if target.copy && matches!(action, Action::Open) {
            return Err(Failure::Outside);
        }
        if target.copy && matches!(action, Action::Inspect) {
            delivery::verify_copy(&path)?;
        }
        if matches!(action, Action::Open | Action::Reveal) {
            crate::desktop::open_path(&path, matches!(action, Action::Reveal))
                .map_err(|_| Failure::Unreadable)?;
            return Ok(ResultView::Opened);
        }
        let meta = fs::metadata(&path)?;
        if meta.is_dir() {
            let list = match action {
                Action::Recent => directory::recent(&path)?,
                _ => directory::list(&path, offset)?,
            };
            return Ok(ResultView::Directory(list));
        }
        if matches!(action, Action::Recent) {
            return Err(Failure::Changed);
        }
        match format(if target.copy {
            Path::new(&target.root)
        } else {
            &path
        }) {
            "text" => text_preview(&path),
            kind @ ("docx" | "pptx" | "xlsx" | "csv" | "tsv") => match office::preview(&path, kind)
            {
                Err(err @ (Failure::OfficeInvalid | Failure::OfficeLimit)) => {
                    Ok(ResultView::File {
                        format: if err == Failure::OfficeInvalid {
                            "officeInvalid"
                        } else {
                            "officeLimit"
                        },
                        size: meta.len(),
                    })
                }
                result => result,
            },
            "video" => Ok(ResultView::Video {
                token: window.state::<Media>().open(&path)?,
            }),
            format => Ok(ResultView::File {
                format,
                size: meta.len(),
            }),
        }
    })
    .await
}

#[tauri::command]
pub async fn material_content(
    window: WebviewWindow,
    target: Target,
    page: usize,
    revision: Option<String>,
) -> Result<tauri::ipc::Response, Failure> {
    let path = target.resolve(&window).await?;
    blocking(move || {
        if target.copy {
            delivery::verify_copy(&path)?;
        }
        match format(if target.copy {
            Path::new(&target.root)
        } else {
            &path
        }) {
            #[cfg(any(target_os = "macos", windows))]
            "pdf" => pdf::render(&path, page).map(tauri::ipc::Response::new),
            kind @ ("docx" | "pptx") => {
                let revision = revision.ok_or(Failure::Changed)?;
                office::layout(&path, kind, &revision).map(tauri::ipc::Response::new)
            }
            mime if mime.starts_with("image/") => {
                const MAX: u64 = 24 * 1024 * 1024;
                let file = fs::File::open(path)?;
                if file.metadata()?.len() > MAX {
                    return Err(Failure::TooLarge);
                }
                let mut buf = Vec::new();
                file.take(MAX + 1).read_to_end(&mut buf)?;
                if buf.len() as u64 > MAX {
                    return Err(Failure::TooLarge);
                }
                Ok(tauri::ipc::Response::new(buf))
            }
            _ => Err(Failure::Unsupported),
        }
    })
    .await
}

#[tauri::command]
pub fn release_video(media: tauri::State<'_, Media>, token: String) {
    media.close(&token);
}

#[cfg(test)]
mod tests;
