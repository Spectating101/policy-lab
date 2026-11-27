#!/usr/bin/env python3
"""E21 opt-in expiry runner, deployment preflight and timer templates.

Research/dev only; NOT a claim of verified disk encryption, installed scheduling,
signed custody, legal authorization, guaranteed erasure, or institutional readiness.
"""
import argparse
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import uuid

ROOT=Path(__file__).resolve().parent.parent
E20=ROOT/"scripts/e20_evidence_lifecycle.py"
UTC=dt.timezone.utc
def now(): return dt.datetime.now(UTC)
def ts(t): return t.isoformat(timespec="seconds")
def fail(msg): raise ValueError("E21 governance: "+msg)
def require(cond,msg):
    if not cond: fail(msg)
def safe_dir(w):
    # Delegate owner/perms/path guarantees to E20's canonical implementation;
    # always additionally refuse a symlinked directory component.
    sys.path.insert(0,str(ROOT/"scripts"))
    from e20_evidence_lifecycle import valid_workspace,check_private_file
    return valid_workspace(w)
def health_path(w):return w/".e21-cleanup-health.json"
def atomic_json(p,obj):
    tmp=p.with_name(".e21-write-"+uuid.uuid4().hex)
    fd=os.open(tmp,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600)
    try:
        with os.fdopen(fd,"w") as f:
            json.dump(obj,f,indent=2);f.write("\n")
        os.replace(tmp,p)
    finally:
        if tmp.exists():tmp.unlink()
def healthy(w,max_age_minutes=90):
    require(10<=max_age_minutes<=1440,"health window must be 10..1440 minutes")
    w=safe_dir(w)
    p=health_path(w)
    if not p.exists():
        return {"healthy":False,"reason":"NO_SUCCESSFUL_CLEANUP_RECORDED",
                "scheduler_installation_verified":False,"institutional_ready":False}
    from e20_evidence_lifecycle import check_private_file
    check_private_file(p)
    record=json.loads(p.read_text())
    require(record.get("schema")=="policylab.e21_cleanup_health.v1","bad health schema")
    completed=dt.datetime.fromisoformat(record["last_attempt_at"])
    require(completed.tzinfo is not None,"health timestamp must be timezone aware")
    seconds=(now()-completed).total_seconds()
    ok=record["result"]=="SUCCESS" and 0<=seconds<=max_age_minutes*60
    reason="HEALTHY_RECENT_CLEANUP" if ok else ("LAST_CLEANUP_FAILED" if record["result"]!="SUCCESS"
      else ("CLOCK_OR_RECORD_IN_FUTURE" if seconds<0 else "CLEANUP_OVERDUE"))
    return {"healthy":ok,"reason":reason,"last_attempt_at":record["last_attempt_at"],
        "last_purge_count":record.get("purged_case_count",0),
        "max_age_minutes":max_age_minutes,
        "scheduler_installation_verified":False,"institutional_ready":False}
def detect_mount_kind(w):
    # /proc/self/mountinfo reveals filesystem TYPE only, NOT encryption of
    # block devices, volumes, snapshots, network mounts or physical disks.
    try:
        mounts=[]
        for line in Path("/proc/self/mountinfo").read_text().splitlines():
            if " - " not in line:continue
            left,right=line.split(" - ",1)
            fields=left.split(); fs=right.split()[0]
            mount_point=fields[4].replace("\\040"," ")
            if str(w)==mount_point or str(w).startswith(mount_point.rstrip("/")+"/"):
                mounts.append((len(mount_point),fs))
        if mounts:
            fs=max(mounts)[1]
            remote=fs in {"nfs","nfs4","cifs","smb3","sshfs","fuse.sshfs","9p"}
            return {"filesystem_type":fs,"remote_filesystem_detected":remote}
    except OSError:pass
    return {"filesystem_type":"UNKNOWN","remote_filesystem_detected":None}
