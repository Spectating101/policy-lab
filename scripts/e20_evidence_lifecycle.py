#!/usr/bin/env python3
"""E20 private local evidence lifecycle for E19 dossiers (Linux/POSIX, research only).

Explicit TTL with enforced access gate. Expiry deletion is on operator-invoked
'expire', not background. No secure-erase, backup purge, legal consent validation,
trusted clock, encryption, or externally authenticated custody is claimed.
"""
import argparse
import contextlib
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import uuid

ROOT = Path(__file__).resolve().parent.parent
ID = re.compile(r"^case-[0-9a-f]{24}$")
UTC = dt.timezone.utc
def now(): return dt.datetime.now(UTC)
def stamp(t): return t.isoformat(timespec="seconds")
def die(msg): raise RuntimeError("E20 lifecycle: "+msg)
def require(test,msg):
    if not test: die(msg)
def canonical(p): return Path(os.path.abspath(os.path.expanduser(str(p))))
def under(child,parent): return child == parent or parent in child.parents
def check_not_symlink(p):
    cur=canonical(p)
    for part in [cur,*cur.parents]:
        if part.exists() or part.is_symlink():
            require(not part.is_symlink(), "symlink path component refused")
def check_private_dir(p,owner=True):
    check_not_symlink(p)
    s=os.lstat(p)
    require(stat.S_ISDIR(s.st_mode), "expected directory")
    if owner: require(s.st_uid==os.getuid(),"directory not owned by current user")
    require((stat.S_IMODE(s.st_mode)&0o077)==0,
            "private directory has group/other permissions; reduce to 0700")
def check_private_file(p):
    check_not_symlink(p)
    s=os.lstat(p)
    require(stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid(),
            "unexpected file type or ownership")
    require((stat.S_IMODE(s.st_mode)&0o077)==0,
            "private metadata/file has group/other permissions")
def mkdir_private(p):
    os.mkdir(p,0o700)
    check_private_dir(p)
def write_json_atomic(p,data):
    # Exclusion/rename in operator-owned private directory. Replaced files
    # cannot be observed half-written; no claim of crash-durable fsync.
    tmp=p.with_name(".write-"+uuid.uuid4().hex)
    fd=os.open(tmp,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600)
    try:
        with os.fdopen(fd,"w") as f: json.dump(data,f,indent=2);f.write("\n")
        os.replace(tmp,p)
    finally:
        if tmp.exists(): tmp.unlink()
def load_state(w,ident):
    require(ID.fullmatch(ident) is not None,"invalid case ID")
    p=w/"state"/(ident+".json")
    check_private_file(p)
    x=json.loads(p.read_text())
    require(x.get("id")==ident and x.get("schema")=="policylab.e20.lifecycle.v1",
            "invalid state record")
    return x
def save_state(w,s):
    write_json_atomic(w/"state"/(s["id"]+".json"),s)
def log(w,ident,event,**fields):
    # Do not log source paths, meter names, timestamps of readings or quantities.
    allowed={"archive_mode","reason"}
    require(set(fields)<=allowed,"unsafe audit event fields")
    x={"at":stamp(now()),"case_id":ident,"event":event,**fields}
    path=w/"audit.jsonl"
    fd=os.open(path,os.O_WRONLY|os.O_APPEND|os.O_CREAT|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,"a") as f: f.write(json.dumps(x,sort_keys=True)+"\n")
def valid_workspace(w):
    w=canonical(w)
    check_private_dir(w)
    check_private_dir(w/"cases");check_private_dir(w/"state");check_private_dir(w/"exports")
    check_private_file(w/"audit.jsonl")
    # deny filesystem escapes through replaced child directory symlinks
    require(not under(w,ROOT/"frontend"/"public") and not under(w,ROOT/"docs") and
            (not under(w,ROOT) or under(w,ROOT/"dist"/"research")),
            "workspace must be outside repository or inside ignored dist/research")
    return w
