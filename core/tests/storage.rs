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

#[test]
fn persists_standalone_cards_and_explicit_status() {
    let mut value = serde_json::to_value(sample(45)).unwrap();
    value["projects"][0]["tasks"][0]["status"] = json!("done");
    value["standalone_tasks"] = json!([{
        "id": "idea", "name": "Идея", "minutes": 45, "logs": [], "status": "in_progress"
    }]);
    let plan: Plan = serde_json::from_value(value.clone()).unwrap();
    let directory = tempfile::tempdir().unwrap();
    let store = Store::new(directory.path());
    store.save(0, plan).unwrap();
    let restored = serde_json::to_value(store.load().unwrap().state.unwrap()).unwrap();
    assert_eq!(restored["standalone_tasks"], value["standalone_tasks"]);
    assert_eq!(
        restored["projects"][0]["tasks"],
        value["projects"][0]["tasks"]
    );
    value["standalone_tasks"][0]["status"] = json!("unknown");
    assert!(serde_json::from_value::<Plan>(value).is_err());
}

#[test]
fn widget_updates_use_current_snapshot_and_preserve_existing_cards() {
    use kontur_core::TaskStatus;
    let directory = tempfile::tempdir().unwrap();
    let store = Store::new(directory.path());
    assert_eq!(store.save(0, sample(45)).unwrap(), 1);
    let updated = store
        .update(|plan| plan.add_card("idea".into(), "Идея".into(), None))
        .unwrap();
    assert_eq!(updated.version, 2);
    assert!(store.save(1, sample(60)).is_err());
    let moved = store
        .update(|plan| plan.move_card("idea", TaskStatus::InProgress))
        .unwrap();
    assert_eq!(moved.version, 3);
    let state = serde_json::to_value(moved.state.unwrap()).unwrap();
    assert_eq!(state["standalone_tasks"][0]["status"], "in_progress");
    assert_eq!(state["projects"][0]["tasks"][0]["id"], "t");
}

#[test]
fn board_order_persists_across_columns_and_preserves_unrelated_cards() {
    use kontur_core::{CardPlacement, TaskStatus};
    let directory = tempfile::tempdir().unwrap();
    let store = Store::new(directory.path());
    store.save(0, sample(45)).unwrap();
    store
        .update(|plan| plan.add_card("a".into(), "A".into(), None))
        .unwrap();
    store
        .update(|plan| plan.add_card("b".into(), "B".into(), None))
        .unwrap();
    let moved = store
        .update(|plan| plan.place_card("t", TaskStatus::Todo, CardPlacement::Before("a")))
        .unwrap();
    assert_eq!(
        serde_json::to_value(moved.state.unwrap()).unwrap()["board_order"],
        json!(["b", "t", "a"])
    );
    store
        .update(|plan| plan.place_card("t", TaskStatus::InProgress, CardPlacement::End))
        .unwrap();
    store
        .update(|plan| plan.place_card("a", TaskStatus::InProgress, CardPlacement::Before("t")))
        .unwrap();
    let loaded = store.load().unwrap();
    let state = serde_json::to_value(loaded.state.unwrap()).unwrap();
    assert_eq!(state["board_order"], json!(["b", "a", "t"]));
    assert_eq!(state["standalone_tasks"][1]["status"], "in_progress");
    assert_eq!(state["projects"][0]["tasks"][0]["status"], "in_progress");
    assert!(
        store
            .update(|plan| plan.place_card("a", TaskStatus::Done, CardPlacement::Before("t")))
            .is_err()
    );
    assert_eq!(store.load().unwrap().version, loaded.version);
}

#[test]
fn notes_preserve_markdown_and_reject_stale_edits_on_two_monitors() {
    use kontur_core::storage::notes::NotesStore;
    let directory = tempfile::tempdir().unwrap();
    let first = NotesStore::new(directory.path());
    let second = NotesStore::new(directory.path());
    assert!(first.load().unwrap().notes.is_empty());
    let markdown = "# Идеи\n\n- Первый пункт\n- [ ] Дело";
    let saved = first.save("note-a", 0, markdown.into()).unwrap();
    assert_eq!(second.load().unwrap().notes[0].markdown, markdown);
    let revision = saved.notes[0].version;
    second
        .save("note-b", 0, "## Другая заметка".into())
        .unwrap();
    let edited = first.save("note-a", revision, "# Изменено".into()).unwrap();
    assert_eq!(edited.notes.len(), 2);
    assert!(
        second
            .save("note-a", revision, "Устаревший текст".into())
            .is_err()
    );
    let note = edited
        .notes
        .iter()
        .find(|note| note.id == "note-a")
        .unwrap();
    assert_eq!(
        second.delete("note-a", note.version).unwrap().notes.len(),
        1
    );
    assert!(!directory.path().join("plan.json").exists());
    fs::write(directory.path().join("notes.json"), "broken").unwrap();
    assert_eq!(first.load().unwrap().notes.len(), 2);
}

#[test]
fn note_positions_are_independent_of_text_revisions_and_survive_reload() {
    use kontur_core::storage::notes::{NotePosition, NotesStore};
    let directory = tempfile::tempdir().unwrap();
    let store = NotesStore::new(directory.path());
    fs::write(
        directory.path().join("notes.json"),
        serde_json::to_vec(&json!({"version":2,"notes":[
            {"id":"a","version":1,"markdown":"# A"}, {"id":"b","version":2,"markdown":"# B"}
        ]}))
        .unwrap(),
    )
    .unwrap();
    let old = store.load().unwrap();
    assert_ne!(old.notes[0].position, old.notes[1].position);
    let b_position = old.notes[1].position;
    let moved = store.move_note("a", 130, 270).unwrap();
    assert_eq!(moved.notes[0].version, 1);
    assert_eq!(
        moved.notes[0].position,
        Some(NotePosition { x: 130, y: 270 })
    );
    assert_eq!(moved.notes[1].position, b_position);
    // An editor on another monitor can still save its text after the card moves.
    store.save("a", 1, "# Updated".into()).unwrap();
    let restored = NotesStore::new(directory.path()).load().unwrap();
    assert_eq!(restored.notes[0].markdown, "# Updated");
    assert_eq!(
        restored.notes[0].position,
        Some(NotePosition { x: 130, y: 270 })
    );
    assert_eq!(restored.notes[1].position, b_position);
}
