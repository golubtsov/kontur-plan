use chrono::NaiveDate;
use kontur_core::storage::days::{DayAppearance, DayBlock, DayCategory, DayKind, DayStore};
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
        category: None,
        tasks: Vec::new(),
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

#[test]
fn edited_plan_survives_capture_and_rejects_stale_and_overlapping_updates() {
    let directory = tempfile::tempdir().unwrap();
    let store = DayStore::new(directory.path());
    let original = store.capture(day(24)).unwrap();
    let updated = store
        .save_plan(
            day(24),
            original.blocks.clone(),
            vec![activity(600, 660, "Встреча")],
        )
        .unwrap();
    assert_eq!(store.capture(day(24)).unwrap(), updated);
    assert!(store.save_plan(day(24), original.blocks, vec![]).is_err());
    assert!(
        store
            .save_plan(
                day(24),
                updated.blocks.clone(),
                vec![activity(60, 120, "Первое"), activity(90, 150, "Второе")]
            )
            .is_err()
    );
    assert_eq!(store.load(day(24)).unwrap(), Some(updated.clone()));
    assert!(
        store
            .save_plan(day(24), updated.blocks, vec![])
            .unwrap()
            .blocks
            .is_empty()
    );
    assert!(store.capture(day(24)).unwrap().blocks.is_empty());
    assert!(store.load_facts(day(24)).unwrap().blocks.is_empty());
}

#[test]
fn day_blocks_keep_ordered_tasks_and_can_reopen_legacy_records() {
    let directory = tempfile::tempdir().unwrap();
    let store = DayStore::new(directory.path());
    let original = store.capture(day(24)).unwrap();
    let mut block = activity(600, 660, "Работа");
    block.kind = DayKind::Work;
    block.tasks = vec![" Подготовить отчёт ".into(), "Ответить на письма".into()];
    let updated = store
        .save_plan(day(24), original.blocks, vec![block.clone()])
        .unwrap();
    let tasks = vec!["Подготовить отчёт", "Ответить на письма"];
    assert_eq!(updated.blocks[0].tasks, tasks);
    assert_eq!(store.capture(day(24)).unwrap(), updated);
    let facts = store.save_facts(day(24), 0, vec![block.clone()]).unwrap();
    assert_eq!(facts.blocks[0].tasks, tasks);
    assert_eq!(store.load_facts(day(24)).unwrap(), facts);
    block.tasks = vec![" ".into()];
    assert!(store.save_facts(day(24), 1, vec![block]).is_err());
    assert_eq!(store.load_facts(day(24)).unwrap(), facts);

    let legacy: DayBlock =
        serde_json::from_str(r#"{"start":600,"end":660,"label":"Встреча","kind":"work"}"#).unwrap();
    assert_eq!(legacy.label, "Встреча");
    assert!(legacy.tasks.is_empty());
}

#[test]
fn custom_categories_are_reusable_across_dates_and_keep_their_appearance() {
    let directory = tempfile::tempdir().unwrap();
    let store = DayStore::new(directory.path());
    assert!(store.load_categories().unwrap().is_empty());
    let mut draft = DayCategory {
        name: "  Утренняя рутина  ".into(),
        style: 0,
        appearance: Some(DayAppearance {
            icon: "coffee".into(),
            color: "#e5b874".into(),
        }),
    };
    let category = store.save_category(draft.clone(), false).unwrap();
    assert_eq!(category.name, "Утренняя рутина");
    draft.name = "утренняя рутина".into();
    draft.appearance = Some(DayAppearance {
        icon: "heart".into(),
        color: "#337799".into(),
    });
    assert_eq!(store.save_category(draft.clone(), false).unwrap(), category);
    draft.name = " ".into();
    assert!(store.save_category(draft, false).is_err());
    assert!(store.list().unwrap().is_empty());

    let original = store.capture(day(24)).unwrap();
    let mut block = activity(420, 540, &category.name);
    block.category = Some(category.clone());
    let plan = store
        .save_plan(day(24), original.blocks, vec![block.clone()])
        .unwrap();
    let facts = store.save_facts(day(25), 0, vec![block]).unwrap();
    let reopened = DayStore::new(directory.path());
    assert_eq!(reopened.load(day(24)).unwrap(), Some(plan.clone()));
    assert_eq!(reopened.load_facts(day(25)).unwrap(), facts);
    assert_eq!(reopened.load_categories().unwrap(), vec![category.clone()]);
    reopened.save_plan(day(24), plan.blocks, vec![]).unwrap();
    reopened.save_facts(day(25), 1, vec![]).unwrap();
    assert_eq!(reopened.load_categories().unwrap(), vec![category]);
}

#[test]
fn category_appearance_can_be_changed_and_legacy_categories_are_preserved() {
    let directory = tempfile::tempdir().unwrap();
    let store = DayStore::new(directory.path());
    fs::create_dir_all(directory.path().join("days")).unwrap();
    fs::write(
        directory.path().join("days/categories.json"),
        r#"[{"name":"Чтение","style":4294967295}]"#,
    )
    .unwrap();
    let legacy = store.load_categories().unwrap().remove(0);
    assert!(legacy.appearance.is_none());
    let mut updated = legacy.clone();
    updated.name = "чтение".into();
    updated.appearance = Some(DayAppearance {
        icon: "book-open".into(),
        color: "#8ac9af".into(),
    });
    let saved = store.save_category(updated, true).unwrap();
    assert_eq!(saved.name, legacy.name);
    assert_eq!(saved.style, legacy.style);
    assert_eq!(
        DayStore::new(directory.path()).load_categories().unwrap(),
        vec![saved.clone()]
    );
    let mut invalid = saved.clone();
    invalid.appearance.as_mut().unwrap().color = "red".into();
    assert!(store.save_category(invalid, true).is_err());
    assert_eq!(store.load_categories().unwrap(), vec![saved]);
}

#[test]
fn overnight_plan_blocks_are_single_intervals_and_overlap_checks_wrap_at_midnight() {
    let directory = tempfile::tempdir().unwrap();
    let store = DayStore::new(directory.path());
    let original = store.capture(day(24)).unwrap();
    let mut overnight = activity(1410, 1470, "Ночной проект");
    overnight.tasks = vec!["Задача".into()];
    let saved = store
        .save_plan(
            day(24),
            original.blocks,
            vec![overnight.clone(), activity(30, 60, "Утро")],
        )
        .unwrap();
    assert_eq!(saved.blocks[1], overnight);
    assert_eq!(store.capture(day(24)).unwrap(), saved);
    assert!(
        store
            .save_plan(
                day(24),
                saved.blocks.clone(),
                vec![overnight.clone(), activity(0, 15, "Пересечение")]
            )
            .is_err()
    );
    assert!(
        store
            .save_plan(
                day(24),
                saved.blocks.clone(),
                vec![activity(1410, 2851, "Дольше суток")]
            )
            .is_err()
    );
    assert_eq!(store.load(day(24)).unwrap(), Some(saved));
    assert!(store.save_facts(day(24), 0, vec![overnight]).is_err());
}
