use crate::Plan;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
};

const MAX_BYTES: u64 = 8 * 1024 * 1024;

pub mod days;
pub mod notes;

#[derive(Serialize, Deserialize)]
pub struct Snapshot {
    pub version: u64,
    pub state: Plan,
}

#[derive(Serialize)]
pub struct Loaded {
    pub version: u64,
    pub state: Option<Plan>,
    pub recovered: bool,
}

pub struct Store {
    path: PathBuf,
}

impl Store {
    pub fn new(directory: &Path) -> Self {
        Self {
            path: directory.join("plan.json"),
        }
    }

    fn lock(&self) -> io::Result<fs::File> {
        let directory = self
            .path
            .parent()
            .expect("plan.json is inside the data directory");
        lock_file(directory, "plan.lock")
    }

    fn backup(&self) -> PathBuf {
        self.path.with_file_name("plan.backup.json")
    }

    fn current(&self) -> Result<Option<(Snapshot, bool)>, String> {
        match read_snapshot(&self.path) {
            Ok(snapshot) => Ok(Some((snapshot, false))),
            Err(primary) => match read_snapshot(&self.backup()) {
                Ok(snapshot) => Ok(Some((snapshot, true))),
                Err(backup)
                    if primary.kind() == io::ErrorKind::NotFound
                        && backup.kind() == io::ErrorKind::NotFound =>
                {
                    Ok(None)
                }
                Err(backup) => Err(format!(
                    "Не удалось прочитать план: {primary}. Резервная копия: {backup}."
                )),
            },
        }
    }

    pub fn load(&self) -> Result<Loaded, String> {
        let _lock = self.lock().map_err(|e| e.to_string())?;
        Ok(match self.current()? {
            Some((snapshot, recovered)) => Loaded {
                version: snapshot.version,
                state: Some(snapshot.state),
                recovered,
            },
            None => Loaded {
                version: 0,
                state: None,
                recovered: false,
            },
        })
    }

    pub fn save(&self, version: u64, mut state: Plan) -> Result<u64, String> {
        state.normalize_board_order();
        state.validate()?;
        state.normalize_card_statuses();
        let _lock = self.lock().map_err(|e| e.to_string())?;
        let current = self.current()?;
        self.save_locked(version, &state, current)
    }

    pub fn update(
        &self,
        change: impl FnOnce(&mut Plan) -> Result<(), &'static str>,
    ) -> Result<Loaded, String> {
        let _lock = self.lock().map_err(|e| e.to_string())?;
        let current = self.current()?;
        let version = current.as_ref().map_or(0, |(snapshot, _)| snapshot.version);
        let mut state = current
            .as_ref()
            .map_or_else(Plan::empty, |(snapshot, _)| snapshot.state.clone());
        change(&mut state)?;
        state.normalize_board_order();
        state.validate()?;
        state.normalize_card_statuses();
        let version = self.save_locked(version, &state, current)?;
        Ok(Loaded {
            version,
            state: Some(state),
            recovered: false,
        })
    }

    fn save_locked(
        &self,
        version: u64,
        state: &Plan,
        current: Option<(Snapshot, bool)>,
    ) -> Result<u64, String> {
        if current.as_ref().map_or(0, |(snapshot, _)| snapshot.version) != version {
            return Err("План уже изменён. Перезапусти приложение перед повторной правкой.".into());
        }
        let version = version.checked_add(1).ok_or("Неверная версия плана.")?;
        let bytes = serialize(&Snapshot {
            version,
            state: state.clone(),
        })?;
        if let Some((snapshot, false)) = current {
            write_atomic(&self.backup(), &serialize(&snapshot)?).map_err(|e| e.to_string())?;
        }
        write_atomic(&self.path, &bytes).map_err(|e| e.to_string())?;
        Ok(version)
    }
}

pub fn write_export(path: &Path, state: &Plan) -> Result<(), String> {
    state.validate()?;
    write_atomic(path, &serialize(state)?).map_err(|e| e.to_string())
}

fn serialize(value: &impl Serialize) -> Result<Vec<u8>, String> {
    let bytes = serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("План превышает 8 МБ.".into());
    }
    Ok(bytes)
}

fn read_snapshot(path: &Path) -> io::Result<Snapshot> {
    let bytes = read_bounded(path)?;
    let mut snapshot: Snapshot = serde_json::from_slice(&bytes)?;
    snapshot
        .state
        .validate()
        .map_err(|message| io::Error::new(io::ErrorKind::InvalidData, message))?;
    snapshot.state.normalize_card_statuses();
    Ok(snapshot)
}

fn lock_file(directory: &Path, name: &str) -> io::Result<fs::File> {
    fs::create_dir_all(directory)?;
    let lock = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(directory.join(name))?;
    lock.lock()?;
    Ok(lock)
}

fn read_bounded(path: &Path) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    fs::File::open(path)?
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Файл превышает 8 МБ.",
        ));
    }
    Ok(bytes)
}

fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let directory = path
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Нет папки назначения"))?;
    fs::create_dir_all(directory)?;
    let mut file = tempfile::NamedTempFile::new_in(directory)?;
    file.write_all(bytes)?;
    file.as_file().sync_all()?;
    file.persist(path)?;
    #[cfg(unix)]
    fs::File::open(directory)?.sync_all()?;
    Ok(())
}
