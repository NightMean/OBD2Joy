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
use std::io::{Read, Write};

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

pub fn atomic_write(path: &Path, body: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("Missing destination folder")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let tmp = path.with_extension(format!("{}.tmp", std::process::id()));
    let mut file = fs::File::create(&tmp).map_err(|e| e.to_string())?;
    file.write_all(body)
        .and_then(|_| file.sync_all())
        .map_err(|e| e.to_string())?;
    drop(file);
    fs::rename(tmp, path)
        .map_err(|e| format!("Could not save vehicle data. Check folder permissions. {e}"))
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
    for (id, value) in layer.raw {
        match compatible(&value.profile) {
            Ok(()) => {
                repo.raw.insert(id, value);
            }
            Err(e) => warnings.push(format!("{id}: {e}")),
        }
    }
    let mut restored = BTreeSet::new();
    loop {
        let invalid: Vec<_> = repo
            .raw
            .keys()
            .filter_map(|id| repo.resolve(id).err().map(|e| (id.clone(), e)))
            .collect();
        if invalid.is_empty() {
            break;
        }
        for (id, e) in invalid {
            warnings.push(e.to_string());
            if let Some(old) = previous.raw.get(&id) {
                if !restored.insert(id.clone()) {
                    *repo = previous;
                    return;
                }
                repo.raw.insert(id, old.clone());
            } else {
                repo.raw.remove(&id);
            }
        }
    }
}

fn from_snapshot(snapshot: &Snapshot, data: &Path) -> Result<ProfileRepository, String> {
    let mut repo = ProfileRepository::new();
    for (id, text) in &snapshot.files {
        let layer = if snapshot.retained.contains(id) {
            ProfileLayer::Retained
        } else {
            ProfileLayer::Synced
        };
        repo.insert(text, layer, data.join(SNAPSHOT))
            .map_err(|e| e.to_string())?;
        if !repo.raw.contains_key(id) {
            return Err("Unexpected vehicle ID in saved catalog.".into());
        }
    }
    Ok(repo)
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
    let synced = match saved(data)
        .and_then(|snapshot| snapshot.map(|s| from_snapshot(&s, data)).transpose())
    {
        Ok(value) => value,
        Err(e) => {
            warnings.push(e);
            None
        }
    };
    let layer = match synced {
        Some(repo) => repo,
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
    let mut proposed = from_snapshot(&snapshot, data)?;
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
            .map_err(|_|"Cannot reach the public vehicle catalog. Check your connection or import a JSON file.".to_owned())?;
        let mut text = String::new();
        response
            .take(MAX_FILE as u64 + 1)
            .read_to_string(&mut text)
            .map_err(|e| e.to_string())?;
        if text.len() > MAX_FILE {
            return Err("Catalog download exceeds the size limit.".to_owned());
        }
        Ok(text)
    };
    let manifest = serde_json::from_str(&fetch("index.json")?).map_err(|e| e.to_string())?;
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
}
