#!/usr/bin/env python3
"""Run a finite native HS → Policy Lab → HS design experiment, with saved receipts.

Requires the existing HS digital runtime and Node with node:sqlite. No model
credentials, HTTP server or physical device is used. --resume reopens retained
baseline projects and evidence; it never silently accepts changed input bytes.
"""
from __future__ import annotations

import argparse
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from uuid import NAMESPACE_URL, uuid5


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def read(path):
    return json.loads(path.read_bytes())


def put(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        if read(path) != value:
            raise ValueError(f"Retained record differs: {path}")
    else:
        path.write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + "\n")
    return path


def execute(command, *, allowed=(0,), timeout=120):
    done = subprocess.run(command, text=True, capture_output=True, timeout=timeout, check=False)
    if done.returncode not in allowed:
        raise RuntimeError(f"Command failed ({done.returncode}): {done.stderr[-3000:]} {done.stdout[-1000:]}")
    return done


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hs", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--resume", action="store_true")
    args = parser.parse_args()
    hs, root = args.hs.resolve(), args.out.resolve()
    if root.exists() and any(root.iterdir()) and not args.resume:
        raise ValueError("Output is not empty; choose a new directory or explicitly --resume.")
    root.mkdir(parents=True, exist_ok=True)
    sys.path.insert(0, str(hs / "src"))
    from hardware_splicer.digital_engine import DigitalStudyEngine
    from hardware_splicer import digital_project as digital
    from hardware_splicer.policy_layer import (EVIDENCE_SCHEMA, REVIEW_SCHEMA, FACT_UNITS,
        canonical_json_bytes, export_policy_evidence, validate_policy_evidence, validate_policy_feedback)
    from hardware_splicer.project_store import RevisionConflict

    application = Path(__file__).resolve().parent
    cli, reviewer = application / "run.mjs", application / "review.mjs"
    parity_code = ("import {pathToFileURL} from 'node:url'; const m=await import(pathToFileURL(process.argv[1]));"
                   "console.log(JSON.stringify({units:m.FACT_UNITS,evidence:m.EVIDENCE_SCHEMA,review:m.REVIEW_SCHEMA}));")
    parity = json.loads(execute(["node", "--input-type=module", "-e", parity_code, str(reviewer)]).stdout)
    if parity != {"units": FACT_UNITS, "evidence": EVIDENCE_SCHEMA, "review": REVIEW_SCHEMA}:
        raise ValueError("HS and Policy Lab schema/unit contracts differ; update the adapters together.")
    print(f"Contract parity passed: {len(FACT_UNITS)} explicit unit mappings.", flush=True)

    target = {"id": "work-runtime", "fact": "metric.work_runtime_lower_h", "operator": ">=", "value": 3, "unit": "h"}
    base = {"schema": "policylab.hardware_policy.v1", "id": "portable-runtime-3h", "version": "1.0.0",
            "scope": "digital_design", "enabled": True, "constraints": [target],
            "revision_requirements": {"minimum_work_runtime_h": 3.0}}
    policies = {"runtime-3h": base,
                "runtime-4h": {**base, "id": "portable-runtime-4h", "constraints": [{**target, "value": 4}],
                               "revision_requirements": {"minimum_work_runtime_h": 4.0}},
                "physical-operation": {**base, "id": "physical-operation", "scope": "physical_operation", "revision_requirements": {}},
                "higher-load-trial": {**base, "id": "portable-terminal-digital-v1",
                    "constraints": [target,
                        {"id": "source-margin", "fact": "metric.ordinary_source_margin_a", "operator": ">=", "value": .3, "unit": "A"},
                        {"id": "work-power", "fact": "metric.work_system_power_w", "operator": "<=", "value": 8, "unit": "W"}],
                    "revision_requirements": {"minimum_work_runtime_h": 3.0, "pi_work_current_a": 1.35}},
                "missing-measurement": {**base, "id": "missing-measurement", "revision_requirements": {},
                    "constraints": [{"id": "measured-energy", "fact": "metric.measured_energy_wh", "operator": ">=", "value": 1, "unit": "Wh"}]}}
    for name, policy in policies.items():
        put(root / "policies" / f"{name}.json", policy)
    records = read(root / "projects.json") if (root / "projects.json").exists() else []
    reviews = {}

    def review(record, policy_name, label, expected):
        evidence = Path(record["evidence"])
        out = root / "reviews" / label
        command = ["node", str(cli), "review", "--evidence", str(evidence), "--policy",
                   str(root / "policies" / f"{policy_name}.json"), "--sha256", record["sha256"],
                   "--project-id", record["project_id"], "--revision", str(record["revision"]),
                   "--out", str(out), "--job-id", label, "--workspace", str(root)]
        completed = execute(command, allowed=(0, 2))
        result = read(out / "review.json")
        if result["decision"] != expected or completed.returncode != (2 if expected == "BLOCKED" else 0):
            raise AssertionError(f"Unexpected {label} decision: {result['decision']}")
        verified = json.loads(execute(["node", str(cli), "verify", "--review", str(out / "review.json"),
                                      "--evidence", str(evidence)]).stdout)
        if verified.get("verified") is not True:
            raise AssertionError("Policy review did not replay.")
        put(out / "replay.json", verified)
        reviews[label] = {"decision": result["decision"], "review_sha256": sha((out / "review.json").read_bytes()),
                         "source_binding": result["source_binding"], "implementation_sha256": result["implementation_sha256"],
                         "target_results": result["target_results"], "unmet_constraints": result["unmet_constraints"], "replayed": True}
        print(f"{label}: {result['decision']} (replayed)", flush=True)
        return out / "review.json"

    with DigitalStudyEngine(project_root=root / "projects", job_db=root / "jobs.sqlite3") as engine:
        for case_id in ("fielddeck-7", "fielddeck-5"):
            record = next((r for r in records if r["case_id"] == case_id and r["revision"] == 1), None)
            if record is None:
                print(f"Building native baseline: {case_id}", flush=True)
                project = engine.create(case_id=case_id)["project"]
                packet = export_policy_evidence(engine, project["project_id"], 1)
                raw = canonical_json_bytes(packet)
                evidence = root / "evidence" / f"{case_id}-revision1.json"
                evidence.parent.mkdir(exist_ok=True)
                with evidence.open("xb") as handle:
                    handle.write(raw)
                record = {"case_id": case_id, "project_id": project["project_id"], "revision": 1,
                          "evidence": str(evidence), "sha256": sha(raw), "metrics": packet["study"]["summary"]["metrics"],
                          "requirements_met": packet["study"]["summary"]["requirements_met"]}
                records.append(record)
                (root / "projects.json").write_text(json.dumps(records, indent=2) + "\n")
            raw = Path(record["evidence"]).read_bytes()
            packet = validate_policy_evidence(json.loads(raw))
            actual = engine.study(record["project_id"], 1)
            if (sha(raw) != record["sha256"] or packet["project_id"] != record["project_id"]
                    or packet["revision"] != 1 or canonical_json_bytes(actual) != canonical_json_bytes(packet["study"])
                    or engine.audit(record["project_id"], 1)["ok"] is not True):
                raise ValueError("Resume evidence no longer matches its saved native project.")

        seven, five = [next(r for r in records if r["case_id"] == case and r["revision"] == 1)
                       for case in ("fielddeck-7", "fielddeck-5")]
        review(seven, "runtime-3h", "pilot-f7-runtime3", "BLOCKED")
        review(five, "runtime-3h", "pilot-f5-runtime3", "ADMIT_WITH_LIMIT")
        review(five, "runtime-4h", "pilot-f5-runtime4", "BLOCKED")
        review(five, "physical-operation", "pilot-f5-physical", "BLOCKED")
        review(five, "missing-measurement", "pilot-f5-missing", "BLOCKED")
        review_file = review(five, "higher-load-trial", "pilot-f5-load-r1", "ADMIT_WITH_LIMIT")
        original, review_bytes = Path(five["evidence"]).read_bytes(), review_file.read_bytes()
        proposal_path = root / "feedback" / "fielddeck5-higher-load-proposal.json"
        current = engine.projects.load(five["project_id"])["revision"]
        if current == 1:
            proposal = validate_policy_feedback(engine, original, review_bytes,
                                                replay_receipt_bytes=(review_file.parent / "replay.json").read_bytes())
            put(proposal_path, proposal)
            print("Executing one native higher-load digital revision from the validated proposal.", flush=True)
            result = engine.run_revision(five["project_id"], base_revision=1,
                requirements=proposal["resolved_requirements"], change_request="Policy Lab higher-load digital trial",
                request_id=str(uuid5(NAMESPACE_URL, "hs-policy-pilot:" + sha(original) + sha(review_bytes))))
            if result.get("ok") is not True:
                put(root / "revision-execution-error.json", result)
                raise RuntimeError("Native revision failed; inspect revision-execution-error.json.")
            put(root / "revision-execution.json", result)
        elif current == 2 and proposal_path.exists():
            proposal = read(proposal_path)
            if proposal.get("policy_review_sha256") != sha(review_bytes) or proposal.get("source_binding", {}).get("evidence_sha256") != sha(original):
                raise ValueError("Retained proposal no longer binds the verified review.")
        else:
            raise ValueError("Unexpected revision state; refusing another design execution.")
        _, _, source_seal = digital.validated_run(engine.projects, five["project_id"], 1)
        expected_requirements = digital.resolve_requirements(source_seal, requirements=read(review_file)["revision_requirements"])
        revised = engine.study(five["project_id"], 2)
        if revised["parent_revision"] != 1 or revised["summary"]["requirements"] != expected_requirements:
            raise ValueError("Saved successor is not the requested higher-load revision.")
        evidence2 = root / "evidence" / "fielddeck-5-revision2.json"
        if not evidence2.exists():
            evidence2.write_bytes(canonical_json_bytes(export_policy_evidence(engine, five["project_id"], 2)))
        packet2 = validate_policy_evidence(read(evidence2))
        if canonical_json_bytes(packet2["study"]) != canonical_json_bytes(revised):
            raise ValueError("Retained revision-2 evidence differs from the current saved study.")
        revision2 = {**five, "revision": 2, "evidence": str(evidence2), "sha256": sha(evidence2.read_bytes()),
                     "metrics": revised["summary"]["metrics"], "requirements_met": revised["summary"]["requirements_met"]}
        if revision2["requirements_met"] is not False or revision2["metrics"]["work_runtime_lower_h"] >= 3 or revision2["metrics"]["work_system_power_w"] <= 8:
            raise AssertionError("The declared higher-load experiment did not expose the expected design limits.")
        review(revision2, "higher-load-trial", "pilot-f5-load-r2", "BLOCKED")
        try:
            validate_policy_feedback(engine, original, review_bytes,
                                     replay_receipt_bytes=(review_file.parent / "replay.json").read_bytes())
        except RevisionConflict as exc:
            stale = {"rejected": True, "type": type(exc).__name__, "message": str(exc)}
        else:
            raise AssertionError("Stale revision-1 feedback was accepted after the native revision.")

    corrupt = deepcopy(json.loads(original))
    corrupt["study"]["summary"]["metrics"]["work_system_power_w"] = 0
    tamper_path = put(root / "negative-controls" / "tampered-evidence.json", corrupt)
    negative = {"stale_feedback": stale}
    for label, evidence, expected_hash in (("changed_evidence", tamper_path, five["sha256"]),
                                            ("wrong_expected_hash", Path(five["evidence"]), "0" * 64)):
        rejection = execute(["node", str(cli), "review", "--evidence", str(evidence), "--policy",
            str(root / "policies" / "runtime-3h.json"), "--sha256", expected_hash,
            "--out", str(root / "negative-controls" / label)], allowed=(1,))
        if "hash" not in rejection.stderr.lower() and "sha" not in rejection.stderr.lower():
            raise AssertionError("Negative control failed for an unrelated reason: " + rejection.stderr)
        negative[label] = {"rejected": True, "exit_code": rejection.returncode, "reason": rejection.stderr.strip()}
    summary = {"schema": "policylab.hardware_policy_pilot.v1", "contract_parity": {"passed": True, "unit_count": len(FACT_UNITS)},
               "baseline_projects": records, "higher_load_revision": revision2, "reviews": reviews, "negative_controls": negative,
               "proposal_sha256": sha(proposal_path.read_bytes()), "runner_sha256": sha(Path(__file__).read_bytes()),
               "hs_exporter_sha256": sha((hs / "src/hardware_splicer/policy_layer.py").read_bytes()),
               "consumer_sha256": sha(reviewer.read_bytes()), "physical_authority_granted": False,
               "scope": "Real saved registered CAD/calculation builds and one executed native numeric revision; all engineering performance remains modeled. No physical test or monetary claim."}
    put(root / "summary.json", summary)
    print(json.dumps({"ok": True, "summary": str(root / "summary.json"), "reviews_replayed": len(reviews),
                      "higher_load_runtime_h": revision2["metrics"]["work_runtime_lower_h"]}, indent=2))


if __name__ == "__main__":
    main()
