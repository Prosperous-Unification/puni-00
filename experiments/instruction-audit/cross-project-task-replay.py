"""Check the frozen ledger, task identity and grammar faults in isolated baseline sources."""
import argparse
import csv
import gzip
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile

BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
CHANGE = "cross-project-dependencies"
CHANGE_DIR = "openspec/changes/" + CHANGE
TASK = CHANGE_DIR + "/tasks.md"
DOMAIN = "libs/wbs/domain/domain/src/"
CLI = REPO / "node_modules/@fission-ai/openspec/bin/openspec.js"
FAULTS = [
    ("value.length > 20", "value.length > 21", "rejects empty and twenty-one character abbreviations"),
    ("!/^[A-Za-z]/.test(value)", "false", "rejects leading digits hyphens and underscores"),
    ("/[^A-Za-z0-9_-]/.test(value)", "false", "rejects dots whitespace and non-ASCII characters before normalization"),
    ("return [3, 4, 5].map", "return [2, 3, 4, 5].map", "suggests only three to five ASCII letters"),
    ("token.indexOf('.')", "token.lastIndexOf('.')", "parses PUNI-CORE.080.39 and PUNI_CORE.020.s1-dev"),
]


def run(bun, check_live):
    with tempfile.TemporaryDirectory(prefix="cross-project-task-proof-") as folder:
        scratch = Path(folder)
        repo = scratch / "source"
        repo.mkdir()
        home = scratch / "home"
        home.mkdir()
        env = {"HOME": str(home), "PATH": os.defpath, "XDG_CONFIG_HOME": str(home/"config"),
               "XDG_DATA_HOME": str(home/"data"), "OPENSPEC_TELEMETRY": "0", "NO_COLOR": "1"}
        def invoke(*args, expected=0):
            proc = subprocess.run(args, cwd=repo, env=env, capture_output=True, text=True)
            if proc.returncode != expected:
                raise ValueError(f"Unexpected status {proc.returncode}: {proc.stderr[-1500:]}")
            return proc.stdout + proc.stderr
        if invoke(bun, "--version").strip() != "1.4.4" or "1.14.3" != invoke(bun, CLI, "--version").strip():
            raise ValueError("Bun 1.4.4 and OpenSpec 1.14.3 are required")
        with tempfile.TemporaryFile() as tar:
            subprocess.run(["git", "-C", REPO, "archive", BASE, CHANGE_DIR, "openspec/config.yaml",
                            "openspec/schemas", DOMAIN], stdout=tar, check=True)
            tar.seek(0)
            with tarfile.open(fileobj=tar) as archive:
                archive.extractall(repo, filter="data")
        def apply():
            proc = subprocess.run([bun, CLI, "instructions", "apply", "--change", CHANGE, "--json"],
                                  cwd=repo, env=env, capture_output=True, text=True, check=True)
            return json.loads(proc.stdout)
        def validate(strict):
            argv = [bun, CLI, "validate", CHANGE, "--json"]
            if strict:
                argv.append("--strict")
            proc = subprocess.run(argv, cwd=repo, env=env, capture_output=True, text=True)
            payload = json.loads(proc.stdout)
            return proc.returncode, [[entry["id"], entry["valid"], entry["issues"]] for entry in payload["items"]]
        validation = [validate(False), validate(True)]
        baseline = apply()
        task = repo / TASK
        original = task.read_bytes()
        with gzip.open(HERE/"task-review-native.tsv.gz", "rt") as stream:
            earlier = next(r for r in csv.DictReader(stream, delimiter="\t") if r["path"] == TASK)
        tasks = {entry["line"]: entry for entry in baseline["tasks"]}
        digest = sha256()
        for entry in baseline["tasks"]:
            source = str(Path(entry["sourcePath"]).relative_to(repo))
            line = original.splitlines()[entry["line"]-1].decode()
            marker = re.fullmatch(r"\s*- \[([ xX])\] (.+)",line)
            if source != TASK or not marker or marker[2].strip() != entry["description"] or (marker[1].lower() == "x") != entry["done"]:
                raise ValueError(f"Description or marker mismatch on line {entry['line']}")
            identity = [entry["id"], source, entry["line"], entry["description"], entry["done"]]
            digest.update(json.dumps(identity, ensure_ascii=False, separators=(",", ":")).encode() + b"\n")
        if digest.hexdigest() != earlier["task_identity_sha256"] or len(tasks) != int(earlier["total"]):
            raise ValueError("Earlier baseline registry receipt differs")
        verify_ledger(tasks)
        subprocess.run(["git", "apply", "-"], cwd=repo, check=True,
                       input=gzip.decompress((HERE/"cross-project-task-edits.patch.gz").read_bytes()))
        edited = task.read_bytes()
        if apply() != baseline or [validate(False), validate(True)] != validation:
            raise ValueError("Document correction changed native apply or validation")

        if check_live:
            live = (REPO/TASK).read_bytes()
            task.write_bytes(live)
            current = apply()
            # A prose deletion moves source lines. Check every new locator against the checkbox
            # it now identifies, then compare the complete remaining fields to the original.
            lines = live.decode().splitlines()
            for old, new in zip(baseline["tasks"], current["tasks"], strict=True):
                match = re.fullmatch(r"\s*- \[([ xX])\] (.+)", lines[new["line"] - 1])
                if (not match or match[2].strip() != new["description"]
                        or (match[1].lower() == "x") != new["done"]
                        or {**new, "line": old["line"]} != old):
                    raise ValueError(f"Changed task or incorrect locator for {old['id']}")
            if {**current, "tasks": baseline["tasks"]} != baseline:
                raise ValueError("Live apply metadata changed")
            if [validate(False), validate(True)] != validation:
                raise ValueError("Live task edit changed validation")
            task.write_bytes(edited)

        marker = b"- [x] 1.1 Create"
        if edited.count(marker) != 1:
            raise ValueError("Expected exactly one grammar task")
        task.write_bytes(edited.replace(marker,b"- [ ] 1.1 Create"))
        changed = apply()
        delta = [right for left,right in zip(baseline["tasks"], changed["tasks"], strict=True) if left != right]
        if (len(delta) != 1 or {**delta[0], "done": True} != tasks[78] or delta[0]["done"] or
                changed["progress"] != {**baseline["progress"], "complete": 349, "remaining": 139}):
            raise ValueError("Changed marker did not produce exactly the expected registry transition")
        task.write_bytes(edited)
        if apply() != baseline:
            raise ValueError("Native registry failed restoration")
        parser = repo/(DOMAIN+"project-address.ts")
        source = parser.read_text()
        def test(title=None, expected=0):
            opts = ["-t", title] if title else []
            return invoke(bun, "test", DOMAIN+"project-address.test.ts", *opts, expected=expected)
        before = test()
        if "11 pass" not in before:
            raise ValueError("Whole grammar suite did not pass")
        proofs = []
        for old,new,title in FAULTS:
            if source.count(old) != 1:
                raise ValueError(f"Ambiguous fault: {old}")
            parser.write_text(source.replace(old,new))
            fault = test(title, 1)
            if "1 fail" not in fault or title not in fault or "expect(" not in fault:
                raise ValueError(f"Missing failing consumer assertion for {title}")
            parser.write_text(source)
            if "1 pass" not in test(title):
                raise ValueError(f"Unconfirmed restoration: {title}")
            proofs.append(title)
        if "11 pass" not in test():
            raise ValueError("Restored grammar suite failed")
        return {"total": len(tasks), "progress": baseline["progress"], "state": baseline["state"], "identity": digest.hexdigest(),
                "original_bytes": len(original), "edited_bytes": len(edited), "faulted_task_line":78, "validation": [[code, len(entries[0][2])] for code,entries in validation], "grammar_faults":proofs}


