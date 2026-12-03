use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    pub id: Option<String>,
    pub kind: Option<String>,
    #[serde(default)]
    pub folder: Option<String>,
    #[serde(default)]
    pub parent: Option<String>,
    #[serde(default)]
    pub continuation: bool,
    #[serde(default)]
    pub proposed_number: Option<String>,
    #[serde(default)]
    pub external: bool,
    #[serde(default)]
    pub copying: bool,
    pub baseline: String,
    pub text: String,
}

pub fn vault_key(root: &Path) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    Sha256::digest(root.as_os_str().as_encoded_bytes())
        .into_iter()
        .flat_map(|byte| {
            [
                HEX[(byte >> 4) as usize] as char,
                HEX[(byte & 15) as usize] as char,
            ]
        })
        .collect()
}

fn file(folder: &Path, key: &str) -> io::Result<PathBuf> {
    if key.len() != 64 || !key.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Invalid recovery key.",
        ));
    }
    Ok(folder.join(format!("{key}.json")))
}

pub fn read(folder: &Path, key: &str) -> io::Result<Option<Draft>> {
    match fs::read(file(folder, key)?) {
        Ok(bytes) => Ok(Some(serde_json::from_slice(&bytes)?)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

pub fn write(folder: &Path, key: &str, draft: Option<Draft>) -> io::Result<()> {
    let file = file(folder, key)?;
    let Some(draft) = draft else {
        return match fs::remove_file(file) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            result => result,
        };
    };
    persist(&file, &draft)
}

pub fn remember_vault(folder: &Path, root: &Path) -> io::Result<()> {
    persist(&folder.join("last-vault.json"), &root)
}

pub fn last_vault(folder: &Path) -> io::Result<Option<PathBuf>> {
    match fs::read(folder.join("last-vault.json")) {
        Ok(bytes) => Ok(Some(serde_json::from_slice(&bytes)?)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

fn persist(file: &Path, value: &impl Serialize) -> io::Result<()> {
    persist_before_replace(file, value, || Ok(()))
}

pub(crate) fn persist_before_replace(
    file: &Path,
    value: &impl Serialize,
    before_replace: impl FnOnce() -> io::Result<()>,
) -> io::Result<()> {
    let folder = file.parent().expect("app data file has a parent folder");
    fs::create_dir_all(folder)?;
    static NEXT: AtomicUsize = AtomicUsize::new(0);
    let temporary = folder.join(format!(
        ".draft-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    let mut options = OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut copy = options.open(&temporary)?;
    let result = (|| {
        serde_json::to_writer(&mut copy, value)?;
        copy.flush()?;
        copy.sync_all()?;
        drop(copy);
        before_replace()?;
        fs::rename(&temporary, file)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snapshots_are_replaced_and_cleared_per_vault() {
        let folder =
            std::env::temp_dir().join(format!("notebauer-recovery-{}", std::process::id()));
        let first = vault_key(&folder.join("first"));
        let second = vault_key(&folder.join("second"));
        assert!(last_vault(&folder).unwrap().is_none());
        remember_vault(&folder, &folder.join("first")).unwrap();
        remember_vault(&folder, &folder.join("second")).unwrap();
        assert_eq!(last_vault(&folder).unwrap(), Some(folder.join("second")));
        let draft = |text: &str| Draft {
            id: Some("Workspaces/Exposition/Chapter.md".into()),
            kind: None,
            folder: None,
            parent: None,
            continuation: false,
            proposed_number: None,
            external: false,
            copying: false,
            baseline: "# Original\r\n".into(),
            text: text.into(),
        };
        write(&folder, &first, Some(draft("# Local edit"))).unwrap();
        write(&folder, &second, Some(draft("# Other vault"))).unwrap();
        write(&folder, &first, Some(draft("# Latest 🖋"))).unwrap();
        let restored = read(&folder, &first).unwrap().unwrap();
        assert_eq!(restored.baseline, "# Original\r\n");
        assert_eq!(restored.text, "# Latest 🖋");
        write(&folder, &first, None).unwrap();
        assert!(read(&folder, &first).unwrap().is_none());
        assert_eq!(
            read(&folder, &second).unwrap().unwrap().text,
            "# Other vault"
        );
        assert!(read(&folder, "../other").is_err());
        fs::remove_dir_all(folder).unwrap();
    }
}
