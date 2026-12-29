//! Control layouts. The user can have one for each game. Each layout is one file, and its file
//! name is the ID.

use crate::engine::logs::LogLevel;
use crate::mapping::schema::BindingPreset;
use crate::output::platform_capabilities;
use crate::{record, resolve_resource_dir, storage};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const FIRST_NAME: &str = "My layout";
const MAX_NAME: usize = 40;
const STARTERS: [&str; 2] = ["controller", "keyboard"];

struct Store {
    dir: PathBuf,
}

impl Store {
    fn open(app: &AppHandle) -> Result<Self, String> {
        let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("layouts");
        Ok(Self { dir })
    }

    fn path(&self, id: &str) -> Result<PathBuf, String> {
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            return Err(format!("Invalid layout ID: {id}"));
        }
        Ok(self.dir.join(format!("{id}.json")))
    }

    /// All usable layouts by name, and a message for each file that is damaged.
    fn list(&self) -> Result<(Vec<BindingPreset>, Vec<String>), String> {
        let (mut layouts, mut damaged) = (Vec::new(), Vec::new());
        if !self.dir.exists() {
            return Ok((layouts, damaged));
        }
        for entry in fs::read_dir(&self.dir).map_err(|e| e.to_string())? {
            let path = entry.map_err(|e| e.to_string())?.path();
            if path.extension().is_none_or(|e| e != "json") {
                continue;
            }
            let id = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
            match self.path(&id).and_then(|_| read(&path)) {
                Ok(layout) => layouts.push(BindingPreset { id, ..layout }),
                Err(e) => damaged.push(format!("Skipped the layout file {id}.json. {e}")),
            }
        }
        layouts.sort_by_cached_key(|l| (l.name.to_lowercase(), l.id.clone()));
        Ok((layouts, damaged))
    }

    /// The name without outer spaces, if no other layout uses it.
    fn check_name(&self, name: &str, own_id: Option<&str>) -> Result<String, String> {
        let name = name.trim();
        if name.is_empty() {
            return Err("Enter a name.".into());
        }
        if name.chars().count() > MAX_NAME {
            return Err(format!("Use {MAX_NAME} characters or fewer."));
        }
        let wanted = name.to_lowercase();
        let used = self.list()?.0.iter()
            .any(|l| Some(l.id.as_str()) != own_id && l.name.to_lowercase() == wanted);
        if used {
            return Err("This name is already in use.".into());
        }
        Ok(name.to_string())
    }

    fn create(&self, name: &str, source: BindingPreset) -> Result<BindingPreset, String> {
        let name = self.check_name(name, None)?;
        let mut number = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis();
        while self.path(&format!("layout-{number}"))?.exists() {
            number += 1;
        }
        let layout = BindingPreset { id: format!("layout-{number}"), name, description: String::new(), ..source };
        self.write(&layout)?;
        Ok(layout)
    }

    /// Refuses a deleted layout, so a late save cannot bring it back.
    fn save(&self, mut layout: BindingPreset) -> Result<(), String> {
        if !self.path(&layout.id)?.exists() {
            return Err("This layout no longer exists.".into());
        }
        layout.name = self.check_name(&layout.name, Some(&layout.id))?;
        self.write(&layout)
    }

    fn delete(&self, id: &str) -> Result<(), String> {
        let path = self.path(id)?;
        if !self.list()?.0.iter().any(|l| l.id != id) {
            return Err("Keep at least one layout.".into());
        }
        fs::remove_file(path).map_err(|e| format!("Could not delete the layout. {e}"))
    }

    fn write(&self, layout: &BindingPreset) -> Result<(), String> {
        let json = serde_json::to_vec_pretty(layout).map_err(|e| e.to_string())?;
        storage::atomic_write(&self.path(&layout.id)?, &json)
    }
}

fn read(path: &Path) -> Result<BindingPreset, String> {
    let text = fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

fn read_starter(app: &AppHandle, name: &str) -> Result<BindingPreset, String> {
    read(&resolve_resource_dir(app, "presets").join(format!("{name}.json")))
        .map_err(|e| format!("Could not read the {name} layout of the app. Install the app again. {e}"))
}

/// Steering and pedals only. The user adds the keys for the other controls.
fn starter(app: &AppHandle) -> Result<BindingPreset, String> {
    read_starter(app, if platform_capabilities().supports_gamepad { "controller" } else { "keyboard" })
}

/// The number of usable starters. The self-test calls this in an installed package.
pub fn check_starters(app: &AppHandle) -> Result<usize, String> {
    for name in STARTERS {
        read_starter(app, name)?;
    }
    Ok(STARTERS.len())
}

#[tauri::command]
pub fn list_layouts(app: AppHandle) -> Result<Vec<BindingPreset>, String> {
    let store = Store::open(&app)?;
    let (layouts, damaged) = store.list()?;
    for message in damaged {
        record(&app, LogLevel::Warn, "layouts", message);
    }
    if layouts.is_empty() {
        return Ok(vec![store.create(FIRST_NAME, starter(&app)?)?]);
    }
    Ok(layouts)
}

/// Copies the layout `source`. Without one, starts with the steering and the pedals.
#[tauri::command]
pub fn create_layout(app: AppHandle, name: String, source: Option<BindingPreset>) -> Result<BindingPreset, String> {
    let source = source.map_or_else(|| starter(&app), Ok)?;
    Store::open(&app)?.create(&name, source)
}

#[tauri::command]
pub fn save_layout(app: AppHandle, layout: BindingPreset) -> Result<(), String> {
    Store::open(&app)?.save(layout)
}

#[tauri::command]
pub fn delete_layout(app: AppHandle, id: String) -> Result<(), String> {
    Store::open(&app)?.delete(&id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(store: &Store) -> Vec<String> {
        store.list().unwrap().0.into_iter().map(|l| l.name).collect()
    }

    #[test]
    fn layouts_stay_separate_and_one_always_remains() {
        let dir = std::env::temp_dir().join(format!("obd2joy-layouts-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let store = Store { dir: dir.clone() };
        let source: BindingPreset =
            serde_json::from_str(include_str!("../../presets/controller.json")).unwrap();

        let first = store.create(" Rally ", source).unwrap();
        assert_eq!(first.name, "Rally");
        store.delete(&first.id).unwrap_err();
        let mut copy = store.create("Truck", first.clone()).unwrap();
        assert_ne!(copy.id, first.id);

        // A change of the copy must not reach the source.
        copy.bindings.clear();
        store.save(copy.clone()).unwrap();
        let (layouts, _) = store.list().unwrap();
        assert_eq!(layouts.iter().map(|l| l.bindings.len()).collect::<Vec<_>>(), [3, 0]);

        // Two layouts with the same name cannot be told apart.
        for name in ["", "  ", "RALLY", &"x".repeat(MAX_NAME + 1)] {
            store.save(BindingPreset { name: name.into(), ..copy.clone() }).unwrap_err();
        }
        store.save(BindingPreset { name: "truck".into(), ..copy.clone() }).unwrap();
        assert_eq!(names(&store), ["Rally", "truck"]);

        // A damaged file stays on disk and does not count as a layout that remains.
        fs::write(dir.join("layout-1.json"), "{").unwrap();
        store.delete(&first.id).unwrap();
        store.save(first).unwrap_err();
        store.delete(&copy.id).unwrap_err();
        assert_eq!(store.list().unwrap().1.len(), 1);
        store.delete("../layouts/layout-1").unwrap_err();
        fs::remove_dir_all(dir).unwrap();
    }
}
