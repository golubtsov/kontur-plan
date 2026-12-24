use chrono::NaiveDate;
use kontur_core::storage::days::{DayKind, DayStore};
use std::{fs, io};

fn day(number: u32) -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 12, number).unwrap()
}

#[test]
fn records_each_observed_date_once_and_reopens_the_original_snapshot() {
    let directory = tempfile::tempdir().unwrap();
    let store = DayStore::new(directory.path());
    assert!(store.list().unwrap().is_empty());

    let mut first = store.capture(day(24)).unwrap();
    let sleep = first.blocks.last().unwrap();
    assert_eq!(
        (sleep.kind, sleep.start, sleep.end),
        (DayKind::Sleep, 1320, 1800)
    );
    assert_eq!(store.capture(day(24)).unwrap(), first);

    let first_path = directory.path().join("days/2026-12-24.json");
    first.blocks[0].label = "Сохранённое название".into();
    fs::write(first_path, serde_json::to_vec(&first).unwrap()).unwrap();

    let reopened = DayStore::new(directory.path());
    assert_eq!(reopened.capture(day(24)).unwrap(), first);
    let second = reopened.capture(day(26)).unwrap();
    assert_eq!(second.blocks[0].label, "Дом и быт");
    assert_eq!(reopened.list().unwrap(), vec![day(26), day(24)]);
    assert!(reopened.load(day(25)).unwrap().is_none());
}

#[test]
fn damaged_records_are_reported_and_preserved() {
    let directory = tempfile::tempdir().unwrap();
    let store = DayStore::new(directory.path());
    store.capture(day(24)).unwrap();
    let path = directory.path().join("days/2026-12-24.json");
    fs::write(&path, b"broken").unwrap();
    assert_eq!(
        store.load(day(24)).unwrap_err().kind(),
        io::ErrorKind::InvalidData
    );
    assert!(store.capture(day(24)).is_err());
    assert_eq!(fs::read(path).unwrap(), b"broken");
}
