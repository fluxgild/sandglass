//! 清单存在快照里，用户选留的内容按 SHA-256 去重。路径与清理范围均由桌面端确定。
use super::*;
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    io::Write,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, LazyLock, Mutex,
    },
};
use tauri_plugin_dialog::DialogExt;
use tempfile::NamedTempFile;

type Jobs = HashMap<String, Arc<AtomicBool>>;
static JOBS: LazyLock<Mutex<Jobs>> = LazyLock::new(Mutex::default);
const BACKUP: &str = "Sandglass-Copies";

pub(super) fn directory(window: &WebviewWindow) -> Result<PathBuf, Failure> {
    if window.label() != "main" {
        return Err(Failure::Outside);
    }
    Ok(window
        .path()
        .app_data_dir()
        .map_err(|_| Failure::Unreadable)?
        .join("delivery-copies"))
}

impl Target {
    pub(super) async fn record_binding(
        &self,
        db: &str,
    ) -> Result<(String, Option<String>), Failure> {
        if !self.relative.is_empty() {
            return Err(Failure::Outside);
        }
        let mut conn = SqliteConnection::connect(db)
            .await
            .map_err(|_| Failure::Unreadable)?;
        sqlx::query_as(
            "SELECT m.value->>'kind', CASE WHEN m.value->>'kept'=1 THEN m.value->>'sha256' END
             FROM sandglass_kv k, json_each(k.value,'$.projects') p, json_each(p.value,'$.deliverables') d,
             json_each(d.value,'$.records') r, json_each(r.value,'$.materials') m
             WHERE k.key='snapshot' AND p.value->>'id'=? AND r.value->>'id'=? AND m.value->>'id'=?
             AND m.value->>'value'=? AND m.value->>'kind' IN ('file','path','folder') LIMIT 1")
            .bind(&self.project_id).bind(&self.receipt).bind(&self.id).bind(&self.root)
            .fetch_optional(&mut conn).await.map_err(|_| Failure::Unreadable)?.ok_or(Failure::Changed)
    }
}

fn check_key(hash: &str) -> Result<(), Failure> {
    if hash.len() != 64
        || !hash
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return Err(Failure::Outside);
    }
    Ok(())
}

fn checked_dir(dir: &Path) -> Result<(), Failure> {
    let meta = fs::symlink_metadata(dir)?;
    if !meta.is_dir() || is_link(&meta) {
        return Err(Failure::Outside);
    }
    Ok(())
}

pub(super) fn existing(dir: &Path, hash: &str) -> Result<PathBuf, Failure> {
    check_key(hash)?;
    checked_dir(dir)?;
    let file = dir.join(hash);
    let meta = fs::symlink_metadata(&file)?;
    if !meta.is_file() || is_link(&meta) {
        return Err(Failure::Outside);
    }
    Ok(file)
}

#[derive(Debug, Deserialize, Serialize, Clone, Copy, PartialEq)]
pub struct Stamp {
    size: u64,
    modified: u64,
}

fn stamp(meta: &fs::Metadata) -> Result<Stamp, Failure> {
    if !meta.is_file() {
        return Err(Failure::Unsupported);
    }
    let modified = meta
        .modified()?
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|_| Failure::Unreadable)?;
    Ok(Stamp {
        size: meta.len(),
        modified: modified.as_millis() as u64,
    })
}

#[derive(Serialize)]
pub struct Probe {
    source: String,
    stamp: Option<Stamp>,
    sha256: Option<String>,
}

fn probe(path: &Path, root: &str) -> Result<Probe, Failure> {
    let source = format!("{:x}", Sha256::digest(root));
    let meta = fs::metadata(path)?;
    if meta.is_dir() {
        // 只检查目录本身是否可访问，不读取子目录或记录目录时间。
        fs::read_dir(path)?;
        return Ok(Probe {
            source,
            stamp: None,
            sha256: None,
        });
    }
    let expected = stamp(&meta)?;
    let sha256 = if expected.size <= 8 * 1024 * 1024 {
        Some(read_file(
            path,
            expected,
            &mut io::sink(),
            &AtomicBool::new(false),
        )?)
    } else {
        fs::File::open(path)?;
        None
    };
    Ok(Probe {
        source,
        stamp: Some(expected),
        sha256,
    })
}

