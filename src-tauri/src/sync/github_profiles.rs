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
    pub sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProfileSyncReport {
    pub synced_ids: Vec<String>,
    pub requires_app_update: Vec<String>,
    pub errors: Vec<String>,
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

/// Download compatible vehicle profiles from GitHub into `target_dir`.
/// Profiles whose `min_app_version` or `schema_version` exceed the running app are skipped
/// and reported in `requires_app_update` so the user can update the app instead.
pub fn sync_profiles_from_github(
    repo: &str,
    branch: &str,
    target_dir: &Path,
    current_app_version_str: &str,
) -> Result<ProfileSyncReport, String> {
    let current_ver = Version::parse(current_app_version_str)
        .map_err(|e| format!("Invalid app version: {e}"))?;
    let base_url = format!("https://raw.githubusercontent.com/{repo}/{branch}/profiles");

    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent(format!("OBD2Joy/{current_app_version_str}"))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let index_url = format!("{base_url}/index.json");
    let manifest: ProfileIndexManifest = client
        .get(&index_url)
        .send()
        .map_err(|e| format!("Failed to reach GitHub ({index_url}): {e}"))?
        .error_for_status()
        .map_err(|e| format!("GitHub returned error for index.json: {e}"))?
        .json()
        .map_err(|e| format!("Invalid index.json manifest: {e}"))?;

    let mut report = ProfileSyncReport {
        synced_ids: Vec::new(),
        requires_app_update: Vec::new(),
        errors: Vec::new(),
    };

    for entry in manifest.profiles {
        match is_profile_compatible(&entry, &current_ver) {
            Ok(false) => {
                report.requires_app_update.push(format!(
                    "{} (requires app v{})",
                    entry.id, entry.min_app_version
                ));
                continue;
            }
            Err(e) => {
                report.errors.push(format!("{}: {e}", entry.id));
                continue;
            }
            Ok(true) => {}
        }

        // Prevent path traversal from remote manifest paths
        if !policy::profile_id(&entry.id) || entry.path != format!("{}.json", entry.id) {
            report
                .errors
                .push(format!("{}: rejected unsafe path '{}'", entry.id, entry.path));
            continue;
        }

        let url = format!("{base_url}/{}", entry.path);
        let body = match client
            .get(&url)
            .send()
            .and_then(|r| r.error_for_status())
            .and_then(|r| r.text())
        {
            Ok(t) => t,
            Err(e) => {
                report.errors.push(format!("{}: download failed ({e})", entry.id));
                continue;
            }
        };

        if let Some(expected_hash) = entry.sha256.as_deref() {
            let mut hasher = Sha256::new();
            hasher.update(body.as_bytes());
            let actual = hex::encode(hasher.finalize());
            if !actual.eq_ignore_ascii_case(expected_hash) {
                report
                    .errors
                    .push(format!("{}: SHA-256 mismatch", entry.id));
                continue;
            }
        }

        let validation = serde_json::from_str::<VehicleProfile>(&body)
            .map_err(|e| e.to_string())
            .and_then(|p| {
                if p.id != entry.id || p.schema_version != entry.schema_version
                    || p.min_app_version != entry.min_app_version {
                    return Err("Profile identity or version differs from manifest".into());
                }
                policy::profile(&p)
            });
        if let Err(e) = validation {
            report.errors.push(format!("{}: {e}", entry.id));
            continue;
        }

        let dest = target_dir.join(&entry.path);
        if let Some(parent) = dest.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let tmp = dest.with_extension("json.tmp");
        if let Err(e) = fs::write(&tmp, &body).and_then(|_| fs::rename(&tmp, &dest)) {
            report
                .errors
                .push(format!("{}: disk write failed ({e})", entry.id));
            continue;
        }

        report.synced_ids.push(entry.id);
    }

    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gates_profiles_requiring_newer_app_or_schema() {
        let app_ver = Version::parse("0.1.0").unwrap();
        let ok_entry = ProfileIndexEntry {
            id: "vag/golf_mk7".to_string(),
            path: "vag/golf_mk7.json".to_string(),
            schema_version: 1,
            min_app_version: "0.1.0".to_string(),
            sha256: None,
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
