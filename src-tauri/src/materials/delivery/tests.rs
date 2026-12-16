use super::backup::{manifest, remove_unused, transfer, unused};
use super::*;

fn request(path: &Path, kept: bool) -> (PathBuf, Request) {
    (
        path.to_owned(),
        Request {
            target: Target {
                id: "m".into(),
                root: path.to_string_lossy().into(),
                project_id: "p".into(),
                relative: String::new(),
                receipt: None,
                copy: false,
            },
            expected: stamp(&fs::metadata(path).unwrap()).unwrap(),
            kept,
        },
    )
}

#[test]
fn same_names_restart_dedup_backup_restore_and_shared_cleanup() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("copies");
    let backup = tmp.path().join(BACKUP);
    let restored = tmp.path().join("restore");
    let draft = tmp.path().join("稿件.txt");
    let release = tmp.path().join("发布/稿件.txt");
    fs::create_dir(release.parent().unwrap()).unwrap();
    fs::write(&draft, "draft").unwrap();
    fs::write(&release, "abc").unwrap();
    let stop = AtomicBool::new(false);
    let original = capture(&dir, vec![request(&draft, false)], &stop).unwrap();
    assert!(!dir.exists());
    let files = capture(
        &dir,
        vec![request(&release, true), request(&release, true)],
        &stop,
    )
    .unwrap();
    let hash = &files[0].sha256;
    assert_eq!(
        hash,
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    assert_ne!(hash, &original[0].sha256);
    fs::write(&release, "edited").unwrap();
    transfer(&dir, &backup, hash, false).unwrap();
    fs::remove_dir_all(&dir).unwrap();
    transfer(&backup, &restored, hash, true).unwrap();
    let path = existing(&restored, hash).unwrap();
    verify_copy(&path).unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"abc");
    let record = serde_json::json!({"materials":files});
    let snapshot = serde_json::json!({"projects":[{"deliverables":[{"records":[record.clone(),record.clone()]},{"records":[record]}]}]});
    let mut saved = snapshot.clone();
    saved["projects"][0]["deliverables"][0]["records"] = serde_json::json!([]);
    let keep = manifest(&saved.to_string()).unwrap();
    assert!(unused(&restored, &keep).unwrap().is_empty());
    assert_eq!(unused(&restored, &HashSet::new()).unwrap().len(), 1);
    fs::write(&path, "corrupt").unwrap();
    transfer(&backup, &restored, hash, true).unwrap();
    verify_copy(&path).unwrap();
    fs::write(backup.join(hash), "wrong").unwrap();
    assert_eq!(
        transfer(&backup, &restored, hash, true),
        Err(Failure::Corrupt)
    );
    assert_eq!(fs::read(&path).unwrap(), b"abc");
    assert_eq!(fs::read(&release).unwrap(), b"edited");
    assert!(manifest("{}").is_err());
    assert!(manifest(r#"{"projects":[{"deliverables":[{"records":"broken"}]}]}"#).is_err());
    assert_eq!(remove_unused(&restored, &keep, &keep).unwrap(), 0);
    verify_copy(&path).unwrap();
    assert_eq!(remove_unused(&restored, &HashSet::new(), &keep).unwrap(), 1);
    assert!(!path.exists());
    assert_eq!(fs::read(&release).unwrap(), b"edited");
    assert!(backup.join(hash).exists());
}

#[test]
fn changed_missing_cancelled_disk_full_and_unsafe_paths() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("copies");
    let source = tmp.path().join("source");
    fs::write(&source, vec![7u8; 1024 * 1024]).unwrap();
    let old = request(&source, true);
    assert!(matches!(
        capture(&dir, vec![request(&source, true)], &AtomicBool::new(true)),
        Err(Failure::Cancelled)
    ));
    fs::write(&source, "new").unwrap();
    assert!(matches!(
        capture(
            &dir,
            vec![request(&source, true), old],
            &AtomicBool::new(false)
        ),
        Err(Failure::Changed)
    ));
    assert_eq!(fs::read_dir(&dir).unwrap().count(), 0);
    assert!(matches!(existing(&dir, "../source"), Err(Failure::Outside)));
    let key = "a".repeat(64);
    assert!(matches!(existing(&dir, &key), Err(Failure::Missing)));
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&source, dir.join(&key)).unwrap();
        assert_eq!(existing(&dir, &key), Err(Failure::Outside));
        assert!(unused(&dir, &HashSet::new()).unwrap().is_empty());
    }
    struct Full;
    impl Write for Full {
        fn write(&mut self, _: &[u8]) -> io::Result<usize> {
            Err(io::ErrorKind::StorageFull.into())
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }
    assert_eq!(
        stream(&mut &b"abc"[..], &mut Full, &AtomicBool::new(false)),
        Err(Failure::NoSpace)
    );
    assert_eq!(
        Failure::from(io::Error::from(io::ErrorKind::PermissionDenied)),
        Failure::Denied
    );
}

