use super::{lock_file, read_bounded, write_atomic};
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::{Path, PathBuf},
};

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct DaySnapshot {
    pub day: NaiveDate,
    pub blocks: Vec<DayBlock>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct DayBlock {
    pub start: u16,
    pub end: u16,
    pub label: String,
    pub kind: DayKind,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DayKind {
    Home,
    Work,
    Lunch,
    Sport,
    Walk,
    Personal,
    Sleep,
}

impl DaySnapshot {
    fn example(day: NaiveDate) -> Self {
        use DayKind::*;
        let blocks = [
            (6, 8, "Дом и быт", Home),
            (8, 12, "Работа", Work),
            (12, 13, "Обед", Lunch),
            (13, 17, "Работа", Work),
            (17, 18, "Спорт", Sport),
            (18, 20, "Прогулка", Walk),
            (20, 22, "Личные проекты", Personal),
            (22, 30, "Сон", Sleep),
        ]
        .into_iter()
        .map(|(start, end, label, kind)| DayBlock {
            start: start * 60,
            end: end * 60,
            label: label.into(),
            kind,
        })
        .collect();
        Self { day, blocks }
    }

    fn is_valid(&self, day: NaiveDate) -> bool {
        let (Some(first), Some(last)) = (self.blocks.first(), self.blocks.last()) else {
            return false;
        };
        self.day == day
            && last.end == 1440 + first.start
            && self.blocks.iter().all(|block| {
                block.start < 1440 && block.start < block.end && !block.label.trim().is_empty()
            })
            && self
                .blocks
                .windows(2)
                .all(|pair| pair[0].end == pair[1].start)
    }
}

pub struct DayStore {
    directory: PathBuf,
}

impl DayStore {
    pub fn new(data_directory: &Path) -> Self {
        Self {
            directory: data_directory.join("days"),
        }
    }

    fn path(&self, day: NaiveDate) -> PathBuf {
        self.directory.join(format!("{day}.json"))
    }

    pub fn load(&self, day: NaiveDate) -> io::Result<Option<DaySnapshot>> {
        let data = match read_bounded(&self.path(day)) {
            Ok(data) => data,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error),
        };
        let snapshot: DaySnapshot = serde_json::from_slice(&data)?;
        if !snapshot.is_valid(day) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "Повреждена запись дня.",
            ));
        }
        Ok(Some(snapshot))
    }

    pub fn capture(&self, day: NaiveDate) -> io::Result<DaySnapshot> {
        let _lock = lock_file(&self.directory, "days.lock")?;
        if let Some(snapshot) = self.load(day)? {
            return Ok(snapshot);
        }
        let snapshot = DaySnapshot::example(day);
        write_atomic(&self.path(day), &serde_json::to_vec_pretty(&snapshot)?)?;
        Ok(snapshot)
    }

    pub fn list(&self) -> io::Result<Vec<NaiveDate>> {
        let entries = match fs::read_dir(&self.directory) {
            Ok(entries) => entries,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(error) => return Err(error),
        };
        let mut days = Vec::new();
        for entry in entries {
            let entry = entry?;
            if !entry.file_type()?.is_file() {
                continue;
            }
            let name = entry.file_name();
            if let Some(stem) = name.to_str().and_then(|s| s.strip_suffix(".json"))
                && let Ok(day) = stem.parse::<NaiveDate>()
                && stem == day.to_string()
            {
                days.push(day);
            }
        }
        days.sort_unstable_by(|a, b| b.cmp(a));
        Ok(days)
    }
}
