use crate::transport::ObdTransport;
use crate::vehicle::decoder::decode_signal;
use crate::vehicle::loader::LoadedProfile;
use crate::vehicle::schema::{
    CanProtocol, ProfileStatus, SignalKind, SignalPriority, SignalSource, TransportConfig,
    VehicleProfile,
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

/// The VIN stays in the detection code. Nothing else needs it, and it identifies the owner.
#[derive(Debug, Clone, Serialize)]
pub struct DetectionReport {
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

    let mut active_29bit = false;
    let mut vin = transport.read_vin().map_err(|e| e.to_string())?;
    let has_29bit_profile = profiles.iter().any(|lp| {
        lp.profile
            .transport
            .as_ref()
            .and_then(|t| t.protocol.is_29bit())
            == Some(true)
    });
    if vin.is_none() && has_29bit_profile {
        transport
            .initialize(&TransportConfig {
                protocol: CanProtocol::Iso1576529bit500k,
                ..TransportConfig::default()
            })
            .map_err(|e| e.to_string())?;
        vin = transport.read_vin().map_err(|e| e.to_string())?;
        if vin.is_some() {
            active_29bit = true;
        } else {
            transport
                .initialize(&TransportConfig::default())
                .map_err(|e| e.to_string())?;
        }
    }

    const MAX_IDENTIFICATION_READS: usize = 12;
    const MAX_SIGNAL_READS: usize = 8;
    let mut candidates = Vec::new();
    let mut probes = BTreeMap::new();
    for lp in profiles {
        let p = &lp.profile;
        let ident = &p.identification;
        let wmi = vin
            .as_deref()
            .and_then(|v| v.get(..3))
            .filter(|code| ident.vin_wmi.iter().any(|w| w.eq_ignore_ascii_case(code)));
        let model = vin.as_ref().is_some_and(|v| {
            ident
                .vin_regex
                .iter()
                .any(|pattern| Regex::new(pattern).is_ok_and(|r| r.is_match(v)))
        });
        if p.meta.status != ProfileStatus::Generic && !model && wmi.is_none() {
            if vin.is_some() && (!ident.vin_wmi.is_empty() || !ident.vin_regex.is_empty()) {
                continue;
            }
            // Drafts without identification are available for manual preview only.
            if ident.ecu_fingerprints.is_empty() {
                continue;
            }
        }
        let mut reasons = Vec::new();
        let mut score = 0;
        if let Some(code) = wmi {
            score += 20;
            reasons.push(format!("VIN WMI '{code}' matches"));
        }
        if model {
            score += 50;
            reasons.push("Exact VIN model pattern match".to_string());
        }
        candidates.push((score, p, reasons));
        let mut seen = BTreeSet::new();
        for fp in &ident.ecu_fingerprints {
            if (fp.tx.trim().len() == 8) != active_29bit {
                continue;
            }
            let route = (
                fp.tx.to_ascii_uppercase(),
                fp.rx.to_ascii_uppercase(),
                fp.did.to_ascii_uppercase(),
            );
            if seen.insert(route.clone()) {
                let rank = probes.entry(route).or_insert((0, 0usize));
                rank.0 = rank.0.max(score);
                rank.1 += 1;
            }
        }
    }

    // Spend the fixed read budget on model matches, then widely shared checks.
    let mut unique_probes: Vec<_> = probes.into_iter().collect();
    unique_probes.sort_by_key(|(_, rank)| std::cmp::Reverse(*rank));
    let mut ecu_part_numbers: BTreeMap<String, String> = BTreeMap::new();
    for ((tx, rx, did), _) in unique_probes.into_iter().take(MAX_IDENTIFICATION_READS) {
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
    for (mut score, p, mut reasons) in candidates {
        let mut matched = BTreeSet::new();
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
                    && matched.insert(key)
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
                if !sig_def.enabled
                    || sig_def.priority != SignalPriority::High
                    || sig_def.kind != SignalKind::Analog
                {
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
                    if (tx.trim().len() == 8) != active_29bit {
                        continue;
                    }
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
        let mut profiles = repo.resolve_all().unwrap();
        for i in 0..250 {
            let mut other = repo.resolve("vag/mqb_base").unwrap();
            other.profile.id = format!("vag/variant_{i}");
            other.profile.identification.ecu_fingerprints.truncate(1);
            other.profile.identification.ecu_fingerprints[0].did = format!("{i:04X}");
            profiles.push(other);
        }

        let mut sim = SimulatorTransport::new();
        let report = detect_vehicle(&mut sim, &profiles).unwrap();

        assert!(!serde_json::to_string(&report).unwrap().contains("TMBJG7NE0F0000001"));
        assert_eq!(
            report.recommended_profile_id.as_deref(),
            Some("vag/skoda_octavia_mk3")
        );
        assert_eq!(report.matches[0].tier, MatchTier::Verified);
        assert!(report.ecu_part_numbers.contains_key("714:F187"));
        assert!(report
            .matches
            .iter()
            .any(|m| m.profile_id == "vag/mqb_base" && m.tier == MatchTier::CompatibleUnverified));
    }
}
