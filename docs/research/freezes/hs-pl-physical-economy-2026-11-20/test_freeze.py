"""Bounded freeze-schema tests; cross-repository full verification runs locally on pinned checkouts."""
import copy
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from verify_freeze import FreezeInvalid, HERE, load_baseline, strict_json


class FreezeGuards(unittest.TestCase):
    def original(self):
        return json.loads((HERE/"BASELINE.json").read_text(encoding="utf-8"))

    def requires_rejection(self, mutate, message):
        with tempfile.TemporaryDirectory(prefix="hs-pl-freeze-mutated-") as tmp:
            source=self.original()
            mutate(source)
            file=Path(tmp)/"baseline.json"
            file.write_text(json.dumps(source),encoding="utf-8")
            with self.assertRaisesRegex(FreezeInvalid,message):
                load_baseline(file)

    def test_original_baseline_is_valid_and_evidence_scope_limited(self):
        m=load_baseline()
        self.assertEqual(m["freeze_id"],"HS-PL-PHYSICAL-ECONOMY-2026-11-20")
        self.assertEqual(m["merge_status"],"DRAFT_STACKS_UNMERGED")
        self.assertEqual(sum(len(v["file_hashes"]) for v in m["projects"].values()),9)
        self.assertFalse(m["projects"]["policy_lab"]["locked_findings"]["actual_generator_revenue_measured"])

    def test_self_check_does_not_claim_source_bytes_verified(self):
        process=subprocess.run([sys.executable,str(HERE/"verify_freeze.py"),"--self-check"],
                               capture_output=True,text=True,timeout=10)
        self.assertEqual(process.returncode,0,process.stderr)
        r=json.loads(process.stdout)
        self.assertEqual(r["source_verification"],"NOT_PERFORMED")

    def test_missing_cross_repo_flags_must_fail(self):
        p=subprocess.run([sys.executable,str(HERE/"verify_freeze.py"),"--hs",str(HERE)],
                         capture_output=True,text=True,timeout=10)
        self.assertNotEqual(p.returncode,0)
        self.assertIn("both --hs and --pl",p.stderr)

    def test_wrong_repo_commit_length_or_invalid_fingerprint(self):
        self.requires_rejection(lambda m:m["projects"]["hardware_splicer"].update(commit="0"*64),"canonical pinned commit")
        self.requires_rejection(lambda m:m["projects"]["policy_lab"]["file_hashes"][0].update(sha256="0"*40),"malformed source SHA")

    def test_source_paths_cannot_escape_checked_out_repository(self):
        self.requires_rejection(lambda m:m["projects"]["hardware_splicer"]["file_hashes"][0].update(path="../outside"),"unsafe source-relative path")

    def test_cannot_promote_hardware_build_or_economics(self):
        for field in ("build_authorized","source_authenticity_established","physical_calibration_established","monetary_claim_authorized"):
            with self.subTest(field=field):
                self.requires_rejection(lambda m:m["projects"]["hardware_splicer"]["locked_findings"].update({field:True}),"unjustified HS")
        self.requires_rejection(lambda m:m["projects"]["policy_lab"]["locked_findings"].update(actual_generator_revenue_measured=True),"unjustified PL")

    def test_no_hidden_redefinition_of_assurance_or_release_status(self):
        self.requires_rejection(lambda m:m.update(merge_status="MERGED"),"draft consolidation")
        self.requires_rejection(lambda m:m.update(canonical_project_surface_unchanged=False),"production-surface boundary")
        self.requires_rejection(lambda m:m["projects"]["hardware_splicer"]["locked_findings"].update(g1="PHYSICALLY_VERIFIED"),"G1/G2")
        self.requires_rejection(lambda m:m["projects"]["hardware_splicer"]["locked_findings"].update(g4="MONEY"),"G3/G4")

    def test_duplicates_and_nonfinite_json_rejected(self):
        with self.assertRaisesRegex(FreezeInvalid,"duplicate"):
            strict_json(b'{"x":1,"x":2}')
        with self.assertRaisesRegex(FreezeInvalid,"nonfinite"):
            strict_json(b'{"x":NaN}')

    def test_each_pinned_file_has_distinct_path(self):
        self.requires_rejection(
            lambda m:m["projects"]["policy_lab"]["file_hashes"][0].update(
                path=m["projects"]["policy_lab"]["file_hashes"][1]["path"]), "duplicate pinned file")

    def test_tag_does_not_masquerade_as_signed_production_release(self):
        self.requires_rejection(lambda m:m["projects"]["policy_lab"].update(tag_signed=True),"falsely claimed signed")
        self.requires_rejection(lambda m:m.update(freeze_type="SIGNED_PRODUCTION_RELEASE"),"promoted to production")


if __name__ == "__main__":
    unittest.main()
