use super::{policy, schema::{SignalSource, VehicleProfile}};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use thiserror::Error;

/// The name without its folder. The Logs page shows these errors, and the folder can contain the
/// name of the user.
fn file_name(path: &Path) -> std::borrow::Cow<'_, str> {
    path.file_name().unwrap_or_default().to_string_lossy()
}

#[derive(Debug, Error)]
pub enum ProfileError {
    #[error("I/O error reading profile {}: {source}", file_name(path))]
    Io {
        path: PathBuf,
        source: std::io::Error,
    },
    #[error("Invalid JSON in profile {}: {source}", file_name(path))]
    Json {
        path: PathBuf,
        source: serde_json::Error,
    },
    #[error("Invalid profile '{id}': {reason}")]
    Invalid { id: String, reason: String },
    #[error("Profile '{id}' extends unknown base profile '{parent}'")]
    MissingParent { id: String, parent: String },
    #[error("Inheritance cycle detected involving profile '{id}'")]
    InheritanceCycle { id: String },
}

/// Source layer for a loaded profile (higher layers override lower layers by `id`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum ProfileLayer {
    Bundled,
    Synced,
    Retained,
    User,
}

#[derive(Debug, Clone, serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LoadedProfile {
    pub profile: VehicleProfile,
    pub layer: ProfileLayer,
    pub source_path: PathBuf,
    pub overrides_catalog: bool,
}

/// Manages layered vehicle profile directories and resolves `extends` inheritance.
#[derive(Debug, Default, Clone)]
pub struct ProfileRepository {
    pub(crate) raw: BTreeMap<String, LoadedProfile>,
}

impl ProfileRepository {
    pub fn new() -> Self {
        Self::default()
    }

    /// Recursively load all `.json` vehicle profiles from `dir` into `layer`,
    /// skipping `index.json` and anything inside `schema/`.
    pub fn load_dir(&mut self, dir: &Path, layer: ProfileLayer) -> Result<usize, ProfileError> {
        self.load_files(dir, layer, &mut |err| Err(err))
    }

    pub fn load_files(
        &mut self,
        dir: &Path,
        layer: ProfileLayer,
        on_invalid: &mut impl FnMut(ProfileError) -> Result<(), ProfileError>,
    ) -> Result<usize, ProfileError> {
        if !dir.exists() {
            return Ok(0);
        }
        let mut count = 0;
        let mut stack = vec![dir.to_path_buf()];
        while let Some(current) = stack.pop() {
            let entries = fs::read_dir(&current).map_err(|source| ProfileError::Io {
                path: current.clone(),
                source,
            })?;
            for entry in entries {
                let entry = entry.map_err(|source| ProfileError::Io {
                    path: current.clone(),
                    source,
                })?;
                let path = entry.path();
                if path.is_dir() {
                    if current == dir && path.file_name().and_then(|n| n.to_str()) == Some("schema") {
                        continue;
                    }
                    stack.push(path);
                    continue;
                }
                if path.extension().and_then(|e| e.to_str()) != Some("json") {
                    continue;
                }
                let file_name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
                if (current == dir && file_name == "index.json") || file_name.ends_with(".schema.json") {
                    continue;
                }

                let result = fs::read_to_string(&path)
                    .map_err(|source| ProfileError::Io {
                        path: path.clone(),
                        source,
                    })
                    .and_then(|text| self.insert(&text, layer, path));
                if let Err(error) = result {
                    on_invalid(error)?;
                    continue;
                }
                count += 1;
            }
        }
        Ok(count)
    }

    pub fn insert(
        &mut self,
        text: &str,
        layer: ProfileLayer,
        path: PathBuf,
    ) -> Result<(), ProfileError> {
        let mut profile: VehicleProfile =
            serde_json::from_str(text).map_err(|source| ProfileError::Json {
                path: path.clone(),
                source,
            })?;
        policy::profile(&profile).map_err(|reason| ProfileError::Invalid {
            id: profile.id.clone(),
            reason,
        })?;
        if layer == ProfileLayer::User
            && profile.meta.status == super::schema::ProfileStatus::Verified
        {
            profile.meta.status = super::schema::ProfileStatus::Community;
        }
        self.raw.insert(
            profile.id.clone(),
            LoadedProfile {
                profile,
                layer,
                source_path: path,
                overrides_catalog: false,
            },
        );
        Ok(())
    }