#[test]
fn archived_target_requires_matching_saved_receipt_and_path() {
    let d = tempfile::tempdir().unwrap();
    let url = format!("{}?mode=rwc", crate::database::sqlite_url(&d.path().join("history.db")));
    tauri::async_runtime::block_on(async {
        let mut db = SqliteConnection::connect(&url).await.unwrap();
        sqlx::query("CREATE TABLE sandglass_kv (key TEXT, value TEXT)")
            .execute(&mut db)
            .await
            .unwrap();
        let item = serde_json::json!({"id":"m","kind":"file","value":"/file","kept":true,"sha256":"a".repeat(64)});
        let saved = serde_json::json!({"projects":[{"id":"p","deliverables":[{"records":[{"id":"r","materials":[item]}]}]}]});
        sqlx::query("INSERT INTO sandglass_kv VALUES('snapshot', ?)")
            .bind(saved.to_string())
            .execute(&mut db)
            .await
            .unwrap();
        let mut t = Target {
            project_id: "p".into(),
            id: "m".into(),
            root: "/file".into(),
            relative: String::new(),
            receipt: Some("r".into()),
            copy: true,
        };
        assert_eq!(
            t.record_binding(&url).await.unwrap().1,
            Some("a".repeat(64))
        );
        t.root = "/other".into();
        assert_eq!(t.record_binding(&url).await, Err(Failure::Changed));
    });
}

#[test]
fn failed_batch_rolls_back_only_new_files() {
    let d = tempfile::tempdir().unwrap();
    let dir = d.path().join("copies");
    let a = d.path().join("a");
    let b = d.path().join("b");
    let c = d.path().join("c");
    fs::write(&a, "a").unwrap();
    fs::write(&b, vec![5; 512 * 1024]).unwrap();
    fs::write(&c, "c").unwrap();
    let stop = AtomicBool::new(false);
    let first = capture(&dir, vec![request(&a, true), request(&c, true)], &stop).unwrap();
    fs::write(dir.join(&first[1].sha256), "bad").unwrap();
    let batch = capture(
        &dir,
        vec![request(&a, true), request(&b, true), request(&c, true)],
        &stop,
    );
    assert!(matches!(batch, Err(Failure::Corrupt)));
    assert_eq!(fs::read_dir(&dir).unwrap().count(), 2);
    let previous = existing(&dir, &first[0].sha256).unwrap();
    verify_copy(&previous).unwrap();
    assert_eq!(
        verify(&previous, &AtomicBool::new(true)),
        Err(Failure::Cancelled)
    );
}

#[test]
fn bound_probe_checks_content_without_creating_copies() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("结果.txt");
    assert!(probe(dir.path(), "目录").unwrap().stamp.is_none());
    assert!(matches!(probe(&path, "结果"), Err(Failure::Missing)));
    fs::write(&path, b"abcd").unwrap();
    let time = fs::metadata(&path).unwrap().modified().unwrap();
    let a = probe(&path, "结果").unwrap();
    fs::write(&path, b"ABCD").unwrap();
    fs::File::options()
        .write(true)
        .open(&path)
        .unwrap()
        .set_modified(time)
        .unwrap();
    let b = probe(&path, "结果").unwrap();
    assert_eq!(a.stamp, b.stamp);
    assert_ne!(a.sha256, b.sha256);
    assert_ne!(a.source, probe(&path, "另一份").unwrap().source);
    fs::File::create(&path)
        .unwrap()
        .set_len(9 * 1024 * 1024)
        .unwrap();
    assert!(probe(&path, "结果").unwrap().sha256.is_none());
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
}
