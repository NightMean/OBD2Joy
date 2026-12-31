use crate::vehicle::policy;
use crate::vehicle::schema::{VehicleProfile, SUPPORTED_SCHEMA_VERSION};
use semver::Version;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::Path;
use std::time::Duration;

pub const DEFAULT_GITHUB_REPO: &str = "NightMean/OBD2Joy";
pub const DEFAULT_GITHUB_BRANCH: &str = "main";

#[derive(Debug, Clone, Deserialize)]
pub struct ProfileIndexManifest {
    pub manifest_version: u32,
    pub profiles: Vec<ProfileIndexEntry>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ProfileIndexEntry {
    pub id: String,
    pub path: String,
    pub schema_version: u32,
    pub min_app_version: String,
    #[serde(default)]
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ProfileSyncReport {
    pub synced_ids: Vec<String>,
    pub requires_app_update: Vec<String>,
    pub retained: usize,
}

pub fn is_profile_compatible(
    entry: &ProfileIndexEntry,
    current_app_version: &Version,
) -> Result<bool, String> {
    if entry.schema_version > SUPPORTED_SCHEMA_VERSION {
        return Ok(false);
    }
    let min_ver = Version::parse(&entry.min_app_version)
        .map_err(|e| format!("Invalid min_app_version '{}': {e}", entry.min_app_version))?;
    Ok(*current_app_version >= min_ver)
}

use crate::vehicle::loader::{ProfileLayer, ProfileRepository};
use std::collections::{BTreeMap, BTreeSet};
use std::io::Read;
use crate::storage::atomic_write;

const MAX_FILE: usize = 2 * 1024 * 1024;
const MAX_CATALOG: usize = 64 * 1024 * 1024;
const SNAPSHOT: &str = "vehicle-catalog.json";

#[derive(Default, Deserialize, Serialize)]
struct Snapshot {
    files: BTreeMap<String, String>,
    retained: BTreeSet<String>,
}

fn app_version() -> Version {
    Version::parse(env!("CARGO_PKG_VERSION")).expect("Cargo version")
}

fn compatible(profile: &VehicleProfile) -> Result<(), String> {
    policy::profile(profile)?;
    if Version::parse(&profile.min_app_version).map_err(|e| e.to_string())? > app_version() {
        return Err(format!(
            "This vehicle needs OBD2Joy {} or newer.",
            profile.min_app_version
        ));
    }
    Ok(())
}

fn saved(data: &Path) -> Result<Option<Snapshot>, String> {
    let path = data.join(SNAPSHOT);
    match fs::File::open(path) {
        Ok(file) => serde_json::from_reader(file.take(MAX_CATALOG as u64 + 1))
            .map(Some)
            .map_err(|_| {
                "Cannot read the saved vehicle catalog. The original files are unchanged.".into()
            }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

fn directory(
    path: &Path,
    layer: ProfileLayer,
    warnings: &mut Vec<String>,
) -> Result<ProfileRepository, String> {
    let mut repo = ProfileRepository::new();
    repo.load_files(path, layer, &mut |e| {
        warnings.push(e.to_string());
        Ok(())
    })
    .map_err(|e| e.to_string())?;
    Ok(repo)
}

// A broken override must not hide a working lower layer. Resolve after inserting
// the whole layer so children can precede their parents in directory order.
fn overlay(repo: &mut ProfileRepository, layer: ProfileRepository, warnings: &mut Vec<String>) {
    let previous = repo.clone();
    for (id, mut value) in layer.raw {
        match compatible(&value.profile) {
            Ok(()) => {
                if value.layer == ProfileLayer::User && previous.raw.contains_key(&id) {
                    value.overrides_catalog = true;
                }
                repo.raw.insert(id, value);
            }
            Err(e) => warnings.push(format!("{id}: {e}")),
        }
    }
    loop {
        let invalid: Vec<_> = repo
            .raw
            .keys()
            .filter_map(|id| repo.resolve(id).err().map(|e| (id.clone(), e)))
            .collect();
        if invalid.is_empty() {
            break;
        }
        // Revert overrides first: a lower-layer vehicle can fail only because of a replaced
        // parent, and a new vehicle can work again after its broken parent is reverted.
        let overridden = |id: &String| {
            let old = previous.raw.get(id)?;
            (repo.raw.get(id)?.layer != old.layer).then(|| (id.clone(), old.clone()))
        };
        let reverts: BTreeMap<_, _> = invalid
            .iter()
            .filter(|(id, _)| previous.raw.contains_key(id))
            .filter_map(|(id, _)| repo.lineage(id).iter().find_map(overridden))
            .collect();
        for (id, e) in &invalid {
            if reverts.contains_key(id) || reverts.is_empty() {
                warnings.push(e.to_string());
            }
            if reverts.is_empty() {
                repo.raw.remove(id);
            }
        }
        for (id, old) in reverts {
            if !invalid.iter().any(|(other, _)| *other == id) {
                warnings.push(format!("{id}: this replacement breaks another vehicle."));
            }
            repo.raw.insert(id, old);
        }
    }
}

/// Skip an entry that this app version no longer accepts, so the other vehicles stay available.
/// The entry stays in the snapshot for an update that can repair or read it.
fn from_snapshot(snapshot: &Snapshot, data: &Path, warnings: &mut Vec<String>) -> ProfileRepository {
    let mut repo = ProfileRepository::new();
    for (id, text) in &snapshot.files {
        let layer = if snapshot.retained.contains(id) {
            ProfileLayer::Retained
        } else {
            ProfileLayer::Synced
        };
        let mut entry = ProfileRepository::new();
        match entry.insert(text, layer, data.join(SNAPSHOT)) {
            Ok(()) if entry.raw.contains_key(id) => repo.raw.extend(entry.raw),
            Ok(()) => warnings.push(format!("{id}: unexpected vehicle ID in the saved catalog.")),
            Err(e) => warnings.push(format!("{id}: {e}")),
        }
    }
    repo
}

pub fn installed(
    bundled: &Path,
    data: &Path,
    warnings: &mut Vec<String>,
) -> Result<ProfileRepository, String> {
    let mut repo = ProfileRepository::new();
    overlay(
        &mut repo,
        directory(bundled, ProfileLayer::Bundled, warnings)?,
        warnings,
    );
    let synced = saved(data).unwrap_or_else(|e| {
        warnings.push(e);
        None
    });
    let layer = match synced {
        Some(snapshot) => from_snapshot(&snapshot, data, warnings),
        None => directory(
            &data.join("synced_profiles"),
            ProfileLayer::Synced,
            warnings,
        )?,
    };
    overlay(&mut repo, layer, warnings);
    overlay(
        &mut repo,
        directory(&data.join("user_profiles"), ProfileLayer::User, warnings)?,
        warnings,
    );
    Ok(repo)
}

pub fn save_local(
    bundled: &Path,
    data: &Path,
    mut profile: VehicleProfile,
) -> Result<String, String> {
    compatible(&profile)?;
    if profile.meta.status == crate::vehicle::schema::ProfileStatus::Verified {
        profile.meta.status = crate::vehicle::schema::ProfileStatus::Community;
    }
    let path = data
        .join("user_profiles")
        .join(format!("{}.json", profile.id));
    let body = serde_json::to_string_pretty(&profile).map_err(|e| e.to_string())?;
    if body.len() > MAX_FILE {
        return Err("Vehicle files must be at most 2 MiB.".into());
    }
    let mut repo = installed(bundled, data, &mut Vec::new())?;
    repo.insert(&body, ProfileLayer::User, path.clone())
        .map_err(|e| e.to_string())?;
    repo.resolve_all().map_err(|e| e.to_string())?;
    atomic_write(&path, body.as_bytes())?;
    Ok(body)
}

#[derive(Deserialize)]
struct ProfileIdOnly {
    id: String,
}

fn find_user_profile_files(user_dir: &Path, target_id: &str) -> Result<Vec<std::path::PathBuf>, String> {
    if !user_dir.exists() {
        return Ok(Vec::new());
    }
    let mut matched = Vec::new();
    let mut stack = vec![user_dir.to_path_buf()];
    while let Some(current) = stack.pop() {
        let entries = fs::read_dir(&current).map_err(|e| e.to_string())?;
        for entry in entries {
            let path = entry.map_err(|e| e.to_string())?.path();
            if path.is_dir() {
                if current == user_dir && path.file_name().and_then(|n| n.to_str()) == Some("schema") {
                    continue;
                }
                stack.push(path);
                continue;
            }
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            let file_name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if (current == user_dir && file_name == "index.json") || file_name.ends_with(".schema.json") {
                continue;
            }
            if let Ok(text) = fs::read_to_string(&path) {
                if let Ok(parsed) = serde_json::from_str::<ProfileIdOnly>(&text) {
                    if parsed.id == target_id {
                        matched.push(path);
                    }
                }
            }
        }
    }
    Ok(matched)
}

/// Remove a user-layer profile by ID. Returns `Ok(true)` if a catalog (bundled/synced/retained)
/// profile with the same ID is restored underneath, or `Ok(false)` if it was a standalone local profile.
pub fn remove_local(bundled: &Path, data: &Path, id: &str) -> Result<bool, String> {
    if !policy::profile_id(id) {
        return Err(format!("Invalid vehicle ID '{id}'."));
    }
    let user_dir = data.join("user_profiles");
    let matched = find_user_profile_files(&user_dir, id)?;
    if matched.is_empty() {
        return Err(format!("No local profile found for '{id}'."));
    }

    // Build the catalog layers without user profiles to see whether a catalog version sits underneath.
    let mut warnings = Vec::new();
    let mut catalog = ProfileRepository::new();
    overlay(
        &mut catalog,
        directory(bundled, ProfileLayer::Bundled, &mut warnings)?,
        &mut warnings,
    );
    let synced_layer = match saved(data).unwrap_or(None) {
        Some(snapshot) => from_snapshot(&snapshot, data, &mut warnings),
        None => directory(&data.join("synced_profiles"), ProfileLayer::Synced, &mut warnings)?,
    };
    overlay(&mut catalog, synced_layer, &mut warnings);
    let restored_catalog = catalog.raw.contains_key(id);

    // Ensure no other valid local profile becomes unresolvable after removing `id`.
    let current_user = directory(&user_dir, ProfileLayer::User, &mut Vec::new())?;
    let mut before = catalog.clone();
    before.raw.extend(current_user.raw.clone());
    let mut after = catalog;
    after
        .raw
        .extend(current_user.raw.clone().into_iter().filter(|(other, _)| other != id));
    for other_id in current_user.raw.keys().filter(|other| *other != id) {
        if before.resolve(other_id).is_err() {
            continue;
        }
        if let Err(err) = after.resolve(other_id) {
            return Err(format!(
                "Cannot remove '{id}' because local profile '{other_id}' depends on it ({err})."
            ));
        }
    }

    for path in &matched {
        fs::remove_file(path).map_err(|e| format!("Failed to remove local profile '{id}': {e}"))?;
        // Clean up empty nested vendor folders under user_profiles/.
        let mut parent = path.parent();
        while let Some(dir) = parent {
            if dir == user_dir {
                break;
            }
            if fs::remove_dir(dir).is_err() {
                break;
            }
            parent = dir.parent();
        }
    }

    Ok(restored_catalog)
}

fn digest(text: &str) -> String {
    hex::encode(Sha256::digest(text.as_bytes()))
}

fn update(
    bundled: &Path,
    data: &Path,
    manifest: ProfileIndexManifest,
    mut fetch: impl FnMut(&str) -> Result<String, String>,
) -> Result<ProfileSyncReport, String> {
    if manifest.manifest_version != 1 || manifest.profiles.is_empty() {
        return Err("Unsupported or empty catalog. Check for an app update.".into());
    }
    let mut warnings = Vec::new();
    let mut repo = directory(bundled, ProfileLayer::Bundled, &mut warnings)?;
    let mut snapshot = saved(data)?.unwrap_or_default();
    if snapshot.files.is_empty() {
        let legacy = directory(
            &data.join("synced_profiles"),
            ProfileLayer::Synced,
            &mut warnings,
        )?;
        repo.raw.extend(legacy.raw);
    }
    if !warnings.is_empty() {
        return Err(
            "Repair invalid bundled or previously synced profiles before updating. See Logs."
                .into(),
        );
    }
    for (id, lp) in &repo.raw {
        if !snapshot.files.contains_key(id) {
            let text = fs::read_to_string(&lp.source_path).map_err(|e| e.to_string())?;
            snapshot
                .files
                .insert(id.clone(), text.replace("\r\n", "\n"));
        }
    }
    // An entry that this app no longer accepts can be repaired by the update. The result is
    // validated before it is saved.
    let before = from_snapshot(&snapshot, data, &mut Vec::new());
    let mut report = ProfileSyncReport {
        synced_ids: Vec::new(),
        requires_app_update: Vec::new(),
        retained: 0,
    };
    let mut listed = BTreeSet::new();
    let mut total = 0usize;
    for entry in manifest.profiles {
        if !policy::profile_id(&entry.id)
            || !listed.insert(entry.id.clone())
            || entry.path != format!("{}.json", entry.id)
        {
            return Err("Duplicate or invalid vehicle catalog entry.".into());
        }
        if !is_profile_compatible(&entry, &app_version())? {
            report.requires_app_update.push(entry.id);
            continue;
        }
        let text = match snapshot.files.get(&entry.id) {
            Some(text) if digest(text) == entry.sha256 => text.clone(),
            _ => {
                let text = fetch(&entry.path)?;
                if text.len() > MAX_FILE || digest(&text) != entry.sha256 {
                    return Err(format!(
                        "{} failed verification. Retry the update.",
                        entry.id
                    ));
                }
                report.synced_ids.push(entry.id.clone());
                text
            }
        };
        total += text.len();
        if total > MAX_CATALOG {
            return Err("Vehicle catalog exceeds the size limit.".into());
        }
        let p: VehicleProfile = serde_json::from_str(&text).map_err(|e| e.to_string())?;
        if p.id != entry.id
            || p.schema_version != entry.schema_version
            || p.min_app_version != entry.min_app_version
        {
            return Err("Profile identity or version differs from catalog.".into());
        }
        compatible(&p)?;
        snapshot.files.insert(entry.id, text);
    }
    snapshot.retained = snapshot
        .files
        .keys()
        .filter(|id| !listed.contains(*id))
        .cloned()
        .collect();
    report.retained = snapshot.retained.len();
    // The catalog no longer checks a removed vehicle against its parent. Store it complete, so a
    // later change to the parent cannot alter the vehicle or make every update fail.
    for id in &snapshot.retained {
        if let Ok(mut profile) = before.resolve(id).map(|lp| lp.profile) {
            if profile.extends.take().is_none() {
                continue;
            }
            let text = serde_json::to_string(&profile).map_err(|e| e.to_string())?;
            snapshot.files.insert(id.clone(), text);
        }
    }
    let mut proposed = from_snapshot(&snapshot, data, &mut Vec::new());
    // A removed vehicle that no longer works cannot be repaired by the catalog. It must not block
    // the update of the others.
    let unusable: Vec<_> = snapshot
        .retained
        .iter()
        .filter(|id| proposed.resolve(id).is_err())
        .collect();
    for id in unusable {
        proposed.raw.remove(id);
    }
    proposed.resolve_all().map_err(|e| e.to_string())?;
    let current = installed(bundled, data, &mut warnings)?;
    proposed.raw.extend(
        current
            .raw
            .into_iter()
            .filter(|(_, lp)| lp.layer == ProfileLayer::User),
    );
    proposed.resolve_all().map_err(|e| e.to_string())?;
    let bytes = serde_json::to_vec(&snapshot).map_err(|e| e.to_string())?;
    if bytes.len() > MAX_CATALOG {
        return Err("Vehicle catalog exceeds the size limit.".into());
    }
    atomic_write(&data.join(SNAPSHOT), &bytes)?;
    Ok(report)
}

const NO_CONNECTION: &str = "The app could not reach GitHub. Check your internet connection and try again, or import a car from a file.";

/// With an HTTP status, GitHub answered. Then the internet connection is not the cause.
fn download_error(error: reqwest::Error) -> String {
    match error.status() {
        Some(status) => format!("GitHub did not send the car profiles. Try again later, or import a car from a file. ({status})"),
        None => NO_CONNECTION.into(),
    }
}

pub fn sync_profiles_from_github(bundled: &Path, data: &Path) -> Result<ProfileSyncReport, String> {
    let base = format!(
        "https://raw.githubusercontent.com/{DEFAULT_GITHUB_REPO}/{DEFAULT_GITHUB_BRANCH}/profiles"
    );
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent(format!("OBD2Joy/{}", app_version()))
        .build()
        .map_err(|e| e.to_string())?;
    let start = std::time::Instant::now();
    let fetch = |path: &str| {
        if start.elapsed() > Duration::from_secs(180) {
            return Err("Update timed out. Try again later.".to_owned());
        }
        let response=client.get(format!("{base}/{path}")).send().and_then(|r|r.error_for_status())
            .map_err(download_error)?;
        let mut text = String::new();
        response
            .take(MAX_FILE as u64 + 1)
            .read_to_string(&mut text)
            .map_err(|_| NO_CONNECTION.to_owned())?;
        if text.len() > MAX_FILE {
            return Err("Catalog download exceeds the size limit.".to_owned());
        }
        Ok(text)
    };
    let manifest = serde_json::from_str(&fetch("index.json")?)
        .map_err(|e| format!("The list of car profiles on GitHub is not readable. Try again later. ({e})"))?;
    update(bundled, data, manifest, fetch)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_update_is_incremental_retains_removed_ids_and_rolls_back() {
        let bundled = Path::new(env!("CARGO_MANIFEST_DIR")).join("../profiles");
        let data = std::env::temp_dir().join(format!(
            "obdjoy-sync-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&data).unwrap();
        let mut manifest: ProfileIndexManifest =
            serde_json::from_slice(&fs::read(bundled.join("index.json")).unwrap()).unwrap();
        let id = "vag/skoda_octavia_mk3";
        let mut child = manifest
            .profiles
            .iter()
            .find(|e| e.id == id)
            .unwrap()
            .clone();
        manifest.profiles.retain(|e| e.id != id);
        let no_download =
            |_: &str| -> Result<String, String> { panic!("unchanged file requested") };
        let result = update(&bundled, &data, manifest.clone(), no_download).unwrap();
        assert_eq!(result.retained, 1);
        let load = || {
            installed(&bundled, &data, &mut Vec::new())
                .unwrap()
                .resolve(id)
                .unwrap()
        };
        assert_eq!(load().layer, ProfileLayer::Retained);
        assert!(load().profile.extends.is_none());
        assert!(load().profile.signals.contains_key("steering_angle"));

        // A stored vehicle that this version rejects must not hide or block the others.
        let mut stored = saved(&data).unwrap().unwrap();
        let rejected = stored.files[id].replacen('{', "{\"unknown\":1,", 1).replace(id, "old/rejected");
        stored.files.insert("old/rejected".into(), rejected);
        stored.retained.insert("old/rejected".into());
        fs::write(data.join(SNAPSHOT), serde_json::to_vec(&stored).unwrap()).unwrap();
        assert_eq!(load().layer, ProfileLayer::Retained);
        update(&bundled, &data, manifest.clone(), no_download).unwrap();
        assert!(saved(&data).unwrap().unwrap().files.contains_key("old/rejected"));

        // The parent can lose an input that a tip of the removed vehicle explains.
        let base = manifest.profiles.iter_mut().find(|e| e.id == "vag/mqb_base").unwrap();
        let original_sha = base.sha256.clone();
        let base_body = fs::read_to_string(bundled.join(&base.path)).unwrap().replace("\r\n", "\n");
        let changed = base_body.replace("\"brake\": {", "\"brake_pressure\": {");
        assert_ne!(changed, base_body);
        base.sha256 = digest(&changed);
        update(&bundled, &data, manifest.clone(), |_| Ok(changed.clone())).unwrap();
        assert!(load().profile.signals.contains_key("brake"));
        let base = manifest.profiles.iter_mut().find(|e| e.id == "vag/mqb_base").unwrap();
        base.sha256 = original_sha;
        update(&bundled, &data, manifest.clone(), |_| Ok(base_body.clone())).unwrap();
        let before = fs::read(data.join(SNAPSHOT)).unwrap();
        let body = fs::read_to_string(bundled.join(&child.path))
            .unwrap()
            .replace("vag/mqb_base", "bad/missing");
        child.sha256 = digest(&body);
        manifest.profiles.push(child);
        assert!(update(&bundled, &data, manifest.clone(), |_| Err(
            "interrupted".into()
        ))
        .is_err());
        assert!(update(&bundled, &data, manifest.clone(), |_| Ok("changed".into())).is_err());
        assert!(update(&bundled, &data, manifest.clone(), |_| Ok(body.clone())).is_err());
        assert_eq!(fs::read(data.join(SNAPSHOT)).unwrap(), before);
        let body = body.replace("bad/missing", "vag/mqb_base") + " ";
        manifest.profiles.last_mut().unwrap().sha256 = digest(&body);
        assert_eq!(
            update(&bundled, &data, manifest.clone(), |_| Ok(body.clone()))
                .unwrap()
                .synced_ids,
            [id]
        );
        assert_eq!(load().layer, ProfileLayer::Synced);
        let mut local = load().profile;
        local.meta.model = "Local copy".into();
        save_local(&bundled, &data, local.clone()).unwrap();
        local.extends = Some(id.into());
        assert!(save_local(&bundled, &data, local).is_err());
        fs::write(data.join("user_profiles/broken.json"), "invalid").unwrap();
        update(&bundled, &data, manifest, no_download).unwrap();
        assert_eq!(load().profile.meta.model, "Local copy");
        assert_eq!(
            load().profile.meta.status,
            crate::vehicle::schema::ProfileStatus::Community
        );
        fs::remove_dir_all(data).unwrap();
    }

    #[test]
    fn incompatible_local_base_does_not_hide_other_local_vehicles() {
        let load = |text: &str| {
            let mut repo = ProfileRepository::new();
            repo.insert(text, ProfileLayer::Bundled, "test.json".into()).unwrap();
            repo.raw.pop_first().unwrap().1
        };
        let base = load(include_str!("../../../profiles/vag/mqb_base.json"));
        let mut child = load(include_str!("../../../profiles/vag/skoda_octavia_mk3.json"));
        child.profile.meta.tips = serde_json::from_str(r#"[{ "signal": "brake", "question": "Q", "answer": "A" }]"#).unwrap();
        let user = |mut value: crate::vehicle::loader::LoadedProfile, id: &str| {
            value.layer = ProfileLayer::User;
            value.profile.id = id.into();
            (id.to_string(), value)
        };

        let mut repo = ProfileRepository::new();
        repo.raw.insert(base.profile.id.clone(), base.clone());
        repo.raw.insert(child.profile.id.clone(), child.clone());

        // An older local copy of the base lacks an input that the catalog vehicle explains.
        let mut old_base = base.clone();
        old_base.profile.signals.remove("brake");
        let mut layer = ProfileRepository::new();
        layer.raw.extend([user(old_base, "vag/mqb_base"), user(base.clone(), "custom/other")]);
        // This local copy is broken. Its local child works with the catalog version.
        let mut broken = child.clone();
        broken.profile.extends = Some("custom/missing".into());
        let mut dependent = child.clone();
        dependent.profile.extends = Some("vag/skoda_octavia_mk3".into());
        layer.raw.extend([user(broken, "vag/skoda_octavia_mk3"), user(dependent, "custom/dependent")]);

        overlay(&mut repo, layer, &mut Vec::new());
        repo.resolve_all().unwrap();
        let layer_of = |id: &str| repo.raw.get(id).map(|lp| lp.layer);
        assert_eq!(layer_of("custom/other"), Some(ProfileLayer::User));
        assert_eq!(layer_of("custom/dependent"), Some(ProfileLayer::User));
        assert_eq!(layer_of("vag/mqb_base"), Some(ProfileLayer::Bundled));
        assert_eq!(layer_of("vag/skoda_octavia_mk3"), Some(ProfileLayer::Bundled));
    }

    #[test]
    fn gates_profiles_requiring_newer_app_or_schema() {
        let app_ver = Version::parse("0.1.0").unwrap();
        let ok_entry = ProfileIndexEntry {
            id: "vag/golf_mk7".to_string(),
            path: "vag/golf_mk7.json".to_string(),
            schema_version: 1,
            min_app_version: "0.1.0".to_string(),
            sha256: String::new(),
        };
        assert!(is_profile_compatible(&ok_entry, &app_ver).unwrap());

        let newer_app = ProfileIndexEntry {
            min_app_version: "0.2.0".to_string(),
            ..ok_entry.clone()
        };
        assert!(!is_profile_compatible(&newer_app, &app_ver).unwrap());

        let newer_schema = ProfileIndexEntry {
            schema_version: SUPPORTED_SCHEMA_VERSION + 1,
            ..ok_entry
        };
        assert!(!is_profile_compatible(&newer_schema, &app_ver).unwrap());
    }

    #[test]
    fn remove_local_restores_catalog_deletes_standalone_and_blocks_dependent_child() {
        let bundled = Path::new(env!("CARGO_MANIFEST_DIR")).join("../profiles");
        let data = std::env::temp_dir().join(format!(
            "obdjoy-remove-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&data).unwrap();

        let id = "vag/skoda_octavia_mk3";
        let repo = installed(&bundled, &data, &mut Vec::new()).unwrap();
        let original = repo.resolve(id).unwrap();
        assert_eq!(original.layer, ProfileLayer::Bundled);
        assert!(!original.overrides_catalog);

        // Saving a local override sets overrides_catalog = true.
        let mut overridden = original.profile.clone();
        overridden.meta.model = "Local Octavia Override".into();
        save_local(&bundled, &data, overridden).unwrap();
        let active = installed(&bundled, &data, &mut Vec::new())
            .unwrap()
            .resolve(id)
            .unwrap();
        assert_eq!(active.layer, ProfileLayer::User);
        assert!(active.overrides_catalog);
        assert_eq!(active.profile.meta.model, "Local Octavia Override");

        // Removing the override restores the catalog profile underneath.
        assert!(remove_local(&bundled, &data, id).unwrap());
        let restored = installed(&bundled, &data, &mut Vec::new())
            .unwrap()
            .resolve(id)
            .unwrap();
        assert_eq!(restored.layer, ProfileLayer::Bundled);
        assert!(!restored.overrides_catalog);
        assert_eq!(restored.profile.meta.model, original.profile.meta.model);

        // Removing a catalog-only profile or invalid ID fails cleanly.
        assert!(remove_local(&bundled, &data, id).is_err());
        assert!(remove_local(&bundled, &data, "../escape").is_err());

        // Standalone local base + dependent child: base cannot be removed while child depends on it.
        let mut custom_base = original.profile.clone();
        custom_base.id = "custom/test_base".into();
        custom_base.extends = None;
        save_local(&bundled, &data, custom_base).unwrap();

        let mut custom_child = original.profile.clone();
        custom_child.id = "custom/test_child".into();
        custom_child.extends = Some("custom/test_base".into());
        save_local(&bundled, &data, custom_child).unwrap();

        let loaded_base = installed(&bundled, &data, &mut Vec::new())
            .unwrap()
            .resolve("custom/test_base")
            .unwrap();
        assert!(!loaded_base.overrides_catalog);
        assert!(remove_local(&bundled, &data, "custom/test_base").is_err());

        // A local profile that was already unusable must not block removing other profiles.
        let mut orphan = original.profile.clone();
        orphan.id = "custom/orphan".into();
        orphan.extends = Some("custom/missing".into());
        fs::write(
            data.join("user_profiles/custom/orphan.json"),
            serde_json::to_string(&orphan).unwrap(),
        )
        .unwrap();

        // Removing child first succeeds (standalone -> Ok(false)), then removing base succeeds.
        assert!(!remove_local(&bundled, &data, "custom/test_child").unwrap());
        assert!(!remove_local(&bundled, &data, "custom/test_base").unwrap());
        let final_repo = installed(&bundled, &data, &mut Vec::new()).unwrap();
        assert!(!final_repo.raw.contains_key("custom/test_child"));
        assert!(!final_repo.raw.contains_key("custom/test_base"));

        fs::remove_dir_all(data).unwrap();
    }
}