    pub fn list_ids(&self) -> Vec<String> {
        self.raw.keys().cloned().collect()
    }

    pub fn resolve_all(&self) -> Result<Vec<LoadedProfile>, ProfileError> {
        let mut out = Vec::with_capacity(self.raw.len());
        for id in self.raw.keys() {
            out.push(self.resolve(id)?);
        }
        Ok(out)
    }

    /// The profile and its loaded ancestors, nearest first. Stops at a missing parent or a cycle.
    pub fn lineage(&self, id: &str) -> Vec<String> {
        let mut ids: Vec<String> = Vec::new();
        let mut next = self.raw.get(id);
        while let Some(loaded) = next {
            if ids.contains(&loaded.profile.id) {
                break;
            }
            ids.push(loaded.profile.id.clone());
            next = loaded.profile.extends.as_ref().and_then(|parent| self.raw.get(parent));
        }
        ids
    }

    /// Resolve a profile by ID, merging inherited transport & signals from any `extends` chain.
    pub fn resolve(&self, id: &str) -> Result<LoadedProfile, ProfileError> {
        let mut visited = HashSet::new();
        self.resolve_inner(id, &mut visited)
    }

    fn resolve_inner(
        &self,
        id: &str,
        visited: &mut HashSet<String>,
    ) -> Result<LoadedProfile, ProfileError> {
        if visited.len() >= 32 {
            return Err(ProfileError::Invalid {
                id: id.into(),
                reason: "Profile inheritance exceeds 32 levels.".into(),
            });
        }
        if !visited.insert(id.to_string()) {
            return Err(ProfileError::InheritanceCycle { id: id.to_string() });
        }
        let child = self
            .raw
            .get(id)
            .ok_or_else(|| ProfileError::MissingParent {
                id: id.to_string(),
                parent: id.to_string(),
            })?;

        let Some(parent_id) = child.profile.extends.as_deref() else {
            let mut root = child.clone();
            root.profile.transport.get_or_insert_with(Default::default);
            return Ok(root);
        };

        let parent = self
            .resolve_inner(parent_id, visited)
            .map_err(|err| match err {
                ProfileError::MissingParent { .. } => ProfileError::MissingParent {
                    id: id.to_string(),
                    parent: parent_id.to_string(),
                },
                other => other,
            })?;

        let mut merged = child.profile.clone();
        if merged.transport.is_none() {
            merged.transport = parent.profile.transport;
        }

        if merged.combined_reads.is_none() {
            merged.combined_reads = parent.profile.combined_reads;
        }

        // Merge signals: parent signals first, child signals override or extend
        let mut signals = parent.profile.signals;
        for (sig_name, sig_def) in child.profile.signals.iter() {
            signals.insert(sig_name.clone(), sig_def.clone());
        }
        merged.signals = signals;
        for tip in &merged.meta.tips {
            if let Some(key) = &tip.signal {
                if !merged.signals.contains_key(key) {
                    return Err(ProfileError::Invalid {
                        id: id.into(),
                        reason: format!("Vehicle tip refers to missing input {key}"),
                    });
                }
            }
        }

        if let Some(name) = merged.combined_reads.iter().flat_map(|c| c.requests.iter().flatten())
            .find(|name| !merged.signals.contains_key(*name))
        {
            return Err(ProfileError::Invalid {
                id: id.into(),
                reason: format!("A combined read refers to missing input {name}"),
            });
        }

        for (name, signal) in &merged.signals {
            let SignalSource::Lamps { signals, .. } = &signal.source else { continue };
            if let Some(lamp) = signals.iter().find(|lamp| !merged.signals.contains_key(*lamp)) {
                return Err(ProfileError::Invalid {
                    id: id.into(),
                    reason: format!("{name} refers to missing input {lamp}"),
                });
            }
        }

        // Inherit ECU fingerprints if child did not specify any
        if merged.identification.ecu_fingerprints.is_empty() {
            merged.identification.ecu_fingerprints = parent.profile.identification.ecu_fingerprints;
        }
        if merged.identification.vin_wmi.is_empty() {
            merged.identification.vin_wmi = parent.profile.identification.vin_wmi;
        }

        policy::profile(&merged).map_err(|reason| ProfileError::Invalid {
            id: merged.id.clone(),
            reason,
        })?;
        Ok(LoadedProfile {
            profile: merged,
            layer: child.layer,
            source_path: child.source_path.clone(),
            overrides_catalog: child.overrides_catalog,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_repo_profiles_and_resolves_mqb_inheritance() {
        let profiles_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../profiles");
        let mut repo = ProfileRepository::new();
        let count = repo.load_dir(&profiles_dir, ProfileLayer::Bundled).unwrap();
        assert!(
            count >= 2,
            "expected at least 2 bundled profiles, got {count}"
        );

        let base = repo.raw.get_mut("vag/mqb_base").unwrap();
        base.profile
            .transport
            .as_mut()
            .unwrap()
            .low_priority_every_n = 13;
        let octavia = repo.resolve("vag/skoda_octavia_mk3").unwrap();
        assert_eq!(octavia.profile.transport.unwrap().low_priority_every_n, 13);
        let child = repo.raw.get_mut("vag/skoda_octavia_mk3").unwrap();
        child.profile.transport = Some(Default::default());
        let explicit = repo.resolve("vag/skoda_octavia_mk3").unwrap();
        assert_eq!(explicit.profile.transport.unwrap().low_priority_every_n, 5);
        assert_eq!(octavia.profile.meta.make, "Škoda");
        // Inherited from vag/mqb_base
        assert!(octavia.profile.signals.contains_key("steering_angle"));
        assert!(octavia.profile.signals.contains_key("accelerator"));
        assert!(octavia.profile.signals.contains_key("brake"));
        assert!(octavia.profile.signals.contains_key("rpm"));
        assert!(octavia.profile.signals.contains_key("vehicle_speed"));
    }

    #[test]
    fn rejects_unusable_inputs_after_transport_inheritance() {
        use super::super::schema::{SignalKind, TransportMode};
        let mut repo = ProfileRepository::new();
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../profiles");
        repo.load_dir(&dir, ProfileLayer::Bundled).unwrap();
        let id = "vag/skoda_octavia_mk3";
        let mut child = repo.raw[id].clone();
        child.profile.transport = None;
        // Isolate the synthetic pedal from the model's own diagnostic inputs.
        for signal in child.profile.signals.values_mut() {
            signal.enabled = false;
        }
        let mut pedal = repo.resolve(id).unwrap().profile.signals["accelerator"].clone();
        pedal.kind = SignalKind::Digital;
        child.profile.signals.insert("pedal".into(), pedal.clone());
        assert!(policy::profile(&child.profile).is_err());

        pedal.kind = SignalKind::Analog;
        pedal.source = SignalSource::PassiveCan { can_id: "123".into() };
        child.profile.signals.insert("pedal".into(), pedal);
        assert!(policy::profile(&child.profile).is_ok());
        repo.raw.insert(id.into(), child);
        assert!(repo.resolve(id).is_err());

        let base = &mut repo.raw.get_mut("vag/mqb_base").unwrap().profile;
        base.transport.as_mut().unwrap().mode = TransportMode::PassiveCan;
        for signal in base.signals.values_mut() {
            signal.enabled = false;
        }
        assert!(repo.resolve(id).is_ok());
    }

    #[test]
    fn skips_flattened_schema_json_in_bundled_resource_dir() {
        let tmp = std::env::temp_dir().join("obd2joy_test_flattened_profiles");
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let profiles_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../profiles");
        fs::copy(
            profiles_dir.join("schema/vehicle-profile.schema.json"),
            tmp.join("vehicle-profile.schema.json"),
        )
        .unwrap();
        fs::copy(
            profiles_dir.join("vag/mqb_base.json"),
            tmp.join("mqb_base.json"),
        )
        .unwrap();

        let mut repo = ProfileRepository::new();
        let count = repo.load_dir(&tmp, ProfileLayer::Bundled).unwrap();
        let _ = fs::remove_dir_all(&tmp);
        assert_eq!(count, 1);
    }
}
