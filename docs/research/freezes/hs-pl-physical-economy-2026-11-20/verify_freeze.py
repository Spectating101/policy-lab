#!/usr/bin/env python3
"""Offline cross-repository freeze verifier; never modifies the frozen sources.

Usage:
  python verify_freeze.py --self-check
  python verify_freeze.py --hs /pinned/hs/worktree --pl /pinned/pl/worktree
  python verify_freeze.py --hs ... --pl ... --run-tests

This does not attest real physical calibration or authenticate Elexon's
operator account. It checks *recorded bytes* and reproduces local calculations.
"""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

HERE = Path(__file__).resolve().parent
SCHEMA = "policylab.cross_repository_research_freeze.v1"
ID = "HS-PL-PHYSICAL-ECONOMY-2026-11-20"
REQUIRED = (
    "Spectating101/hardware-splicer",
    "Spectating101/solarpunk-coin",
)


class FreezeInvalid(ValueError):
    """The locked evidence or meaning differs from the frozen baseline."""


def require(condition, message):
    if not condition:
        raise FreezeInvalid(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def strict_json(raw):
    def unique(pairs):
        obj = {}
        for key, value in pairs:
            if key in obj:
                raise FreezeInvalid("duplicate JSON field " + key)
            obj[key] = value
        return obj
    def no_special(value):
        raise FreezeInvalid("nonfinite JSON literal " + value)
    try:
        return json.loads(raw, object_pairs_hook=unique, parse_constant=no_special)
    except (ValueError, UnicodeDecodeError) as exc:
        if isinstance(exc, FreezeInvalid):
            raise
        raise FreezeInvalid("invalid JSON file") from exc


def sha(s):
    return isinstance(s, str) and bool(re.fullmatch("[0-9a-f]{64}", s))


def git_sha(s):
    return isinstance(s, str) and bool(re.fullmatch("[0-9a-f]{40}", s))


def load_baseline(path=HERE/"BASELINE.json"):
    try:
        m = strict_json(path.read_bytes())
    except OSError as exc:
        raise FreezeInvalid("baseline JSON absent") from exc
    require(isinstance(m, dict) and m.get("schema") == SCHEMA and m.get("freeze_id") == ID, "wrong freeze identity/schema")
    require(m.get("freeze_type") == "RESEARCH_REPRODUCIBILITY_SNAPSHOT_NOT_PRODUCT_RELEASE", "freeze wrongly promoted to production")
    require(m.get("merge_status") == "DRAFT_STACKS_UNMERGED", "draft consolidation misrepresented as merged")
    require(m.get("canonical_project_surface_unchanged") is True, "production-surface boundary changed")
    require(set(m.get("projects", {})) == {"hardware_splicer", "policy_lab"}, "wrong frozen project scope")
    hs = m["projects"]["hardware_splicer"]
    pl = m["projects"]["policy_lab"]
    require(hs.get("repo") == REQUIRED[0] and pl.get("repo") == REQUIRED[1], "repository identity changed")
    require(hs.get("research_pr") == 369 and pl.get("research_pr") == 187, "research PR identities changed")
    for name, p in (("HS", hs), ("PL", pl)):
        require(git_sha(p.get("commit")), f"{name} has no canonical pinned commit")
        require(p.get("tag_signed") is False, f"{name} tag falsely claimed signed")
        require(isinstance(p.get("tag"), str) and p["tag"].startswith("research-snapshot-20261120-"), "tag identity missing")
        paths = set()
        require(isinstance(p.get("file_hashes"), list) and p["file_hashes"], "file-hash list missing")
        for item in p["file_hashes"]:
            rel = item.get("path")
            require(isinstance(rel, str) and not Path(rel).is_absolute() and
                    ".." not in Path(rel).parts, "unsafe source-relative path")
            require(sha(item.get("sha256")), "malformed source SHA")
            require(rel not in paths, "duplicate pinned file identity")
            paths.add(rel)
    locked_h = hs.get("locked_findings", {})
    require(locked_h.get("g0") == "DIGITAL_MODEL_PASS_PHYSICAL_BUILD_HOLD", "wrong G0 physical gate")
    require(locked_h.get("g1") == "HOLD_NO_PHYSICAL_EVIDENCE" and
            locked_h.get("g2") == "HOLD_UNCALIBRATED_REFERENCE", "G1/G2 improperly promoted")
    require(locked_h.get("g3") == "SOFTWARE_FIXTURE_ONLY" and
            locked_h.get("g4") == "NOT_ASSESSED", "G3/G4 improperly promoted")
    for key in ("build_authorized", "power_on_authorized", "source_authenticity_established",
                "physical_calibration_established", "monetary_claim_authorized",
                "selected_load_physically_qualified"):
        require(locked_h.get(key) is False, "unjustified HS physical or monetary promotion: " + key)
    locked_p = pl.get("locked_findings", {})
    for key in ("actual_generator_revenue_measured", "hs_hardware_capture_performed",
                "economic_causality_demonstrated", "monetary_claim_authorized"):
        require(locked_p.get(key) is False, "unjustified PL physical or economic promotion: " + key)
    require(locked_p.get("hypothetical_index_price_proxy_only") is True, "financial proxy boundary erased")
    require(pl.get("test_runs", {}).get("settlement_periods") == 1490, "GB settlement coverage misrepresented")
    require(hs.get("test_runs", {}).get("cross_repository_fixture_pairs") == 183, "fixture sample count changed")
    return m


def git(repo, *args):
    try:
        p = subprocess.run(["git", "-C", str(repo), *args],
                           check=True, capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.SubprocessError) as exc:
        raise FreezeInvalid("pinned Git object unavailable " + str(repo)) from exc
    return p.stdout.strip()


def verify_repository(repo, spec):
    require(repo.is_dir(), f"missing exact checkout {repo}")
    require(git(repo, "rev-parse", "HEAD") == spec["commit"],
            "checkout differs from pinned original: " + spec["repo"])
    tag_target = git(repo, "rev-list", "-n1", "refs/tags/" + spec["tag"])
    require(tag_target == spec["commit"], "tag does not point at frozen original commit")
    outcomes = {}
    for item in spec["file_hashes"]:
        name = item["path"]
        try:
            binary = (repo / name).read_bytes()
        except OSError as exc:
            raise FreezeInvalid("pinned source file missing: " + name) from exc
        d = digest(binary)
        require(d == item["sha256"], "pinned SHA-256 mismatch: " + name)
        outcomes[name] = d
    return outcomes


def verify_hs_content(hs_dir, locked):
    source=hs_dir/"projects/witness-g0-g4"
    r=strict_json((source/"evidence/digital-gate-assessment.v1.json").read_bytes())
    found = {key:r["gates"][key]["status"] for key in ("G0","G1","G2","G3","G4")}
    for key in found:
        require(found[key] == locked["locked_findings"][key.lower()], "HS gate drift: " + key)
    require(r["build_authorized"] is False and r["power_on_authorized"] is False and
            r["policy_lab_financial_claim_authorized"] is False, "HS physical/economic authority forged")
    require(r["digital_candidate"] == locked["locked_findings"]["selected_digital_candidate"], "changed digital resistor")
    selected=next((c for c in r["candidates"] if c["id"] == r["digital_candidate"]), None)
    require(selected is not None and selected["digital_pass"] is True, "chosen G0 digital candidate failed")
    require(abs(selected["worst_normal_load_power_w"] -
                locked["locked_findings"]["modeled_worst_normal_load_w"]) < 1e-9,
            "witness load-power result changed")
    return {"digital_candidate": r["digital_candidate"], "gates":found, "build_authorized":False}


def verify_pl_content(pl_dir, locked):
    base=pl_dir/"research/pilots/gb-market-capture"
    report=strict_json((base/"observations/output-2026-10/assessment.json").read_bytes())
    findings=report["findings"]
    pairs = (
        ("time_average_apx_gbp_mwh", findings["flat_time_mean_gbp_per_mwh"]),
        ("wind_output_weighted_apx_gbp_mwh", findings["wind"]["observed_output_weighted_market_index_gbp_per_mwh"]),
        ("ccgt_output_weighted_apx_gbp_mwh", findings["ccgt"]["observed_output_weighted_market_index_gbp_per_mwh"]),
        ("wind_difference_from_flat_pct", findings["wind"]["difference_from_flat_pct"]),
        ("ccgt_difference_from_flat_pct", findings["ccgt"]["difference_from_flat_pct"]),
    )
    for key, value in pairs:
        require(abs(locked["locked_findings"][key] - value) < 0.00001, "GB indexed metric drift: "+key)
    coverage=report["coverage"]
    require(coverage["price_liquid_matched_periods"] == 1490 and
            coverage["wind_observation_periods"] == 1490 and
            coverage["ccgt_observation_periods"] == 1490, "GB coverage changed")
    require(report["observation_status"] ==
            "EXTERNAL_GRID_OPERATOR_PUBLISHED_OPERATING_OUTTURN_AND_MARKET_INDEX",
            "GB source assurance improperly promoted")
    require(report["physical_capture_by_hardware_splicer"] == "NOT_PERFORMED" and
            report["financial_value_and_issuance_authorized"] is False, "GB observation promoted into physical/financial authority")
    return {"matched_intervals":1490, "wind_gbp_mwh":findings["wind"]["observed_output_weighted_market_index_gbp_per_mwh"],
            "gas_ccgt_gbp_mwh":findings["ccgt"]["observed_output_weighted_market_index_gbp_per_mwh"],
            "actual_generator_revenue":"NOT_ESTABLISHED"}


def test_command(repo, *args):
    cp=subprocess.run([sys.executable, *args], cwd=repo, capture_output=True,text=True,timeout=120)
    if cp.returncode:
        raise FreezeInvalid("focused test replay failed: " + " ".join(args) + "\n" + cp.stdout[-1200:] + cp.stderr[-1200:])
    return cp.stdout[-500:] + cp.stderr[-500:]


def verify_freeze(m, hs, pl, run_tests=False):
    hf=verify_repository(hs,m["projects"]["hardware_splicer"])
    pf=verify_repository(pl,m["projects"]["policy_lab"])
    h=verify_hs_content(hs,m["projects"]["hardware_splicer"])
    p=verify_pl_content(pl,m["projects"]["policy_lab"])
    if run_tests:
        test_command(hs, "-m", "unittest", "discover", "-s",
                     "projects/witness-g0-g4", "-p", "test_*.py", "-q")
        test_command(hs, "-m", "unittest", "discover", "-s",
                     "hardware/reference_designs/low_voltage_witness_fixture_v0",
                     "-p", "test_measurement_screen.py", "-q")
        test_command(pl, "-m", "unittest", "discover", "-s",
                     "research/pilots/gb-market-capture", "-p", "test_analyze.py", "-q")
        test_command(pl, "research/pilots/gb-market-capture/analyze.py",
                     "--verify", "research/pilots/gb-market-capture/observations/output-2026-10",
                     "--expect-source-manifest-sha256",
                     "2b0b73a487d6e48d100b03f7993c383745c65ffefcf78ccec83202b21c48751a")
        test_command(hs, "projects/witness-g0-g4/assessment.py", "--verify",
                     "projects/witness-g0-g4/evidence/digital-gate-assessment.v1.json")
    return {
        "schema":"policylab.cross_repository_research_freeze_verification.v1",
        "freeze_id":ID,
        "result":"EXACT_PINNED_RESEARCH_SOURCES_VERIFIED",
        "source_fingerprints_checked":len(hf)+len(pf),
        "executed_local_tests":run_tests,
        "hardware":h,
        "policy_lab":p,
        "physical_calibration":"NOT_ESTABLISHED",
        "actual_revenue":"NOT_ESTABLISHED",
        "merges":"NOT_PERFORMED",
    }


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline",type=Path,default=HERE/"BASELINE.json")
    parser.add_argument("--self-check",action="store_true",
                        help="Check lock schema / authority semantics only; not raw evidence")
    parser.add_argument("--hs",type=Path,help="Exact checkout of pinned Hardware Splicer commit")
    parser.add_argument("--pl",type=Path,help="Exact checkout of pinned Policy Lab Elexon commit")
    parser.add_argument("--run-tests",action="store_true")
    args=parser.parse_args()
    m=load_baseline(args.baseline)
    if args.self_check:
        require(not args.hs and not args.pl and not args.run_tests,"--self-check may not imply source verification")
        out={"freeze_id":ID,"schema_valid":True,"source_verification":"NOT_PERFORMED"}
    else:
        if not args.hs or not args.pl:
            parser.error("both --hs and --pl must be supplied to verify frozen source data")
        out=verify_freeze(m,args.hs.resolve(),args.pl.resolve(),run_tests=args.run_tests)
    print(json.dumps(out,indent=2))


if __name__=="__main__":
    try:
        main()
    except FreezeInvalid as exc:
        print("FREEZE_VERIFICATION_FAILED:", str(exc),file=sys.stderr)
        sys.exit(2)
