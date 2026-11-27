#!/usr/bin/env python3
"""Replay the HS acquisition-to-PLRS-6 equipment connection without hardware.

Both streams are explicitly synthetic. The primary passes through HS's actual
register decoder and capture implementation; the reference is a separate
analytical fixture, not a DMM recording or independent physical evidence.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
import subprocess
import sys


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(path: Path, value: object) -> None:
    with path.open("x", encoding="utf-8") as stream:
        json.dump(value, stream, indent=2, sort_keys=True, allow_nan=False)
        stream.write("\n")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hs-root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True, help="New output directory")
    parser.add_argument("--node", default="node", help="Node executable for the existing intake")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[2]
    hs = args.hs_root.resolve()
    out = args.out.resolve()
    hs_files = [
        "src/hardware_splicer/dc_measurement_station.py",
        "src/hardware_splicer/dc_measurement_cli.py",
        "src/hardware_splicer/ina228_logger.py",
        "src/hardware_splicer/ina228_fixture.py",
    ]
    if any(not (hs / name).is_file() for name in hs_files):
        parser.error("HS checkout lacks the DC station acquisition implementation")
    request_path = root / "docs/equipment-infrastructure/equipment-requests.json"
    requests = json.loads(request_path.read_text())
    request = next(item for item in requests["requests"] if item["id"] == "plrs6-dc-measurement-station-v1")
    out.mkdir(parents=True, exist_ok=False)
    env = {**os.environ, "PYTHONPATH": str(hs / "src")}
    commands = []

    def run(command: list[str], *, cwd: Path, use_hs: bool = False) -> str:
        result = subprocess.run(command, cwd=cwd, env=env if use_hs else None,
                                text=True, capture_output=True, timeout=45)
        commands.append({"argv": command, "exit_code": result.returncode,
                         "stdout": result.stdout, "stderr": result.stderr})
        if result.returncode:
            write_json(out / "failed-run.json", {"capture_kind": "TEST_FIXTURE", "commands": commands})
            raise RuntimeError(f"Equipment replay failed: {result.stderr or result.stdout}")
        return result.stdout

    run([sys.executable, "-m", "hardware_splicer.dc_measurement_cli", "design", "--out", str(out / "station")],
        cwd=hs, use_hs=True)
    design = json.loads((out / "station/station-design.json").read_text())
    scope = request["scope"]
    assert design["spec"]["nominal_voltage_v"] == scope["nominal_voltage_v"]
    assert design["spec"]["maximum_power_w"] == scope["maximum_nominal_power_w"]
    assert design["spec"]["monitor_headroom_a"] >= scope["minimum_monitor_range_a"]
    assert design["design_checks_passed"] and design["physical_status"] == "UNBUILT_UNVERIFIED"
    run([sys.executable, "-m", "hardware_splicer.ina228_fixture", "--start-utc", "2026-11-18T23:59:59Z",
         "--samples", "183", "--out", str(out / "primary")], cwd=hs, use_hs=True)
    primary = json.loads((out / "primary/session.json").read_text())
    assert primary["status"] == "COMPLETE" and primary["capture_kind"] == "TEST_FIXTURE"

    # Separate analytical reference fixture. It does not read or copy primary samples.
    start = datetime(2026, 11, 18, 23, 59, 59, tzinfo=timezone.utc)
    with (out / "reference-fixture.csv").open("x", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow(["timestamp_utc", "voltage_v", "shunt_voltage_v"])
        for index in range(183):
            at = start + timedelta(seconds=index, microseconds=173000)
            writer.writerow([at.isoformat(timespec="microseconds").replace("+00:00", "Z"), "23.925", "0.05"])
    write_json(out / "reference-fixture-definition.json", {
        "capture_kind": "TEST_FIXTURE", "hardware_used": False,
        "method": "Analytical constant voltage and current fixture, independently written from the primary CSV",
        "voltage_v": 23.925, "current_a": 5, "reference_shunt_ohms": 0.01,
        "sample_period_seconds": 1, "timestamp_offset_microseconds": 173000,
        "physical_independence_established": False,
    })
    config = {
        "schema": "policylab.dc_bench_capture_config.v1", "capture_kind": "TEST_FIXTURE", "channel": "source_dc",
        "window": {"start_utc": "2026-11-19T00:00:00Z", "end_utc": "2026-11-19T00:03:00Z"},
        "maximum_sample_gap_seconds": 1.5,
        "primary": {"device_id": "FIXTURE_INA228_PRIMARY", "logger_id": "FIXTURE_HS_REGISTER_LOGGER"},
        "reference": {"device_id": "FIXTURE_DMM_REFERENCE", "logger_id": "FIXTURE_ANALYTICAL_REFERENCE",
                      "shunt_resistance_ohms": 0.01,
                      "voltage_current_pairing": "Analytical simultaneous bus/shunt voltage fixture; no physical DMM or acquisition used."},
        "environment": {"solar_panel_installed": False, "battery_installed": False, "utility_grid_connected": False},
    }
    write_json(out / "capture-config.json", config)
    conversion_stdout = run([args.node, str(root / "scripts/equipment/dc_bench_capture.mjs"),
        "--primary", str(out / "primary/samples.csv"), "--primary-sidecar", str(out / "primary/session.json"),
        "--primary-registers", str(out / "primary/registers.jsonl"),
        "--reference", str(out / "reference-fixture.csv"),
        "--config", str(out / "capture-config.json"), "--out", str(out / "intake")], cwd=root)
    converted = json.loads(conversion_stdout)
    receipt = json.loads((out / "intake/intake-receipt.json").read_text())
    expected_wh = 23.925 * 5 * 180 / 3600
    diagnostics = receipt["channel_diagnostics"]["source_dc"]
    assert receipt["capture_kind"] == "TEST_FIXTURE" and receipt["physical_ready"] is False
    assert receipt["spk_issuance_allowed"] is False and diagnostics["intervals"] == 3
    assert abs(diagnostics["primary_total_wh"] - expected_wh) < 1e-9
    assert abs(diagnostics["reference_total_wh"] - expected_wh) < 1e-9
    for relative in ("raw/primary.csv", "raw/reference.csv", "raw/primary-sidecar.json"):
        assert digest(out / "intake" / relative) == converted["original_source_sha256"][relative]
    pl_files = ["scripts/equipment/dc_bench_capture.mjs", "scripts/equipment/replay_hs_dc_station.py",
                "docs/equipment-infrastructure/equipment-requests.json", "scripts/energy_reference_v3/intake_core.mjs",
                "scripts/energy_reference_v3/intake.mjs", "docs/product/energy_reference_v3/FROZEN_PROTOCOL.json"]
    verification = {
        "schema": "policylab.hs_dc_station_replay.v1", "result": "PASS", "capture_kind": "TEST_FIXTURE",
        "hardware_used": False, "physical_equipment_verified": False,
        "request_id": request["id"], "primary_samples": primary["completed_samples"],
        "reference_samples": 183, "intervals": 3, "interval_seconds": 60,
        "expected_fixture_energy_wh": expected_wh, "diagnostics": diagnostics,
        "intake_decision": receipt["decision"], "evidence_root_sha256": receipt["evidence_root_sha256"],
        "source_sha256": {"hardware_splicer": {name: digest(hs / name) for name in hs_files},
                          "policy_lab": {name: digest(root / name) for name in pl_files}},
        "fixture_definition_sha256": {name: digest(out / name) for name in
                                      ("primary/fixture-definition.json", "reference-fixture-definition.json")},
        "python_version": sys.version.split()[0],
        "node_version": subprocess.check_output([args.node, "--version"], text=True).strip(),
        "limitations": ["Both inputs are software fixtures; no real instrument was used.",
                        "A decoder-to-intake replay does not validate electrical design, calibration, physical independence or clock accuracy."],
        "commands": commands,
    }
    write_json(out / "verification.json", verification)
    print(json.dumps({key: verification[key] for key in ("result", "capture_kind", "hardware_used", "intervals",
                      "expected_fixture_energy_wh", "intake_decision", "evidence_root_sha256")}, indent=2))


if __name__ == "__main__":
    main()
