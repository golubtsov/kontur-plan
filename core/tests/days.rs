use chrono::NaiveDate;
use kontur_core::storage::days::{DayBlock, DayKind, DayStore};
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

fn activity(start: u16, end: u16, label: &str) -> DayBlock {
    DayBlock {
        start,
        end,
        label: label.into(),
        kind: DayKind::Other,
    }
}

#[test]
fn facts_round_trip_without_changing_the_plan_and_are_listed_on_their_own_date() {
    let directory = tempfile::tempdir().unwrap();
    let store = DayStore::new(directory.path());
    let plan = store.capture(day(24)).unwrap();

    let saved = store
        .save_facts(
            day(24),
            0,
            vec![activity(540, 600, "Встреча"), activity(0, 360, " Сон ")],
        )
        .unwrap();
    assert_eq!(saved.version, 1);
    assert_eq!(saved.blocks[0].label, "Сон");
    assert_eq!(store.load(day(24)).unwrap(), Some(plan));
    store
        .save_facts(day(23), 0, vec![activity(1380, 1440, "Чтение")])
        .unwrap();
    assert_eq!(store.list().unwrap(), vec![day(24), day(23)]);
    assert!(store.load(day(23)).unwrap().is_none());

    let reopened = DayStore::new(directory.path());
    assert_eq!(reopened.load_facts(day(24)).unwrap(), saved);
    let edited = reopened
        .save_facts(day(24), 1, vec![activity(545, 610, "Новая встреча")])
        .unwrap();
    assert_eq!(edited.blocks.len(), 1);
    assert_eq!(edited.version, 2);
    assert!(reopened.save_facts(day(24), 1, vec![]).is_err());
    assert_eq!(reopened.load_facts(day(24)).unwrap(), edited);
    assert!(
        reopened
            .save_facts(day(24), 2, vec![])
            .unwrap()
            .blocks
            .is_empty()
    );
}

#[test]
fn rejects_overlapping_and_invalid_fact_intervals_without_partial_writes() {
    let directory = tempfile::tempdir().unwrap();
    let store = DayStore::new(directory.path());
    let saved = store
        .save_facts(
            day(24),
            0,
            vec![activity(60, 120, "Первое"), activity(120, 180, "Второе")],
        )
        .unwrap();
    assert!(
        store
            .save_facts(
                day(24),
                1,
                vec![activity(60, 121, "Первое"), activity(120, 180, "Второе"),]
            )
            .is_err()
    );
    assert!(
        store
            .save_facts(day(24), 1, vec![activity(1380, 1441, "За полночью")])
            .is_err()
    );
    assert_eq!(store.load_facts(day(24)).unwrap(), saved);
}
