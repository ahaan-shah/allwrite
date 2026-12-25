//! The open document as the backend knows it: where it is, and which version of the file the editor's text is
//! based on. Everything here runs under one lock, so a save and the file watcher never see each other half done.

use crate::files;
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Default)]
pub struct Doc {
    pub path: Option<PathBuf>,
    /// The file as the editor last read or wrote it; None when it was not on disk.
    base: Option<u64>,
    /// The file as last reported to the editor, so one change is reported once.
    seen: Option<u64>,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Change {
    /// Somebody else wrote the file.
    Changed,
    /// The file was deleted or moved away.
    Gone,
    /// The file is back to what the editor knows.
    Same,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "kind", content = "message", rename_all = "lowercase")]
pub enum Refused {
    /// The file on disk is not the one the editor started from. Saving again with `force` replaces it.
    Conflict(Change),
    Error(String),
}

impl Doc {
    pub fn open(&mut self, path: PathBuf, hash: Option<u64>) {
        *self = Doc { path: Some(path), base: hash, seen: hash };
    }

    /// Save `bytes`. Another path than the open one was picked in a dialog that has asked already.
    pub fn save(&mut self, path: &Path, bytes: &[u8], force: bool) -> Result<(), Refused> {
        if !force && self.path.as_deref() == Some(path) {
            let now = files::disk_hash(path);
            if now != self.base {
                self.seen = now;
                return Err(Refused::Conflict(if now.is_none() { Change::Gone } else { Change::Changed }));
            }
        }
        files::atomic_write(path, bytes).map_err(Refused::Error)?;
        self.open(path.to_path_buf(), Some(files::hash(bytes)));
        Ok(())
    }

    /// Look at the file after the watcher saw something happen to it.
    pub fn check(&mut self) -> Option<(PathBuf, Change)> {
        let path = self.path.clone()?;
        let now = files::disk_hash(&path);
        if now == self.seen {
            return None;
        }
        self.seen = now;
        let change = if now == self.base {
            Change::Same
        } else if now.is_none() {
            Change::Gone
        } else {
            Change::Changed
        };
        Some((path, change))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn open(name: &str, text: &str) -> (PathBuf, PathBuf, Doc) {
        let d = std::env::temp_dir().join(format!("allwrite-doc-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        let f = d.join("a.md");
        fs::write(&f, text).unwrap();
        let mut doc = Doc::default();
        doc.open(f.clone(), files::disk_hash(&f));
        (d, f, doc)
    }

    #[test]
    fn our_own_save_is_not_a_change() {
        let (d, f, mut doc) = open("own", "one");
        doc.save(&f, b"two", false).unwrap();
        assert_eq!(doc.check(), None);
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn a_save_never_replaces_somebody_elses_change() {
        let (d, f, mut doc) = open("conflict", "one");
        fs::write(&f, "theirs").unwrap();
        // also when the watcher has not told anybody yet
        assert_eq!(doc.save(&f, b"mine", false), Err(Refused::Conflict(Change::Changed)));
        assert_eq!(fs::read(&f).unwrap(), b"theirs");
        assert_eq!(doc.save(&f, b"mine", false), Err(Refused::Conflict(Change::Changed)));
        doc.save(&f, b"mine", true).unwrap();
        assert_eq!(fs::read(&f).unwrap(), b"mine");
        doc.save(&f, b"mine 2", false).unwrap();
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn reports_each_change_once() {
        let (d, f, mut doc) = open("report", "one");
        fs::write(&f, "theirs").unwrap();
        assert_eq!(doc.check(), Some((f.clone(), Change::Changed)));
        assert_eq!(doc.check(), None);
        fs::write(&f, "one").unwrap();
        assert_eq!(doc.check(), Some((f.clone(), Change::Same)));
        fs::remove_file(&f).unwrap();
        assert_eq!(doc.check(), Some((f.clone(), Change::Gone)));
        assert_eq!(doc.save(&f, b"mine", false), Err(Refused::Conflict(Change::Gone)));
        assert!(!f.exists());
        doc.save(&f, b"mine", true).unwrap();
        assert_eq!(fs::read(&f).unwrap(), b"mine");
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn a_failed_save_changes_nothing() {
        let (d, f, mut doc) = open("failed", "one");
        assert!(matches!(doc.save(&d.join("no/b.md"), b"x", false), Err(Refused::Error(_))));
        assert_eq!(doc.path.as_deref(), Some(f.as_path()));
        doc.save(&f, b"two", false).unwrap();
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn a_new_file_does_not_replace_one_that_appeared() {
        let (d, _, mut doc) = open("new", "x");
        let n = d.join("new.md");
        doc.open(n.clone(), None);
        fs::write(&n, "theirs").unwrap();
        assert_eq!(doc.save(&n, b"mine", false), Err(Refused::Conflict(Change::Changed)));
        fs::remove_dir_all(&d).unwrap();
    }
}
