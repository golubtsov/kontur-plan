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
    Other,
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

#[derive(Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct DayFacts {
    pub version: u64,
    pub blocks: Vec<DayBlock>,
}

fn validate_facts(blocks: &[DayBlock]) -> Result<(), &'static str> {
    if blocks.iter().any(|block| {
        block.start >= block.end || block.end > 1440 || !crate::valid_name(&block.label)
    }) {
        return Err("Укажи название и время в пределах одного дня.");
    }
    if blocks.windows(2).any(|pair| pair[0].end > pair[1].start) {
        return Err("Занятия пересекаются по времени.");
    }
    Ok(())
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

    fn facts_directory(&self) -> PathBuf {
        self.directory.join("facts")
    }

    fn facts_path(&self, day: NaiveDate) -> PathBuf {
        self.facts_directory().join(format!("{day}.json"))
    }

    pub fn load_facts(&self, day: NaiveDate) -> io::Result<DayFacts> {
        let bytes = match read_bounded(&self.facts_path(day)) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(DayFacts::default()),
            Err(error) => return Err(error),
        };
        let facts: DayFacts = serde_json::from_slice(&bytes)?;
        validate_facts(&facts.blocks)
            .map_err(|message| io::Error::new(io::ErrorKind::InvalidData, message))?;
        Ok(facts)
    }

    pub fn save_facts(
        &self,
        day: NaiveDate,
        version: u64,
        mut blocks: Vec<DayBlock>,
    ) -> Result<DayFacts, String> {
        blocks.sort_by_key(|block| block.start);
        for block in &mut blocks {
            block.label = block.label.trim().to_owned();
        }
        validate_facts(&blocks)?;

        let _lock = lock_file(&self.facts_directory(), "facts.lock").map_err(|e| e.to_string())?;
        if self.load_facts(day).map_err(|e| e.to_string())?.version != version {
            return Err("Записи уже изменились. Открой этот день заново перед сохранением.".into());
        }
        let facts = DayFacts {
            version: version.checked_add(1).ok_or("Неверная версия записей.")?,
            blocks,
        };
        let bytes = serde_json::to_vec_pretty(&facts).map_err(|e| e.to_string())?;
        write_atomic(&self.facts_path(day), &bytes).map_err(|e| e.to_string())?;
        Ok(facts)
    }

    pub fn list(&self) -> io::Result<Vec<NaiveDate>> {
        let mut days = list_directory(&self.directory)?;
        days.extend(list_directory(&self.facts_directory())?);
        days.sort_unstable_by(|a, b| b.cmp(a));
        days.dedup();
        Ok(days)
    }
}

fn list_directory(directory: &Path) -> io::Result<Vec<NaiveDate>> {
    let entries = match fs::read_dir(directory) {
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
    Ok(days)
}