#[tauri::command]
pub async fn probe_material(window: WebviewWindow, target: Target) -> Result<Probe, Failure> {
    if target.copy || target.receipt.is_some() || !target.relative.is_empty() {
        return Err(Failure::Outside);
    }
    let path = target.resolve(&window).await?;
    blocking(move || probe(&path, &target.root)).await
}

#[tauri::command]
pub async fn delivery_stamp(
    window: WebviewWindow,
    target: Target,
) -> Result<Option<Stamp>, Failure> {
    let path = target.resolve(&window).await?;
    blocking(move || {
        let meta = fs::metadata(path)?;
        if meta.is_dir() {
            Ok(None)
        } else {
            stamp(&meta).map(Some)
        }
    })
    .await
}

fn cancelled(stop: &AtomicBool) -> Result<(), Failure> {
    if stop.load(Ordering::Relaxed) {
        Err(Failure::Cancelled)
    } else {
        Ok(())
    }
}

fn stream(
    input: &mut impl Read,
    output: &mut impl Write,
    stop: &AtomicBool,
) -> Result<(String, u64), Failure> {
    let mut digest = Sha256::new();
    let mut buffer = vec![0; 128 * 1024];
    let mut size = 0;
    loop {
        cancelled(stop)?;
        let len = input.read(&mut buffer)?;
        if len == 0 {
            break;
        }
        digest.update(&buffer[..len]);
        output.write_all(&buffer[..len])?;
        size += len as u64;
    }
    Ok((format!("{:x}", digest.finalize()), size))
}

fn read_file(
    path: &Path,
    expected: Stamp,
    out: &mut impl Write,
    stop: &AtomicBool,
) -> Result<String, Failure> {
    let mut file = fs::File::open(path)?;
    let before = file.metadata()?;
    if stamp(&before)? != expected {
        return Err(Failure::Changed);
    }
    let (hash, size) = stream(&mut file, out, stop)?;
    for meta in [file.metadata()?, fs::symlink_metadata(path)?] {
        if size != expected.size
            || stamp(&meta)? != expected
            || before.modified()? != meta.modified()?
        {
            return Err(Failure::Changed);
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            if (meta.dev(), meta.ino(), meta.ctime(), meta.ctime_nsec())
                != (
                    before.dev(),
                    before.ino(),
                    before.ctime(),
                    before.ctime_nsec(),
                )
            {
                return Err(Failure::Changed);
            }
        }
    }
    Ok(hash)
}

pub(super) fn verify_copy(path: &Path) -> Result<(), Failure> {
    verify(path, &AtomicBool::new(false))
}

fn verify(path: &Path, stop: &AtomicBool) -> Result<(), Failure> {
    let hash = read_file(
        path,
        stamp(&fs::symlink_metadata(path)?)?,
        &mut io::sink(),
        stop,
    )?;
    if path.file_name().and_then(|n| n.to_str()) != Some(&hash) {
        return Err(Failure::Corrupt);
    }
    Ok(())
}

fn stage(
    dir: &Path,
    source: &Path,
    expected: Stamp,
    stop: &AtomicBool,
) -> Result<(String, NamedTempFile), Failure> {
    fs::create_dir_all(dir)?;
    checked_dir(dir)?;
    let mut temp = NamedTempFile::new_in(dir)?;
    let hash = read_file(source, expected, &mut temp, stop)?;
    temp.as_file().sync_all()?;
    Ok((hash, temp))
}

fn commit(dir: &Path, hash: &str, temp: NamedTempFile, stop: &AtomicBool) -> Result<bool, Failure> {
    check_key(hash)?;
    checked_dir(dir)?;
    match temp.persist_noclobber(dir.join(hash)) {
        Ok(_) => Ok(true),
        Err(e) if e.error.kind() == io::ErrorKind::AlreadyExists => {
            verify(&existing(dir, hash)?, stop)?;
            Ok(false)
        }
        Err(e) => Err(e.error.into()),
    }
}

