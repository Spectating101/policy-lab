#!/usr/bin/env python3
"""Replay a bounded HS↔PL investigation on SOFTWARE FIXTURES ONLY.

No physical instrument, CAD fabrication, DC power switch or design revision is used.
The after case changes encoded fixture values, not actual hardware behavior.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
CASES = ROOT / "docs/equipment-infrastructure/investigation-cases"
FIXTURE = ROOT / "docs/equipment-infrastructure/evidence/replay-20261119"
SCENARIOS = {
    "j2-near-limit": ("UNRESOLVED_NEAR_DECISION_BOUNDARY", True),
    "j2-clear-pass": ("CONDITIONALLY_UNDER_LIMIT", True),
    "j2-clear-overrun": ("CONDITIONALLY_OVER_LIMIT", True),
    "converter-efficiency-unsupported": ("INCOMPLETE_PHYSICAL_MEASUREMENT_BOUNDARY", False),
}


def digest(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def write_new(path: Path, value: object) -> None:
    with path.open("x", encoding="utf-8") as handle:
        json.dump(value, handle, indent=2, sort_keys=True, allow_nan=False)
        handle.write("\n")


def run(command: list[str], *, cwd: Path, env: dict[str, str] | None = None,
        expected_status: int = 0) -> dict[str, str | int]:
    result = subprocess.run(command, cwd=cwd, env=env, capture_output=True,
                            text=True, timeout=60)
    if result.returncode != expected_status:
        raise RuntimeError("Replay failed: " + " ".join(command[:4]) +
                           "\n" + result.stdout + "\n" + result.stderr)
    return {"exit_code": result.returncode, "stdout": result.stdout.strip()}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hs-root", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path, help="New replay directory")
    parser.add_argument("--node", default="node")
    args = parser.parse_args()

    hs_root, out = args.hs_root.resolve(), args.out.resolve()
    if not (hs_root / "src/hardware_splicer/experiment_feasibility.py").is_file():
        parser.error("HS worktree lacks experiment_feasibility.py")
    out.mkdir(parents=True, exist_ok=False)
    shutil.copytree(FIXTURE / "intake", out / "baseline-intake")
    shutil.copy2(FIXTURE / "station/station-design.json", out / "station-design.json")
    (out / "cases").mkdir()
    (out / "studies").mkdir()
    baseline = out / "baseline-intake"
    design = out / "station-design.json"
    hs_env = {**os.environ, "PYTHONPATH": str(hs_root / "src")}
    run_records = {}
    for scenario, (expected_decision, expected_coverage) in SCENARIOS.items():
        spec = out / "cases" / (scenario + ".json")
        shutil.copy2(CASES / (scenario + ".example.json"), spec)
        destination = out / "studies" / scenario
        pl_result = run([args.node, str(ROOT / "scripts/equipment/engineering_investigation.mjs"),
                         "--bundle", str(baseline), "--station-design", str(design),
                         "--case", str(spec), "--out", str(destination)], cwd=ROOT)
        hs_result = run([sys.executable, "-m", "hardware_splicer.experiment_feasibility",
                         "--order", str(destination / "hs-work-order.json"),
                         "--station-design", str(design),
                         "--out", str(destination / "hs-feasibility.json")],
                        cwd=hs_root, env=hs_env, expected_status=0 if expected_coverage else 2)
        assessment = json.loads((destination / "assessment.json").read_text())
        feasibility = json.loads((destination / "hs-feasibility.json").read_text())
        if assessment["decision"]["classification"] != expected_decision:
            raise AssertionError("unexpected PL conditional decision for " + scenario)
        if feasibility["designed_coverage_complete"] is not expected_coverage:
            raise AssertionError("unexpected HS coverage classification for " + scenario)
        if assessment["physical_claims"]["physical_decision_authorized"] or feasibility["energization_authorized"]:
            raise AssertionError("fixture promoted to physical authority")
        run_records[scenario] = {
            "pl_decision": expected_decision,
            "hs_status": feasibility["status"],
            "hs_exit_code": hs_result["exit_code"],
            "assessment_sha256": digest((destination / "assessment.json").read_bytes()),
            "order_sha256": digest((destination / "hs-work-order.json").read_bytes()),
            "feasibility_sha256": digest((destination / "hs-feasibility.json").read_bytes()),
        }

    # Only mutate TWO separately retained original fixture CSV byte streams.
    # Keep channel/time/shunt voltage and sampling unchanged; lower the encoded bus voltage.
    (out / "generated-inputs").mkdir()
    for role in ("primary", "reference"):
        original = (baseline / ("raw/" + role + ".csv")).read_bytes()
        assert original.count(b"23.925") == 183, "original fixture shape drift"
        modified = original.replace(b"23.925", b"21.5")
        (out / "generated-inputs" / (role + ".csv")).write_bytes(modified)
    write_new(out / "generated-inputs" / "fixture-transformation.json", {
        "kind": "TEST_FIXTURE_CHANGE", "hardware_used": False,
        "operation": "Replace 23.925 bus-voltage text with 21.5 in both independent fixture streams",
        "raw_source_sha256": {
            role: digest((baseline / ("raw/" + role + ".csv")).read_bytes())
            for role in ("primary", "reference")
        },
        "modified_source_sha256": {
            role: digest((out / "generated-inputs" / (role + ".csv")).read_bytes())
            for role in ("primary", "reference")
        },
    })
    run([args.node, str(ROOT / "scripts/equipment/dc_bench_capture.mjs"),
         "--primary", str(out / "generated-inputs/primary.csv"),
         "--reference", str(out / "generated-inputs/reference.csv"),
         "--config", str(baseline / "raw/station-config.json"),
         "--out", str(out / "after-intake")], cwd=ROOT)
    b_root = json.loads((baseline / "intake-receipt.json").read_text())["evidence_root_sha256"]
    a_root = json.loads((out / "after-intake/intake-receipt.json").read_text())["evidence_root_sha256"]
    write_new(out / "intervention.json", {
        "schema": "policylab.intervention_record.v1", "id": "software_fixture_lower_bus_voltage",
        "classification": "TEST_FIXTURE_CHANGE",
        "change_summary": "Only stored fixture VBUS values changed from 23.925 V to 21.5 V; no hardware modification.",
        "baseline_evidence_root_sha256": b_root, "after_evidence_root_sha256": a_root,
    })
    run([args.node, str(ROOT / "scripts/equipment/compare_investigations.mjs"),
         "--before", str(baseline), "--after", str(out / "after-intake"),
         "--station-design", str(design),
         "--case", str(out / "cases/j2-near-limit.json"),
         "--intervention", str(out / "intervention.json"),
         "--out", str(out / "comparison.json")], cwd=ROOT)
    comparison = json.loads((out / "comparison.json").read_text())
    assert comparison["conditional_change"] == "CONDITIONAL_ENERGY_REDUCTION"
    assert comparison["causal_effect_established"] is False
    assert comparison["physical_intervention_verified"] is False
    write_new(out / "verification.json", {
        "schema": "policylab.eng_investigation_replay.v1",
        "status": "PASS", "hardware_used": False, "physical_research_completed": False,
        "sources": {"hs_module": digest((hs_root / "src/hardware_splicer/experiment_feasibility.py").read_bytes()),
                    "pl_analysis": digest((ROOT / "scripts/equipment/engineering_investigation.mjs").read_bytes())},
        "scenarios": run_records, "baseline_evidence_root_sha256": b_root,
        "after_evidence_root_sha256": a_root,
        "comparison": comparison["conditional_change"],
        "constraints": ["Original upstream intake unmodified.",
                        "Hypothesis priors, costs and uncertainty are explicitly hypothetical.",
                        "There was no physical calibration, device change or independent operator reproduction.",
                        "Comparison is neither physical validation nor causal identification."],
    })
    print(json.dumps({"status": "PASS", "scenarios": len(run_records),
                      "comparison": comparison["conditional_change"],
                      "hardware_used": False, "output": str(out)}, indent=2))


if __name__ == "__main__":
    main()
