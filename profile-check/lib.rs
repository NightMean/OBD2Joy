#![cfg(test)]
#![allow(dead_code)]

#[path = "../src-tauri/src/vehicle/decoder.rs"]
mod decoder;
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
        // An older app skips a newer parent. Its children must be skipped as well.
        let version = |id: &str| semver::Version::parse(&repo.raw[id].profile.min_app_version).unwrap();
        for ancestor in repo.lineage(&entry.id) {
            assert!(version(&entry.id) >= version(&ancestor),
                "{}: min_app_version must not be lower than in {ancestor}", entry.id);
        }
    }
    assert_eq!(ids.len(), count, "unlisted or duplicate profile file");
}

/// A car without these controls cannot be driven in a game. Local imports have no such limit, so
/// people can still test an incomplete profile.
#[test]
fn every_car_has_steering_accelerator_and_brake() {
    use schema::SignalKind::{Analog, Digital};
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../profiles");
    let mut repo = ProfileRepository::new();
    repo.load_dir(&dir, ProfileLayer::Bundled).unwrap();
    // Standard OBD-II has no steering or brake reading.
    for id in repo.raw.keys().filter(|id| *id != "generic/obd2_generic") {
        let signals = repo.resolve(id).unwrap().profile.signals;
        // Some cars report only a brake switch.
        for (name, kinds) in [("steering_angle", &[Analog][..]), ("accelerator", &[Analog]), ("brake", &[Analog, Digital])] {
            assert!(signals.get(name).is_some_and(|s| s.enabled && kinds.contains(&s.kind)),
                "{id}: {name} is missing, off or has the wrong kind. Every car needs steering_angle, accelerator and brake.");
        }
    }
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
fn rejects_misspelled_fields_and_unusable_identification() {
    let text = include_str!("../profiles/vag/skoda_octavia_mk3.json");
    let source: serde_json::Value = serde_json::from_str(text).unwrap();
    let accepted = |edit: &dyn Fn(&mut serde_json::Value)| {
        let mut value = source.clone();
        edit(&mut value);
        serde_json::from_value::<schema::VehicleProfile>(value)
            .is_ok_and(|p| policy::profile(&p).is_ok())
    };
    assert!(accepted(&|_| {}));
    let signal = source["signals"].as_object().unwrap().keys().next().unwrap().clone();
    // Ignoring a decoder field changes the reading.
    assert!(!accepted(&|p| p["signals"][&signal]["decode"]["active_lo"] = true.into()));
    assert!(!accepted(&|p| p["identification"]["vin_wmi"] = vec!["TM"].into()));
    assert!(!accepted(&|p| p["identification"]["vin_regex"] = vec!["^TMB(?=J)"].into()));
    assert!(!accepted(&|p| p["identification"]["ecu_fingerprints"] =
        serde_json::json!([{"tx": "712", "rx": "77C", "did": "F187", "prefix": ""}])));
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

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Sample {
    signal: String,
    bytes: Vec<u8>,
    expected: serde_json::Value,
}

#[test]
fn recorded_samples_match_the_resolved_profiles() {
    use decoder::{decode_signal, DecodedValue};
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut repo = ProfileRepository::new();
    repo.load_dir(&root.join("../profiles"), ProfileLayer::Bundled).unwrap();
    for brand in fs::read_dir(root.join("samples")).unwrap() {
        let brand = brand.unwrap().path();
        if !brand.is_dir() { continue; }
        for entry in fs::read_dir(&brand).unwrap() {
            let path = entry.unwrap().path();
            if path.extension().and_then(|s| s.to_str()) != Some("json") { continue; }
            let id = format!("{}/{}", brand.file_name().unwrap().to_str().unwrap(),
                path.file_stem().unwrap().to_str().unwrap());
            let profile = repo.resolve(&id).unwrap().profile;
            let samples: Vec<Sample> = serde_json::from_slice(&fs::read(&path).unwrap())
                .unwrap_or_else(|e| panic!("{id}: invalid sample file: {e}"));
            assert!(!samples.is_empty(), "{id}: empty sample file");
            for sample in samples {
                let key = sample.signal;
                let def = profile.signals.get(&key).unwrap_or_else(|| panic!("{id}: no input {key}"));
                let reading = decode_signal(&sample.bytes, &def.decode);
                let expected = sample.expected;
                let matches = match reading {
                    Some(DecodedValue::Analog(value)) => expected.as_f64().is_some_and(|v| (value - v).abs() < 1e-5),
                    Some(DecodedValue::Digital(value)) => expected.as_bool() == Some(value),
                    Some(DecodedValue::Selector(value)) => expected.as_u64() == Some(value.into()),
                    Some(DecodedValue::RotaryRaw(value)) => expected.as_u64() == Some(value.into()),
                    None => false,
                };
                assert!(matches, "{id} {key}: expected {expected}, got {reading:?}");
            }
        }
    }
}
