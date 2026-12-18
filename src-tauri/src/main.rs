#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use kontur_core::{
    Plan,
    storage::{Loaded, Store, write_export},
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
            app.manage(Mutex::new(Store::new(&app.path().app_local_data_dir()?)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![load_plan, save_plan, export_plan])
        .run(tauri::generate_context!())
        .expect("Не удалось запустить Контур План");
}
