#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use kontur_core::{
    Plan,
    storage::{
        Loaded, Store,
        days::{DayBlock, DayCategory, DayFacts, DaySnapshot, DayStore},
        notes::{NotesSnapshot, NotesStore},
        write_export,
    },
};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
fn load_plan(store: State<'_, Mutex<Store>>) -> Result<Loaded, String> {
    store.lock().map_err(|e| e.to_string())?.load()
}

#[tauri::command]
fn save_plan(store: State<'_, Mutex<Store>>, version: u64, state: Plan) -> Result<u64, String> {
    store
        .lock()
        .map_err(|e| e.to_string())?
        .save(version, state)
}

#[tauri::command]
fn capture_day(store: State<'_, DayStore>, day: String) -> Result<DaySnapshot, String> {
    store
        .capture(day.parse().map_err(|_| "Неверная дата.")?)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn load_day(store: State<'_, DayStore>, day: String) -> Result<Option<DaySnapshot>, String> {
    store
        .load(day.parse().map_err(|_| "Неверная дата.")?)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_day_plan(
    store: State<'_, DayStore>,
    day: String,
    expected: Vec<DayBlock>,
    blocks: Vec<DayBlock>,
) -> Result<DaySnapshot, String> {
    store.save_plan(day.parse().map_err(|_| "Неверная дата.")?, expected, blocks)
}

#[tauri::command]
fn load_day_facts(store: State<'_, DayStore>, day: String) -> Result<DayFacts, String> {
    store
        .load_facts(day.parse().map_err(|_| "Неверная дата.")?)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_day_facts(
    store: State<'_, DayStore>,
    day: String,
    version: u64,
    blocks: Vec<DayBlock>,
) -> Result<DayFacts, String> {
    store.save_facts(day.parse().map_err(|_| "Неверная дата.")?, version, blocks)
}

#[tauri::command]
fn load_day_categories(store: State<'_, DayStore>) -> Result<Vec<DayCategory>, String> {
    store.load_categories().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_day_category(
    store: State<'_, DayStore>,
    category: DayCategory,
    overwrite: bool,
) -> Result<DayCategory, String> {
    store.save_category(category, overwrite)
}

#[tauri::command]
fn list_days(store: State<'_, DayStore>) -> Result<Vec<String>, String> {
    Ok(store
        .list()
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|day| day.to_string())
        .collect())
}

#[tauri::command]
fn load_notes(store: State<'_, NotesStore>) -> Result<NotesSnapshot, String> {
    store.load()
}

#[tauri::command]
fn save_note(
    store: State<'_, NotesStore>,
    id: String,
    version: u64,
    markdown: String,
) -> Result<NotesSnapshot, String> {
    store.save(&id, version, markdown)
}

#[tauri::command]
fn delete_note(
    store: State<'_, NotesStore>,
    id: String,
    version: u64,
) -> Result<NotesSnapshot, String> {
    store.delete(&id, version)
}

#[tauri::command]
fn move_note(
    store: State<'_, NotesStore>,
    id: String,
    x: u32,
    y: u32,
) -> Result<NotesSnapshot, String> {
    store.move_note(&id, x, y)
}

#[tauri::command]
async fn export_plan(app: AppHandle, state: Plan) -> Result<bool, String> {
    let selected = app
        .dialog()
        .file()
        .set_title("Экспорт плана")
        .add_filter("JSON", &["json"])
        .set_file_name("kontur-plan.json")
        .blocking_save_file();
    let Some(path) = selected else {
        return Ok(false);
    };
    write_export(&path.into_path().map_err(|e| e.to_string())?, &state)?;
    Ok(true)
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let directory = app.path().app_local_data_dir()?;
            app.manage(Mutex::new(Store::new(&directory)));
            app.manage(NotesStore::new(&directory));
            app.manage(DayStore::new(&directory));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_plan,
            save_plan,
            export_plan,
            capture_day,
            load_day,
            list_days,
            load_day_categories,
            save_day_category,
            save_day_plan,
            load_day_facts,
            save_day_facts,
            load_notes,
            save_note,
            delete_note,
            move_note
        ])
        .run(tauri::generate_context!())
        .expect("Не удалось запустить Контур План");
}
