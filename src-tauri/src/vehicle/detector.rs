use crate::transport::ObdTransport;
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
/// and rank all available profiles into Verified / Compatible ("Close Enough") / Generic tiers.
pub fn detect_vehicle(
    transport: &mut dyn ObdTransport,
    profiles: &[LoadedProfile],
) -> Result<DetectionReport, String> {
    transport
        .initialize(&TransportConfig::default())
        .map_err(|e| e.to_string())?;

    let vin = transport.read_vin().ok().flatten();

    // Collect unique ECU fingerprint queries across all profiles
    let mut unique_probes: BTreeSet<(String, String, String)> = BTreeSet::new();
    for lp in profiles {
        for fp in &lp.profile.identification.ecu_fingerprints {
            unique_probes.insert((
                fp.tx.to_ascii_uppercase(),
                fp.rx.to_ascii_uppercase(),
                fp.did.to_ascii_uppercase(),
            ));
        }
    }

    let mut ecu_part_numbers: BTreeMap<String, String> = BTreeMap::new();
    for (tx, rx, did) in unique_probes {
        if let Ok(Some(bytes)) = transport.read_uds(&tx, &rx, "22", &did, 0) {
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
    for lp in profiles {
        let p = &lp.profile;
        let mut score = 0;
        let mut reasons = Vec::new();

        if let Some(ref v) = vin {
            if v.len() >= 3 {
                let wmi = &v[..3];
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
    for (idx, (score, p, mut reasons)) in scored.into_iter().enumerate() {
        // Live-probe the top 2 non-generic candidates (and generic fallback) to confirm real responses
        let should_probe = idx < 2 || p.meta.status == ProfileStatus::Generic;
        let mut live_probes = Vec::new();
        if should_probe {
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
                    let resp = transport
                        .read_uds(tx, rx, service, id, *expected_frames)
                        .ok()
                        .flatten();
                    live_probes.push(SignalProbeResult {
                        signal: sig_name.clone(),
                        responded: resp.is_some(),
                        sample_hex: resp.map(|b| hex::encode_upper(b)),
                    });
                }
            }
        }

        let probed_count = live_probes.len();
        let passed_count = live_probes.iter().filter(|r| r.responded).count();
        let all_core_passed = probed_count > 0 && passed_count == probed_count;

        let tier = if p.meta.status == ProfileStatus::Generic {
            MatchTier::GenericFallback
        } else if p.meta.status == ProfileStatus::Verified && score >= 50 && all_core_passed {
            reasons.push(format!("Live probe passed ({passed_count}/{probed_count} core signals)"));
            MatchTier::Verified
        } else if score > 0 || passed_count > 0 {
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