def preflight(w,institutional=False,max_age_minutes=90):
    w=safe_dir(w)
    mount=detect_mount_kind(w)
    h=healthy(w,max_age_minutes)
    repo_root=ROOT.resolve()
    # Strict local POSIX modes and per-user files: checked by E20.
    # A local workspace is research-safe, but SAME USER could bypass E20.
    checks={"owner_only_workspace":"PASS",
            "filesystem_location":mount["filesystem_type"],
            "remote_filesystem_detected":mount["remote_filesystem_detected"],
            "at_rest_encryption":"UNVERIFIED",
            "key_management":"NOT_CONFIGURED",
            "automated_scheduler_installed_and_enabled":"UNVERIFIED",
            "hourly_cleanup_recent_and_successful":"PASS" if h["healthy"] else "BLOCKED",
            "retention_backup_copy_inventory":"NOT_ESTABLISHED",
            "institutional_access_roles":"NOT_ESTABLISHED",
            "independent_custodian_authorization":"NOT_ESTABLISHED",
            "incident_and_remediation_ownership":"NOT_ESTABLISHED"}
    blockers=["Encryption and storage-key controls cannot be verified from file modes or mount type.",
              "Timer installation/enablement is not established by local unit templates.",
              "Backups and already distributed copies are outside workspace cleanup.",
              "No institution-approved custodian authorization, access roles or incident owner.",
              "E19 can be called directly outside the E20 lifecycle."]
    if not h["healthy"]:blockers.append("No recent successful E21 cleanup heartbeat.")
    if mount["remote_filesystem_detected"] is True:
        blockers.append("Remote filesystem in use; unsuitable as locally governed store without separate approval.")
    return {"schema":"policylab.e21_deployment_preflight.v1",
            "mode":"INSTITUTIONAL_REVIEW" if institutional else "LOCAL_RESEARCH",
            "private_workspace_checks_passed":True,
            "institutional_ready":False,
            "paid_service_approved":False,
            "cleanup_health":h,"checks":checks,"blocking_requirements":blockers,
            "no_scheduled_service_installed_by_this_tool":True}
