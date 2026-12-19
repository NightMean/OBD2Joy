#![cfg(test)]
#![allow(dead_code)]

#[path = "../src-tauri/src/vehicle/loader.rs"]
mod loader;
#[path = "../src-tauri/src/vehicle/policy.rs"]
mod policy;
#[path = "../src-tauri/src/vehicle/schema.rs"]
mod schema;

use loader::{ProfileLayer, ProfileRepository};
use serde::Deserialize;
use std::{collections::BTreeSet, fs, path::Path};

#[derive(Deserialize)]
struct Entry {
    id: String,
    path: String,
    schema_version: u32,
    min_app_version: String,
}

#[derive(Deserialize)]
struct Index {
    profiles: Vec<Entry>,
}

#[test]
fn catalog_matches_manifest_and_resolves_read_only_profiles() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../profiles");
    let index: Index = serde_json::from_slice(&fs::read(dir.join("index.json")).unwrap()).unwrap();
    let mut repo = ProfileRepository::new();
    let count = repo.load_dir(&dir, ProfileLayer::Bundled).unwrap();
    let mut ids = BTreeSet::new();
    assert!(count > 0);
    for entry in index.profiles {
        assert!(ids.insert(entry.id.clone()), "duplicate ID {}", entry.id);
        assert_eq!(entry.path, format!("{}.json", entry.id));
        let loaded = repo.resolve(&entry.id).unwrap();
        assert_eq!(loaded.source_path, dir.join(entry.path));
        assert_eq!(loaded.profile.schema_version, entry.schema_version);
        assert_eq!(loaded.profile.min_app_version, entry.min_app_version);
    }
    assert_eq!(ids.len(), count, "unlisted or duplicate profile file");
}

#[test]
fn rejects_unapproved_reads_even_in_disabled_signals() {
    let mut profile: schema::VehicleProfile =
        serde_json::from_str(include_str!("../profiles/generic/obd2_generic.json")).unwrap();
    let rpm = profile.signals.get_mut("rpm").unwrap();
    assert!(!rpm.enabled);
    let schema::SignalSource::Uds {service, ..} = &mut rpm.source else {panic!()};
    *service = "00".into();
    assert!(policy::profile(&profile).is_err());
}

#[test]
fn rejects_ambiguous_selector_codes_even_in_disabled_signals() {
    let mut profile: schema::VehicleProfile =
        serde_json::from_str(include_str!("../profiles/generic/obd2_generic.json")).unwrap();
    let signal = profile.signals.get_mut("rpm").unwrap();
    signal.kind = schema::SignalKind::Selector;
    signal.decode = serde_json::from_str(
        r#"{
        "type":"selector","byte_index":0,"bit_mask":3,
        "positions":[{"id":"first","label":"1","value":1},
                     {"id":"second","label":"2","value":2}]
    }"#,
    )
    .unwrap();
    policy::profile(&profile).unwrap();
    for (id, value) in [("first", 2), ("second", 1), ("second", 4)] {
        let signal = profile.signals.get_mut("rpm").unwrap();
        let schema::SignalDecode::Selector { positions, .. } = &mut signal.decode else {
            panic!()
        };
        positions[1].id = id.into();
        positions[1].value = value;
        assert!(policy::profile(&profile).is_err());
    }
}
