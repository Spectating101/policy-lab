"""Tests for verify_log.py against logs signed the way the firmware signs them.

    python -m pytest docs/witness-node/firmware/tools/test_verify_log.py
"""
import hashlib
import sys
from pathlib import Path

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

sys.path.insert(0, str(Path(__file__).parent))
import verify_log as V  # noqa: E402


def make_log(key, n=4, starts=None):
    """Mirror closeInterval(): body, then ',' + hex DER ECDSA over the body; chain by SHA-256 of the full line."""
    lines, prev = [V.HEADER], V.GENESIS
    for seq in range(n):
        start = starts[seq] if starts else f"2026-07-01T12:{5 * seq:02d}:00Z"
        body = (f"{seq},{start},5,300,0.123456,10.2880,18.512,1,42,0,1,0,{prev}")
        sig = key.sign(body.encode(), ec.ECDSA(hashes.SHA256())).hex()
        line = f"{body},{sig}"
        lines.append(line)
        prev = hashlib.sha256(line.encode()).hexdigest()
    return lines


@pytest.fixture
def key():
    return ec.generate_private_key(ec.SECP256R1())


def test_untouched_log_verifies(key):
    records, problems = V.verify(make_log(key), key.public_key())
    assert problems == [] and len(records) == 4


def test_edited_reading_breaks_signature_and_chain(key):
    lines = make_log(key)
    lines[2] = lines[2].replace(",0.123456,", ",0.999999,")
    _, problems = V.verify(lines, key.public_key())
    assert any("line 3: signature" in p for p in problems)
    assert any("line 4: prev_hash" in p for p in problems)


def test_dropped_record_is_detected(key):
    lines = make_log(key)
    del lines[2]
    _, problems = V.verify(lines, key.public_key())
    assert any("seq 2, expected 1" in p for p in problems)


def test_another_key_does_not_verify(key):
    other = ec.generate_private_key(ec.SECP256R1())
    _, problems = V.verify(make_log(other), key.public_key())
    assert len(problems) == 4


def test_screen_rows_use_interval_start_in_local_time(key):
    records, _ = V.verify(make_log(key, 1), key.public_key())
    row = next(V.to_screen_rows(records, "W1", 25.0, 121.5, 0.4, 8))
    assert row["timestamp"] == "2026-07-01T20:00:00+08:00" and row["kw"] == "0.123456"


def test_cli_writes_screen_csv_only_when_clean(key, tmp_path):
    log, pub, out = tmp_path / "w.csv", tmp_path / "k.pem", tmp_path / "s.csv"
    pub.write_bytes(key.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo))
    log.write_text("\n".join(make_log(key)) + "\n")
    args = [str(log), str(pub), "--lat", "25", "--lon", "121.5", "--capacity-kw", "0.4", "--utc-offset-hours", "8", "--out", str(out)]
    assert V.main(args) == 0 and len(out.read_text().splitlines()) == 5
    lines = log.read_text().splitlines()
    lines[1] = lines[1].replace(",10.2880,", ",11.2880,")
    log.write_text("\n".join(lines) + "\n")
    out.unlink()
    assert V.main(args) == 1 and not out.exists()


def test_reused_or_off_grid_interval_start_is_reported(key):
    starts = ["2026-07-01T12:00:00Z", "2026-07-01T12:05:00Z", "2026-07-01T12:05:00Z", "2026-07-01T12:12:00Z"]
    _, problems = V.verify(make_log(key, starts=starts), key.public_key())
    assert any("line 4: interval start" in p for p in problems)
    assert any("line 5: interval start" in p for p in problems)


def test_empty_log_fails(key):
    _, problems = V.verify([V.HEADER], key.public_key())
    assert problems == ["log has no records"]


def test_anchor_exposes_truncation_and_restart(key):
    lines = make_log(key)
    anchor = (3, hashlib.sha256(lines[4].encode()).hexdigest())
    assert V.verify(lines, key.public_key(), anchor)[1] == []
    _, problems = V.verify(lines[:4], key.public_key(), anchor)
    assert any("anchored record 3 is missing" in p for p in problems)
    _, problems = V.verify(make_log(key), key.public_key(), anchor)  # fresh chain, same key
    assert any("differs from the anchored one" in p for p in problems)