def verify_ledger(tasks):
    blobs = {}
    def source(path):
        if path not in blobs:
            blobs[path] = subprocess.check_output(["git","-C",REPO,"show",BASE+":"+path])
        return blobs[path]
    files = csv.DictReader((HERE/"files.tsv").open(),delimiter="\t")
    file_id = next(r["file_id"] for r in files if r["snapshot"]=="baseline" and r["path"]==TASK)
    with gzip.open(HERE/"claims.tsv.gz", "rt") as stream:
        original = {(r["start_byte"],r["end_byte"]):r for r in csv.DictReader(stream,delimiter="\t") if r["file_id"]==file_id}
    with gzip.open(HERE/"cross-project-task-claims.tsv.gz", "rt") as stream:
        reviewed = list(csv.DictReader(stream,delimiter="\t"))
    seen = set()
    for row in reviewed:
        key = (row["start_byte"], row["end_byte"])
        if key in seen or row["path"]!=TASK or row["file_id"]!=file_id or row["initial_class"]!=original[key]["class"]:
            raise ValueError(f"Invalid original identity: {key}")
        seen.add(key)
        line = int(original[key]["start_line"])
        end = original[key]["end_line"]
        if row["lines"] != (str(line) if str(line)==end else f"{line}-{end}"):
            raise ValueError(f"Original line interval differs: {key}")
        for owner in row["owners"].split(";"):
            path, number = owner.rsplit(":",1)
            if not 0 < int(number) <= len(source(path).splitlines()):
                raise ValueError(f"Unknown owner {owner}")
        if row["status"] == "native-checkbox":
            wording = source(TASK)[int(key[0]):int(key[1])].decode().strip()
            marker = re.fullmatch(r"- \[([ x])\] (\S+[.:])", wording)
            if not marker or not tasks[line]["description"].startswith(marker[2]+" ") or tasks[line]["done"]!=(marker[1]=="x"):
                raise ValueError(f"Native checkbox mismatch {key}")
        if row["status"] == "parent-status":
            for owner in row["owners"].split(";"):
                if tasks[int(owner.rsplit(":",1)[1])]["done"]:
                    raise ValueError(f"Referenced parent is complete at {key}")
    print(f"{len(seen)} whole spans checked")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bun",required=True)
    parser.add_argument("--check-live",action="store_true")
    args=parser.parse_args()
    print(json.dumps(run(str(Path(args.bun).resolve()),args.check_live),indent=2))
