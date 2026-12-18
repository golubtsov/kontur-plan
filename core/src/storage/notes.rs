use super::{MAX_BYTES, lock_file, read_bounded, write_atomic};
use crate::valid_id;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    io,
    path::{Path, PathBuf},
};

const MAX_NOTE_BYTES: usize = 64 * 1024;
const MAX_POSITION: u32 = 100_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct NotePosition {
    pub x: u32,
    pub y: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Note {
    pub id: String,
    pub version: u64,
    pub markdown: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position: Option<NotePosition>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct NotesSnapshot {
    pub version: u64,
    pub notes: Vec<Note>,
}

pub struct NotesStore {
    directory: PathBuf,
}

impl NotesStore {
    pub fn new(directory: &Path) -> Self {
        Self {
            directory: directory.to_owned(),
        }
    }

    fn read(path: &Path) -> io::Result<NotesSnapshot> {
        let mut snapshot: NotesSnapshot = serde_json::from_slice(&read_bounded(path)?)?;
        let mut ids = HashSet::new();
        if snapshot.notes.iter().any(|note| {
            !valid_id(&note.id)
                || !ids.insert(&note.id)
                || note.version == 0
                || note.version > snapshot.version
                || note.markdown.trim().is_empty()
                || note.markdown.len() > MAX_NOTE_BYTES
                || note
                    .position
                    .is_some_and(|p| p.x > MAX_POSITION || p.y > MAX_POSITION)
        }) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "Некорректные заметки.",
            ));
        }
        // Older files had no coordinates. Assign them once in a deterministic order.
        for index in 0..snapshot.notes.len() {
            if snapshot.notes[index].position.is_none() {
                snapshot.notes[index].position = Some(free_position(&snapshot.notes));
            }
        }
        Ok(snapshot)
    }

    fn current(&self) -> Result<(NotesSnapshot, bool), String> {
        match Self::read(&self.directory.join("notes.json")) {
            Ok(snapshot) => Ok((snapshot, true)),
            Err(primary) => match Self::read(&self.directory.join("notes.backup.json")) {
                Ok(snapshot) => Ok((snapshot, false)),
                Err(backup)
                    if primary.kind() == io::ErrorKind::NotFound
                        && backup.kind() == io::ErrorKind::NotFound =>
                {
                    Ok((NotesSnapshot::default(), false))
                }
                Err(backup) => Err(format!(
                    "Не удалось прочитать заметки: {primary}. Резервная копия: {backup}."
                )),
            },
        }
    }

    pub fn load(&self) -> Result<NotesSnapshot, String> {
        let _lock = lock_file(&self.directory, "notes.lock").map_err(|e| e.to_string())?;
        self.current().map(|(snapshot, _)| snapshot)
    }

    pub fn save(
        &self,
        id: &str,
        expected_version: u64,
        markdown: String,
    ) -> Result<NotesSnapshot, String> {
        if !valid_id(id) || markdown.trim().is_empty() || markdown.len() > MAX_NOTE_BYTES {
            return Err("Заметка должна содержать текст и быть не больше 64 КБ.".into());
        }
        self.change(id, expected_version, Some(markdown))
    }

    pub fn delete(&self, id: &str, expected_version: u64) -> Result<NotesSnapshot, String> {
        if expected_version == 0 {
            return Err("Заметка не найдена.".into());
        }
        self.change(id, expected_version, None)
    }

    pub fn move_note(&self, id: &str, x: u32, y: u32) -> Result<NotesSnapshot, String> {
        if x > MAX_POSITION || y > MAX_POSITION {
            return Err("Позиция заметки выходит за пределы доски.".into());
        }
        self.update(|next| {
            let index = next
                .notes
                .iter()
                .position(|note| note.id == id)
                .ok_or("Заметка не найдена.")?;
            let mut note = next.notes.remove(index);
            note.position = Some(NotePosition { x, y });
            next.notes.insert(0, note);
            Ok(())
        })
    }

    fn change(
        &self,
        id: &str,
        expected_version: u64,
        markdown: Option<String>,
    ) -> Result<NotesSnapshot, String> {
        self.update(|next| {
            let index = next.notes.iter().position(|note| note.id == id);
            if index.map_or(0, |i| next.notes[i].version) != expected_version {
                return Err(
                    "Заметка изменилась на другом мониторе. Скопируй текст и открой её заново."
                        .into(),
                );
            }
            match (index, markdown) {
                (Some(i), Some(markdown)) => {
                    next.notes[i].markdown = markdown;
                    next.notes[i].version = next.version;
                }
                (None, Some(markdown)) => {
                    let position = free_position(&next.notes);
                    next.notes.insert(
                        0,
                        Note {
                            id: id.to_owned(),
                            version: next.version,
                            markdown,
                            position: Some(position),
                        },
                    );
                }
                (Some(i), None) => {
                    next.notes.remove(i);
                }
                (None, None) => return Err("Заметка не найдена.".into()),
            }
            Ok(())
        })
    }

    fn update(
        &self,
        change: impl FnOnce(&mut NotesSnapshot) -> Result<(), String>,
    ) -> Result<NotesSnapshot, String> {
        let _lock = lock_file(&self.directory, "notes.lock").map_err(|e| e.to_string())?;
        let (current, had_primary) = self.current()?;
        let mut next = current.clone();
        next.version = next
            .version
            .checked_add(1)
            .ok_or("Неверная версия заметок.")?;
        change(&mut next)?;
        let bytes = serde_json::to_vec_pretty(&next).map_err(|e| e.to_string())?;
        if bytes.len() as u64 > MAX_BYTES {
            return Err("Заметки превышают 8 МБ.".into());
        }
        if had_primary {
            let backup = serde_json::to_vec_pretty(&current).map_err(|e| e.to_string())?;
            write_atomic(&self.directory.join("notes.backup.json"), &backup)
                .map_err(|e| e.to_string())?;
        }
        write_atomic(&self.directory.join("notes.json"), &bytes).map_err(|e| e.to_string())?;
        Ok(next)
    }
}

fn free_position(notes: &[Note]) -> NotePosition {
    let occupied: Vec<_> = notes.iter().filter_map(|note| note.position).collect();
    let mut candidate = NotePosition { x: 8, y: 8 };
    // Leave room for a paper card, with slightly staggered rows.
    for index in 0..=notes.len().saturating_mul(4) {
        candidate = NotePosition {
            x: 8 + (index % 2) as u32 * 224 + ((index / 2) % 2) as u32 * 12,
            y: (8 + (index / 2) as u32 * 160 + (index % 2) as u32 * 10).min(MAX_POSITION),
        };
        if !occupied
            .iter()
            .any(|p| p.x.abs_diff(candidate.x) < 216 && p.y.abs_diff(candidate.y) < 151)
        {
            break;
        }
    }
    candidate
}
