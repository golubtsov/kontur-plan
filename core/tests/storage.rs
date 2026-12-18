use kontur_core::{
    Plan,
    storage::{Store, write_export},
};
use serde_json::json;
use std::fs;

fn sample(minutes: u32) -> Plan {
    serde_json::from_value(json!({
        "projects": [{
            "id": "p", "name": "Проект", "priority": 3, "category": 1,
            "tasks": [{"id": "t", "name": "Этап", "minutes": minutes, "logs": []}]
        }],
        "budgets": [120, 120, 120, 120, 120],
        "reserve": 15, "limit": 2, "scheduled": {}
    }))
    .unwrap()
}

#[test]
fn persists_versions_and_recovers_the_last_good_backup() {
    let directory = tempfile::tempdir().unwrap();
    let store = Store::new(directory.path());
    assert!(store.load().unwrap().state.is_none());
    assert_eq!(store.save(0, sample(30)).unwrap(), 1);
    assert_eq!(store.save(1, sample(60)).unwrap(), 2);
    let reopened = Store::new(directory.path());
    assert_eq!(reopened.load().unwrap().version, 2);
    assert!(reopened.save(1, sample(90)).is_err());
    let plan_file = directory.path().join("plan.json");
    fs::write(&plan_file, "broken").unwrap();
    let recovered = reopened.load().unwrap();
    assert!(recovered.recovered);
    assert_eq!(recovered.version, 1);
    assert_eq!(reopened.save(1, sample(75)).unwrap(), 2);
    assert!(!reopened.load().unwrap().recovered);
    fs::write(plan_file, "broken again").unwrap();
    assert!(reopened.load().unwrap().recovered);
}

#[test]
fn validates_before_writing_and_exports_portable_plan() {
    let directory = tempfile::tempdir().unwrap();
    let store = Store::new(directory.path());
    let portable = directory.path().join("export.json");
    assert!(store.save(0, sample(0)).is_err());
    assert!(write_export(&portable, &sample(0)).is_err());
    assert!(!portable.exists());
    assert!(store.load().unwrap().state.is_none());
    write_export(&portable, &sample(45)).unwrap();
    let json = fs::read_to_string(portable).unwrap();
    let imported: Plan = serde_json::from_str(&json).unwrap();
    assert_eq!(store.save(0, imported).unwrap(), 1);
    assert!(json.contains("Проект"));
}
