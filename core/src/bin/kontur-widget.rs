#[cfg(not(target_arch = "wasm32"))]
fn main() -> Result<(), String> {
    use kontur_core::{
        CardPlacement, TaskStatus,
        storage::{Store, notes::NotesStore},
    };
    use std::{env, path::PathBuf};

    let home = env::var_os("XDG_DATA_HOME")
        .filter(|path| !path.is_empty())
        .map(PathBuf::from)
        .or_else(|| env::var_os("HOME").map(|home| PathBuf::from(home).join(".local/share")))
        .ok_or("Не найден каталог данных.")?;
    let directory = home.join("ru.kontur-plan.desktop");
    let store = Store::new(&directory);
    let notes = NotesStore::new(&directory);
    let arguments: Vec<String> = env::args().skip(1).collect();
    let note_snapshot = match arguments.as_slice() {
        [command] if command == "notes-read" => Some(notes.load()?),
        [command, id, version, markdown] if command == "note-save" => Some(notes.save(
            id,
            version.parse().map_err(|_| "Неверная версия заметки.")?,
            markdown.clone(),
        )?),
        [command, id, version] if command == "note-delete" => {
            Some(notes.delete(id, version.parse().map_err(|_| "Неверная версия заметки.")?)?)
        }
        [command, id, x, y] if command == "note-move" => Some(notes.move_note(
            id,
            x.parse().map_err(|_| "Неверная позиция заметки.")?,
            y.parse().map_err(|_| "Неверная позиция заметки.")?,
        )?),
        _ => None,
    };
    if let Some(snapshot) = note_snapshot {
        println!(
            "{}",
            serde_json::to_string(&snapshot).map_err(|error| error.to_string())?
        );
        return Ok(());
    }
    let loaded = match arguments.as_slice() {
        [command] if command == "read" => store.load()?,
        [command, id, status] if command == "move" => {
            let status = TaskStatus::parse(status)?;
            store.update(|plan| plan.move_card(id, status))?
        }
        [command, id, status, position, anchor] if command == "move" => {
            let status = TaskStatus::parse(status)?;
            let placement = CardPlacement::parse(position, anchor)?;
            store.update(|plan| plan.place_card(id, status, placement))?
        }
        [command, id, name, project] if command == "add" => store.update(|plan| {
            plan.add_card(
                id.clone(),
                name.clone(),
                (!project.is_empty()).then_some(project.as_str()),
            )
        })?,
        _ => {
            return Err(
                "Использование: kontur-widget read | move ID STATUS [POSITION ANCHOR] | add ID NAME PROJECT_ID"
                    .into(),
            );
        }
    };
    println!(
        "{}",
        serde_json::to_string(&loaded).map_err(|error| error.to_string())?
    );
    Ok(())
}

#[cfg(target_arch = "wasm32")]
fn main() {}