@contextlib.contextmanager
def locked(w):
    w=valid_workspace(w)
    lockfile=w/".lifecycle.lock"
    check_private_file(lockfile)
    fd=os.open(lockfile,os.O_RDWR|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
    except BlockingIOError:
        os.close(fd)
        die("another lifecycle operation is running; refuse concurrent modification")
    try:
        # An abrupt kill between writing and renaming metadata can leave a
        # private atomic-write temp. Only sweep our exact generated file names.
        for candidate in (w/"state").iterdir():
            if re.fullmatch(r"\.write-[0-9a-f]{32}",candidate.name):
                check_private_file(candidate);candidate.unlink()
        yield w
    finally:
        fcntl.flock(fd,fcntl.LOCK_UN);os.close(fd)
def new_case_id(): return "case-"+uuid.uuid4().hex[:24]
def is_expired(s): return now()>=dt.datetime.fromisoformat(s["expires_at"])
def worker_alive(s):
    pid=s.get("worker_pid")
    if not pid:return False
    try: os.kill(pid,0);return True
    except ProcessLookupError:return False
    except PermissionError:return True
def assure_no_worker(s):
    require(not worker_alive(s),"worker process may still be operating; stop/await it before recovery")
def check_private_tree(root):
    check_private_dir(root)
    for base,dirs,files in os.walk(root,followlinks=False):
        for d in dirs:check_private_dir(Path(base)/d)
        for f in files:check_private_file(Path(base)/f)
def remove_owned_tree(root):
    # Restricts scope to known workspace-generated case/export trees.
    # Refuse symlinks rather than traversing or silently treating untrusted files as ours.
    if not root.exists() and not root.is_symlink():return
    check_not_symlink(root)
    for base,dirs,files in os.walk(root,followlinks=False):
        for d in dirs:
            p=Path(base)/d
            check_private_dir(p)
        for f in files:
            p=Path(base)/f
            check_private_file(p)
    shutil.rmtree(root)
def scrub(w,s,reason):
    require(s["status"] in {"ACTIVE","EXPIRED","FAILED","BUILDING","EXPORTING","PURGING"},
            "cannot purge state "+s["status"])
    assure_no_worker(s)
    s["status"]="PURGING";save_state(w,s)
    remove_owned_tree(w/"cases"/s["id"])
    remove_owned_tree(w/"exports"/s["id"])
    s["status"]="PURGED";s["worker_pid"]=None;s["pending_export"]=None
    s["manifest_sha256"]=None # do not retain a persistent source-derived fingerprint after purge
    s["purged_at"]=stamp(now())
    save_state(w,s);log(w,s["id"],"PURGED",reason=reason)
def validate_active(w,ident):
    s=load_state(w,ident)
    require(s["status"]=="ACTIVE","case is not ACTIVE; recovery or purge required")
    require(not is_expired(s),"retention expired; exports and verification blocked until purge")
    case=w/"cases"/ident
    check_private_tree(case)
    check_private_file(case/"manifest.json")
    return s,case
def run_child(w,s,cmd,timeout=150):
    p=subprocess.Popen(cmd,cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,
                       text=True,start_new_session=True)
    s["worker_pid"]=p.pid;save_state(w,s)
    try:
        stdout,stderr=p.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        p.kill();stdout,stderr=p.communicate()
        die("child process exceeded time budget; status requires recovery")
    finally:
        s["worker_pid"]=None;save_state(w,s)
    require(p.returncode==0,"underlying verifier/builder rejected operation: "+
            stderr.strip()[:350])
    return json.loads(stdout)
def check_pin(w,s,case):
    raw=(case/"manifest.json").read_bytes()
    got=hashlib.sha256(raw).hexdigest()
    require(got==s.get("manifest_sha256"),"dossier changed since creation")
    return got
def build(args):
    w=valid_workspace(args.workspace)
    require(1<=args.retention_hours<=720,"retention must be between 1 and 720 hours")
    require(args.acknowledge_authorized,"explicit input authorization declaration required")
    with locked(w):
        ident=new_case_id()
        while (w/"state"/(ident+".json")).exists():ident=new_case_id()
        expires=now()+dt.timedelta(hours=args.retention_hours)
        s={"schema":"policylab.e20.lifecycle.v1","id":ident,"status":"BUILDING",
           "created_at":stamp(now()),"expires_at":stamp(expires),"worker_pid":None,
           "pending_export":None,"manifest_sha256":None,"purged_at":None,
           "authorization":"SELF_DECLARED_NOT_EXTERNALLY_VERIFIED"}
        save_state(w,s);log(w,ident,"BUILD_STARTED")
        case=w/"cases"/ident
        try:
            data=run_child(w,s,[
                "node","scripts/e19_authorized_dossier.mjs","build",
                "--csv",args.csv,"--capacity-kw",str(args.capacity_kw),
                "--out",str(case),"--acknowledge-authorized"])
            raw=(case/"manifest.json").read_bytes()
            mh=hashlib.sha256(raw).hexdigest()
            require(mh==data["manifest_sha256"],"child's manifest identity changed")
            # core independent verifier, including E18 physical integrity
            run_child(w,s,["node","scripts/e19_authorized_dossier.mjs","verify",
                           "--dir",str(case),"--expect-manifest-sha256",mh])
            s["manifest_sha256"]=mh;s["status"]="ACTIVE";save_state(w,s)
            log(w,ident,"ACTIVE")
            return {"case_id":ident,"state":"ACTIVE","expires_at":s["expires_at"],
                    "manifest_sha256":mh,"authorization_externally_verified":False,
                    "source_private":True}
        except Exception:
            s["status"]="FAILED";save_state(w,s)
            log(w,ident,"FAILED",reason="BUILD_OR_VERIFICATION_FAILED")
            # Leave a failed marker for operator-controlled recovery; no blind retry.
            raise
def verify(args):
    with locked(args.workspace) as w:
        s,case=validate_active(w,args.case_id)
        mh=check_pin(w,s,case)
        result=run_child(w,s,["node","scripts/e19_authorized_dossier.mjs","verify",
                              "--dir",str(case),"--expect-manifest-sha256",mh])
        log(w,s["id"],"VERIFIED")
        return {"case_id":s["id"],"manifest_sha256":mh,"verified":result["verified"],
                "expiry":s["expires_at"],"custody_authenticated":False}
def export(args):
    with locked(args.workspace) as w:
        s,case=validate_active(w,args.case_id)
        check_pin(w,s,case)
        if args.mode=="full":
            require(args.confirm_private_source_disclosure,
                    "private FULL export requires --confirm-private-source-disclosure")
        else:
            require(not args.confirm_private_source_disclosure,
                    "full disclosure flag not valid for default summary")
        targetDir=w/"exports"/s["id"]
        if not targetDir.exists():mkdir_private(targetDir)
        check_private_dir(targetDir)
        nonce=uuid.uuid4().hex
        pending=".part-"+nonce+".zip"
        final=nonce+"-"+args.mode+".zip"
        s["status"]="EXPORTING";s["pending_export"]=pending;save_state(w,s)
        try:
            argv=["python3","scripts/e19_package_dossier.py",
                  "--dir",str(case),"--out",str(targetDir/pending),"--mode",args.mode]
            if args.mode=="full":argv.append("--confirm-private-source-disclosure")
            result=run_child(w,s,argv)
            check_private_file(targetDir/pending)
            require(not is_expired(s),"retention expired during export; recover pending artifact")
            require(not (targetDir/final).exists(),"output collision")
            os.replace(targetDir/pending,targetDir/final)
            require(hashlib.sha256((targetDir/final).read_bytes()).hexdigest()==result["sha256"],
                    "archive changed during transfer")
            s["status"]="ACTIVE";s["pending_export"]=None;save_state(w,s)
            log(w,s["id"],"EXPORTED",archive_mode=args.mode)
            return {"case_id":s["id"],"mode":args.mode,"out":str(targetDir/final),
                    "sha256":result["sha256"],"contains_source_readings":args.mode=="full",
                    "expiry":s["expires_at"],"permission_externally_verified":False}
        except Exception:
            # Status remains EXPORTING; recovery must clear pending artifact.
            log(w,s["id"],"EXPORT_FAILED")
            raise
def status(args):
    with locked(args.workspace) as w:
        s=load_state(w,args.case_id)
        return {"case_id":s["id"],"status":s["status"],"expires_at":s["expires_at"],
                "expired":is_expired(s),"manifest_sha256":s["manifest_sha256"],
                "raw_source_in_full_case":s["status"]!="PURGED",
                "operator_authorization":"SELF_DECLARED"}
def recover(args):
    with locked(args.workspace) as w:
        s=load_state(w,args.case_id)
        require(s["status"] in {"BUILDING","FAILED","EXPORTING","PURGING"},
                "case not in interrupted/failure status")
        assure_no_worker(s)
        if s["status"] in {"BUILDING","FAILED","PURGING"}:
            scrub(w,s,"INTERRUPTED_BUILD_OR_PURGE")
            return {"case_id":s["id"],"state":"PURGED","recovered":True}
        # Incomplete export can be discarded without discarding verified input.
        d=w/"exports"/s["id"]
        pending=s.get("pending_export")
        if pending:
            require(re.fullmatch(r"\.part-[0-9a-f]{32}\.zip",pending) is not None,
                    "unsafe interrupted export marker")
            part=d/pending
            if part.exists() or part.is_symlink():
                check_private_file(part);part.unlink()
            # A crash may occur after the atomic rename but BEFORE ACTIVE
            # state was recorded. Remove that uncommitted private ZIP too.
            nonce=pending[len(".part-"):-len(".zip")]
            for mode in ("summary","full"):
                uncommitted=d/(nonce+"-"+mode+".zip")
                if uncommitted.exists() or uncommitted.is_symlink():
                    check_private_file(uncommitted);uncommitted.unlink()
        s["pending_export"]=None;s["status"]="ACTIVE";save_state(w,s)
        log(w,s["id"],"EXPORT_RECOVERED")
        return {"case_id":s["id"],"state":"ACTIVE","recovered":True,
                "expiry":s["expires_at"]}
def purge(args):
    require(args.confirm_purge,"explicit --confirm-purge required")
    with locked(args.workspace) as w:
        s=load_state(w,args.case_id)
        require(s["status"]!="PURGED","case already purged")
        scrub(w,s,"OPERATOR_CONFIRMED_PURGE")
        return {"case_id":s["id"],"status":"PURGED","original_input_file_removed":False,
                "backups_and_snapshots_not_scrubbed":True}
def expire(args):
    with locked(args.workspace) as w:
        deleted=[]
        for p in sorted((w/"state").iterdir()):
            if p.suffix!=".json": continue
            require(re.fullmatch(r"case-[0-9a-f]{24}\.json",p.name) is not None,
                    "unexpected state file")
            s=load_state(w,p.stem)
            if s["status"]!="PURGED" and is_expired(s):
                scrub(w,s,"EXPIRED_RETAINED_DATA")
                deleted.append(s["id"])
        return {"purged_expired":deleted,"checked_at":stamp(now()),
                "scheduler_automatic":False,"secure_erasure_guaranteed":False}
def initialize(args):
    p=canonical(args.workspace)
    require(not p.exists() and not p.is_symlink(),"workspace already exists; never overwrite")
    check_not_symlink(p.parent)
    require(p.parent.is_dir(),"parent directory must exist")
    require(not under(p,ROOT/"frontend"/"public") and not under(p,ROOT/"docs") and
            (not under(p,ROOT) or under(p,ROOT/"dist"/"research")),
            "workspace must be outside repository or inside ignored dist/research, never tracked directories")
    os.mkdir(p,0o700)
    try:
        for name in ("cases","state","exports"):mkdir_private(p/name)
        for filename in (".lifecycle.lock","audit.jsonl"):
            fd=os.open(p/filename,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600)
            os.close(fd)
        valid_workspace(p)
        return {"workspace":str(p),"state":"READY","private_local_only":True}
    except Exception:
        shutil.rmtree(p);raise
def cli():
    parser=argparse.ArgumentParser(description=__doc__)
    subs=parser.add_subparsers(dest="action",required=True)
    for action in ("init","create","verify","export","status","recover","purge","expire"):
        a=subs.add_parser(action)
        a.add_argument("--workspace",required=True)
        if action in {"verify","export","status","recover","purge"}:
            a.add_argument("--case-id",required=True)
        if action=="create":
            a.add_argument("--csv",required=True)
            a.add_argument("--capacity-kw",required=True,type=float)
            a.add_argument("--retention-hours",required=True,type=int)
            a.add_argument("--acknowledge-authorized",action="store_true")
        if action=="export":
            a.add_argument("--mode",choices=["summary","full"],default="summary")
            a.add_argument("--confirm-private-source-disclosure",action="store_true")
        if action=="purge":a.add_argument("--confirm-purge",action="store_true")
    args=parser.parse_args()
    if args.action=="init":return initialize(args)
    return globals()[{"create":"build"}.get(args.action,args.action)](args)
if __name__=="__main__":
    os.umask(0o077)
    try: print(json.dumps(cli(),indent=2))
    except (ValueError,OSError,RuntimeError,subprocess.SubprocessError) as e:
        print("E20 lifecycle: "+str(e)[:550],file=sys.stderr)
        sys.exit(1)