#[derive(Deserialize)]
pub struct Request {
    target: Target,
    expected: Stamp,
    kept: bool,
}

#[derive(Serialize)]
pub struct Captured {
    id: String,
    #[serde(flatten)]
    stamp: Stamp,
    sha256: String,
    kept: bool,
    created: bool,
}

fn capture(
    dir: &Path,
    items: Vec<(PathBuf, Request)>,
    stop: &AtomicBool,
) -> Result<Vec<Captured>, Failure> {
    let mut staged = Vec::new();
    let mut results = Vec::new();
    for (path, item) in &items {
        let sha256 = if item.kept {
            let (hash, temp) = stage(dir, path, item.expected, stop)?;
            staged.push((results.len(), temp));
            hash
        } else {
            read_file(path, item.expected, &mut io::sink(), stop)?
        };
        results.push(Captured {
            id: item.target.id.clone(),
            stamp: item.expected,
            sha256,
            kept: item.kept,
            created: false,
        });
    }
    for (path, item) in &items {
        if stamp(&fs::symlink_metadata(path)?)? != item.expected {
            return Err(Failure::Changed);
        }
    }
    let publish = || -> Result<(), Failure> {
        for (i, temp) in staged {
            cancelled(stop)?;
            results[i].created = commit(dir, &results[i].sha256, temp, stop)?;
        }
        cancelled(stop)
    };
    if let Err(failure) = publish() {
        for item in results.iter().filter(|item| item.created) {
            if let Ok(path) = existing(dir, &item.sha256) {
                let _ = fs::remove_file(path);
            }
        }
        return Err(failure);
    }
    Ok(results)
}

#[tauri::command]
pub async fn capture_delivery(
    window: WebviewWindow,
    job: String,
    files: Vec<Request>,
) -> Result<Vec<Captured>, Failure> {
    let _write = crate::updater::WRITES.read().await;
    let dir = directory(&window)?;
    let stop = Arc::new(AtomicBool::new(false));
    JOBS.lock()
        .map_err(|_| Failure::Unreadable)?
        .insert(job.clone(), stop.clone());
    let result = async {
        let mut items = Vec::new();
        for item in files {
            cancelled(&stop)?;
            if item.target.copy
                || !item.target.relative.is_empty()
                || (item.kept && item.target.receipt.is_some())
            {
                return Err(Failure::Outside);
            }
            items.push((item.target.resolve(&window).await?, item));
        }
        blocking(move || capture(&dir, items, &stop)).await
    }
    .await;
    JOBS.lock().map_err(|_| Failure::Unreadable)?.remove(&job);
    result
}

#[tauri::command]
pub fn cancel_delivery(window: WebviewWindow, job: String) -> Result<(), Failure> {
    directory(&window)?;
    if let Some(stop) = JOBS.lock().map_err(|_| Failure::Unreadable)?.get(&job) {
        stop.store(true, Ordering::Relaxed);
    }
    Ok(())
}

pub(super) fn save_as(
    window: &WebviewWindow,
    source: &Path,
    original: &Path,
) -> Result<(), Failure> {
    let name = original
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or(Failure::Outside)?;
    let Some(selected) = window
        .dialog()
        .file()
        .set_title("交付副本另存为新文件")
        .set_file_name(name)
        .blocking_save_file()
    else {
        return Ok(());
    };
    let dest = selected.into_path().map_err(|_| Failure::Outside)?;
    let parent = dest.parent().ok_or(Failure::Outside)?.canonicalize()?;
    if parent.starts_with(directory(window)?.canonicalize()?) {
        return Err(Failure::Outside);
    }
    let (hash, temp) = stage(
        &parent,
        source,
        stamp(&fs::symlink_metadata(source)?)?,
        &AtomicBool::new(false),
    )?;
    if source.file_name().and_then(|s| s.to_str()) != Some(&hash) {
        return Err(Failure::Corrupt);
    }
    temp.persist_noclobber(dest).map_err(|e| {
        if e.error.kind() == io::ErrorKind::AlreadyExists {
            Failure::Exists
        } else {
            e.error.into()
        }
    })?;
    Ok(())
}

pub mod backup;
#[cfg(test)]
mod tests;