def sweep(w):
    w=safe_dir(w)
    # Lock the ENTIRE health/run cycle, not only the E20 expire subprocess.
    # Do not let a second run overwrite a concurrent run's result.
    p_lock=w/".e21-runner.lock"
    from e20_evidence_lifecycle import check_private_file
    fd=os.open(p_lock,os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    try:
        check_private_file(p_lock)
        try: fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:fail("cleanup already running; cannot claim this run succeeded")
        for candidate in w.iterdir():
            if re.fullmatch(r"\.e21-write-[0-9a-f]{32}",candidate.name):
                check_private_file(candidate);candidate.unlink()
        result="FAILED";count=0
        try:
            p=subprocess.run([sys.executable,str(E20),"expire","--workspace",str(w)],
                cwd=ROOT,capture_output=True,text=True,timeout=120)
            if p.returncode!=0:fail("E20 expire returned failure; inspect local protected audit / workspace")
            output=json.loads(p.stdout)
            require(output.get("scheduler_automatic") is False,
                "underlying expiry semantics changed unexpectedly")
            count=len(output["purged_expired"])
            result="SUCCESS"
        except (OSError,subprocess.TimeoutExpired,ValueError,KeyError,json.JSONDecodeError):
            result="FAILED"
        # Only aggregate count, no source/case IDs, filenames or fingerprints.
        record={"schema":"policylab.e21_cleanup_health.v1",
          "last_attempt_at":ts(now()),"result":result,"purged_case_count":count}
        atomic_json(health_path(w),record)
        return {"cleanup_ok":result=="SUCCESS","purged_count":count,
           "health_recorded":True,"scheduler_installation_verified":False,
           "secure_erasure_guaranteed":False}
    finally:
        os.close(fd)
def unit_safe(s):
    return bool(re.fullmatch(r"/[a-zA-Z0-9_./-]+",str(s))) and ".." not in str(s).split("/")
def render_timer(w,dest):
    w=safe_dir(w)
    dest=Path(os.path.abspath(os.path.expanduser(str(dest))))
    require(dest.parent==w,"timer templates must be created inside managed private workspace")
    require(not dest.exists() and not dest.is_symlink(),"template destination must be new")
    require(unit_safe(w) and unit_safe(ROOT) and unit_safe(sys.executable),
      "systemd unit paths need simple ASCII directory names, no spaces or escapes")
    ident=hashlib.sha256(str(w).encode()).hexdigest()[:12]
    name="policy-lab-e21-expire-"+ident
    dest.mkdir(mode=0o700)
    service=f"""[Unit]
Description=Policy Lab research workspace expiry sweep ({ident})

[Service]
Type=oneshot
WorkingDirectory={ROOT}
ExecStart={sys.executable} {ROOT}/scripts/e21_deployment_governance.py sweep --workspace {w}
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths={w}
RestrictSUIDSGID=true

"""
    timer=f"""[Unit]
Description=Hourly Policy Lab research expiry sweep ({ident})

[Timer]
OnCalendar=hourly
Persistent=true
AccuracySec=1min
Unit={name}.service

[Install]
WantedBy=timers.target
"""
    files={name+".service":service,name+".timer":timer}
    for filename,content in files.items():
        p=dest/filename
        with os.fdopen(os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600),"w") as f:
            f.write(content)
    readme=dest/"INSTALL_REVIEW_ONLY.txt"
    instructions=f"""Review templates before manual opt-in; generator DOES NOT install or enable them.
Installed units run cleanup hourly only while user-systemd timer is operational.
Run on a suitably managed machine, arrange systemd lingering/boot policy separately.
Do NOT treat them as production retention compliance or encrypted data handling.

If you choose to opt in, inspect the units then run as the workspace owner:
  mkdir -p ~/.config/systemd/user
  cp {dest}/{name}.service ~/.config/systemd/user/
  cp {dest}/{name}.timer ~/.config/systemd/user/
  systemctl --user daemon-reload
  systemctl --user enable --now {name}.timer
  systemctl --user list-timers {name}.timer
  python3 {ROOT}/scripts/e21_deployment_governance.py health --workspace {w}

Check health from a separate monitoring process, alert on stale/failed runs.
The generator has NOT invoked systemctl, and the presence of these files
is NOT evidence the systemd timer is installed, enabled or running.
"""
    readme.write_text(instructions)
    os.chmod(readme,0o600)
    return {"templates_created":True,"units":sorted(files),
        "directory":str(dest),"enabled_or_installed":False,
        "interval":"hourly","requires_manual_opt_in":True}
def args():
    ap=argparse.ArgumentParser(description=__doc__)
    sub=ap.add_subparsers(dest="command",required=True)
    for name in ("preflight","render-timer","sweep","health"):
        p=sub.add_parser(name)
        p.add_argument("--workspace",required=True)
        if name=="preflight":
            p.add_argument("--institutional",action="store_true")
            p.add_argument("--max-age-minutes",type=int,default=90)
        if name=="health":p.add_argument("--max-age-minutes",type=int,default=90)
        if name=="render-timer":p.add_argument("--out",required=True)
    return ap.parse_args()
if __name__=="__main__":
    os.umask(0o077)
    try:
        a=args()
        if a.command=="preflight":result=preflight(a.workspace,a.institutional,a.max_age_minutes)
        elif a.command=="render-timer":result=render_timer(a.workspace,a.out)
        elif a.command=="sweep":result=sweep(a.workspace)
        else:result=healthy(a.workspace,a.max_age_minutes)
        print(json.dumps(result,indent=2))
        if ((a.command=="sweep" and not result["cleanup_ok"]) or
            (a.command=="health" and not result["healthy"]) or
            (a.command=="preflight" and a.institutional and not result["institutional_ready"])):
            sys.exit(2)
    except Exception as e:
        print("E21 governance: "+str(e)[:330],file=sys.stderr)
        sys.exit(1)
