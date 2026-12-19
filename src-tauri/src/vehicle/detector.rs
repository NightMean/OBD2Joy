use crate::transport::ObdTransport;
use crate::vehicle::decoder::decode_signal;
use crate::vehicle::loader::LoadedProfile;
use crate::vehicle::schema::{
    ProfileStatus, SignalPriority, SignalSource, TransportConfig, VehicleProfile,
};
use regex::Regex;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MatchTier {
    Verified,
    CompatibleUnverified,
    GenericFallback,
}

#[derive(Debug, Clone, Serialize)]
pub struct SignalProbeResult {
    pub signal: String,
    pub responded: bool,
    pub sample_hex: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProfileMatch {
    pub profile_id: String,
    pub make: String,
    pub model: String,
    pub platform: Option<String>,
    pub tier: MatchTier,
    pub score: i32,
    pub reasons: Vec<String>,
    pub live_probes: Vec<SignalProbeResult>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DetectionReport {
    pub vin: Option<String>,
    pub ecu_part_numbers: BTreeMap<String, String>,
    pub matches: Vec<ProfileMatch>,
    pub recommended_profile_id: Option<String>,
}

/// Probe the connected vehicle (VIN + ECU part numbers + live high-priority signals)
/// and rank the responders as verified, compatible or generic.
pub fn detect_vehicle(
    transport: &mut dyn ObdTransport,
    profiles: &[LoadedProfile],
) -> Result<DetectionReport, String> {
    transport
        .initialize(&TransportConfig::default())
        .map_err(|e| e.to_string())?;

    let vin = transport.read_vin().map_err(|e| e.to_string())?;

    // Eliminate unrelated models locally. With no VIN, keep identification bounded.
    let candidates: Vec<_> = profiles
        .iter()
        .filter(|lp| {
            let ident = &lp.profile.identification;
            let Some(v) = vin.as_deref() else {
                return true;
            };
            lp.profile.meta.status == ProfileStatus::Generic
                || (ident.vin_wmi.is_empty() && ident.vin_regex.is_empty())
                || ident
                    .vin_wmi
                    .iter()
                    .any(|w| v.get(..3).is_some_and(|s| s.eq_ignore_ascii_case(w)))
                || ident
                    .vin_regex
                    .iter()
                    .any(|p| Regex::new(p).is_ok_and(|r| r.is_match(v)))
        })
        .collect();
    const MAX_IDENTIFICATION_READS: usize = 12;
    const MAX_SIGNAL_READS: usize = 8;
    let mut unique_probes: BTreeSet<(String, String, String)> = BTreeSet::new();
    for lp in &candidates {
        for fp in &lp.profile.identification.ecu_fingerprints {
            unique_probes.insert((
                fp.tx.to_ascii_uppercase(),
                fp.rx.to_ascii_uppercase(),
                fp.did.to_ascii_uppercase(),
            ));
        }
    }

    let mut ecu_part_numbers: BTreeMap<String, String> = BTreeMap::new();
    for (tx, rx, did) in unique_probes.into_iter().take(MAX_IDENTIFICATION_READS) {
        if let Some(bytes) = transport
            .read_uds(&tx, &rx, "22", &did, 0)
            .map_err(|e| e.to_string())?
        {
            let ascii: String = bytes
                .iter()
                .copied()
                .filter(|b| b.is_ascii_graphic() || *b == b' ')
                .map(|b| b as char)
                .collect::<String>()
                .trim()
                .to_string();
            if !ascii.is_empty() {
                ecu_part_numbers.insert(format!("{tx}:{did}"), ascii);
            }
        }
    }

    let mut scored: Vec<(i32, &VehicleProfile, Vec<String>)> = Vec::new();
    for lp in candidates {
        let p = &lp.profile;
        let mut score = 0;
        let mut reasons = Vec::new();

        if let Some(ref v) = vin {
            if let Some(wmi) = v.get(..3) {
                if p.identification
                    .vin_wmi
                    .iter()
                    .any(|w| w.eq_ignore_ascii_case(wmi))
                {
                    score += 20;
                    reasons.push(format!("VIN WMI '{wmi}' matches"));
                }
            }
            for pat in &p.identification.vin_regex {
                if let Ok(re) = Regex::new(pat) {
                    if re.is_match(v) {
                        score += 50;
                        reasons.push("Exact VIN model pattern match".to_string());
                    }
                }
            }
        }

        for fp in &p.identification.ecu_fingerprints {
            let key = format!(
                "{}:{}",
                fp.tx.to_ascii_uppercase(),
                fp.did.to_ascii_uppercase()
            );
            if let Some(part) = ecu_part_numbers.get(&key) {
                if part
                    .to_ascii_uppercase()
                    .starts_with(&fp.prefix.to_ascii_uppercase())
                {
                    score += 30;
                    let label = fp.label.as_deref().unwrap_or(&fp.tx);
                    reasons.push(format!("ECU {label} matched ({part})"));
                }
            }
        }

        if p.meta.status == ProfileStatus::Generic {
            reasons.push("Universal OBD-II Mode 01 fallback".to_string());
        }

        scored.push((score, p, reasons));
    }

    scored.sort_by(|a, b| b.0.cmp(&a.0));

    let mut matches = Vec::new();
    let mut remaining = 2;
    let mut fallback_checked = false;
    for (score, p, mut reasons) in scored {
        if p.meta.status == ProfileStatus::Generic {
            if fallback_checked {
                continue;
            }
            fallback_checked = true;
        } else if remaining > 0 {
            remaining -= 1;
        } else {
            continue;
        }
        let mut live_probes = Vec::new();
        let mut truncated = false;
        {
            for (sig_name, sig_def) in &p.signals {
                if !sig_def.enabled || sig_def.priority != SignalPriority::High {
                    continue;
                }
                if let SignalSource::Uds {
                    tx,
                    rx,
                    service,
                    id,
                    expected_frames,
                } = &sig_def.source
                {
                    if live_probes.len() >= MAX_SIGNAL_READS {
                        truncated = true;
                        break;
                    }
                    let resp = transport
                        .read_uds(tx, rx, service, id, *expected_frames)
                        .map_err(|e| e.to_string())?;
                    live_probes.push(SignalProbeResult {
                        signal: sig_name.clone(),
                        responded: resp
                            .as_ref()
                            .and_then(|b| decode_signal(b, &sig_def.decode))
                            .is_some(),
                        sample_hex: resp.map(|b| hex::encode_upper(b)),
                    });
                }
            }
        }

        let probed_count = live_probes.len();
        let passed_count = live_probes.iter().filter(|r| r.responded).count();
        let all_core_passed = !truncated && probed_count > 0 && passed_count == probed_count;

        let tier = if p.meta.status == ProfileStatus::Generic {
            if passed_count == 0 {
                continue;
            }
            MatchTier::GenericFallback
        } else if p.meta.status == ProfileStatus::Verified && score >= 50 && all_core_passed {
            reasons.push(format!(
                "Live probe passed ({passed_count}/{probed_count} core signals)"
            ));
            MatchTier::Verified
        } else if passed_count > 0 {
            if probed_count > 0 {
                reasons.push(format!(
                    "Live probe partial/unverified ({passed_count}/{probed_count} core signals)"
                ));
            }
            MatchTier::CompatibleUnverified
        } else {
            continue;
        };

        matches.push(ProfileMatch {
            profile_id: p.id.clone(),
            make: p.meta.make.clone(),
            model: p.meta.model.clone(),
            platform: p.meta.platform.clone(),
            tier,
            score: score + (passed_count as i32 * 10),
            reasons,
            live_probes,
        });
    }

    matches.sort_by(|a, b| {
        tier_rank(a.tier)
            .cmp(&tier_rank(b.tier))
            .then_with(|| b.score.cmp(&a.score))
    });

    if matches.is_empty() && vin.is_none() && ecu_part_numbers.is_empty() {
        return Err("Adapter responded, but no vehicle data arrived. Check ignition and the OBD connection, then retry or select a vehicle manually.".into());
    }
    let recommended_profile_id = matches.first().map(|m| m.profile_id.clone());

    Ok(DetectionReport {
        vin,
        ecu_part_numbers,
        matches,
        recommended_profile_id,
    })
}

fn tier_rank(t: MatchTier) -> u8 {
    match t {
        MatchTier::Verified => 0,
        MatchTier::CompatibleUnverified => 1,
        MatchTier::GenericFallback => 2,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::transport::simulator::SimulatorTransport;
    use crate::vehicle::loader::{ProfileLayer, ProfileRepository};
    use std::path::Path;

    #[test]
    fn unrelated_models_and_silent_fallback_are_not_recommended() {
        let mut repo = ProfileRepository::new();
        repo.load_dir(
            &Path::new(env!("CARGO_MANIFEST_DIR")).join("../profiles"),
            ProfileLayer::Bundled,
        )
        .unwrap();
        let mut unrelated = repo.resolve("vag/skoda_octavia_mk3").unwrap();
        unrelated.profile.identification.vin_wmi = vec!["XYZ".into()];
        unrelated.profile.identification.vin_regex.clear();
        let mut fallback = repo.resolve("generic/obd2_generic").unwrap();
        fallback
            .profile
            .signals
            .get_mut("accelerator")
            .unwrap()
            .enabled = false;
        let mut profiles = vec![unrelated; 150];
        profiles.push(fallback);
        let report = detect_vehicle(&mut SimulatorTransport::new(), &profiles).unwrap();
        assert!(report.ecu_part_numbers.is_empty());
        assert!(report.recommended_profile_id.is_none());
    }

    #[test]
    fn simulator_detects_verified_skoda_octavia_and_compatible_mqb_base() {
        let profiles_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../profiles");
        let mut repo = ProfileRepository::new();
        repo.load_dir(&profiles_dir, ProfileLayer::Bundled).unwrap();
        let profiles = repo.resolve_all().unwrap();

        let mut sim = SimulatorTransport::new();
        let report = detect_vehicle(&mut sim, &profiles).unwrap();

        assert_eq!(report.vin.as_deref(), Some("TMBJG7NE0F0000001"));
        assert_eq!(
            report.recommended_profile_id.as_deref(),
            Some("vag/skoda_octavia_mk3")
        );
        assert_eq!(report.matches[0].tier, MatchTier::Verified);
        assert!(report
            .matches
            .iter()
            .any(|m| m.profile_id == "vag/mqb_base" && m.tier == MatchTier::CompatibleUnverified));
    }
}
