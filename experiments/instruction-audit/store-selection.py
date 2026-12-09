"""Check the byte ledger and run the OpenSpec registered-store handoff offline."""

import argparse
import csv
import gzip
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
BASELINE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
OWNER = REPO / ".agents/skills/openspec-new-change/SKILL.md"


def verify_ranges():
    policy, = (line for line in OWNER.read_bytes().splitlines(keepends=True)
               if line.startswith(b"**Store selection:** "))
    recorded = sorted(csv.DictReader((HERE / "store-selection-ranges.tsv").read_text().splitlines(),
                                     delimiter="\t"), key=lambda row: row["path"])
    restored = sha256()
    reviewed = sha256()
    with tempfile.TemporaryDirectory(prefix="store-policy-replay-") as scratch:
        stage = Path(scratch)
        originals = {}
        for row in recorded:
            path = row["path"]
            blob = subprocess.check_output(["git", "-C", REPO, "cat-file", "blob", f"{BASELINE}:{path}"])
            originals[path] = blob[int(row["start_byte"]):int(row["end_byte"])]
            (stage / path).parent.mkdir(parents=True, exist_ok=True)
            (stage / path).write_bytes(blob)
        delta = gzip.decompress((HERE / "store-selection-reviewed.patch.gz").read_bytes())
        subprocess.run(["git", "apply", "--no-index", "-"], cwd=stage, input=delta, check=True)
        for row in recorded:
            path = row["path"]
            original = originals[path]
            body = (stage / path).read_bytes()
            if sha256(original).hexdigest() != "e9ae774a4f521d540a9506753311efdd8c2205e3224dfc14c52865852f10ba0b" or body.count(policy) != 1:
                raise ValueError(f"Store policy provenance differs: {path}")
            if (REPO / path).read_bytes().count(policy) != 1:
                raise ValueError(f"Current workflow has divergent store selection: {path}")
            for manifest, content in [(restored, body.replace(policy, original)), (reviewed, body)]:
                manifest.update(f"{sha256(content).hexdigest()}  {path}\n".encode())
    if restored.hexdigest() != "dc8a63c347528b0984c3cec6f8d2903015460e666f2b7fcea96a1a33dd093b87":
        raise ValueError("Reversing the paragraph change did not restore the 36 pre-edit files")
    if reviewed.hexdigest() != "17802fecbb16ca40e6ad59ae84b5f26b10ea1768c42c17b496c41bbb07ebdafe":
        raise ValueError("The 36 reviewed workflow outputs have changed")


def verify_store(bun):
    cli = REPO / "node_modules/@fission-ai/openspec/bin/openspec.js"
    if subprocess.check_output([bun, "--version"]).strip() != b"1.4.4":
        raise ValueError("Expected Bun 1.4.4")
    with tempfile.TemporaryDirectory(prefix="openspec-store-probe-") as path:
        root = Path(path)
        store = root / "registry-project"
        local = root / "local"
        child = local / "src/deep"
        child.mkdir(parents=True)
        (local / "openspec/changes").mkdir(parents=True)
        (local / "openspec/config.yaml").write_text("schema: spec-driven\n")
        env = {"HOME": str(root / "home"), "XDG_CONFIG_HOME": str(root / "config"),
               "XDG_DATA_HOME": str(root / "data"), "PATH": os.defpath, "OPENSPEC_TELEMETRY": "0"}

        def run(*args, code=0):
            invocation = subprocess.run([bun, cli, *args], env=env, cwd=child,
                                        text=True, capture_output=True)
            if invocation.returncode != code:
                raise ValueError(f"{args}: exit {invocation.returncode}, expected {code}: {invocation.stderr}")
            return invocation.stdout + invocation.stderr

        def call(*args):
            return json.loads(run(*args, "--json"))

        if run("--version").strip() != "1.14.3":
            raise ValueError("Expected OpenSpec 1.14.3")
        call("store", "setup", "registered", "--path", str(store), "--no-init-git")
        if not any(entry["id"] == "registered" for entry in call("store", "list")["stores"]):
            raise ValueError("Store was absent from the isolated registry")
        for flags, selected in [([], local), (["--store", "registered"], store)]:
            call("new", "change", "same-name", *flags)
            status = call("status", "--change", "same-name", *flags)
            apply = call("instructions", "apply", "--change", "same-name", *flags)
            expected = selected / "openspec/changes/same-name"
            if Path(status["changeRoot"]) != expected or Path(apply["changeDir"]) != expected:
                raise ValueError(f"Status or instructions resolved the wrong root with {flags}")
            if not any(entry["name"] == "same-name" for entry in call("list", *flags)["changes"]):
                raise ValueError(f"Change was absent from list with {flags}")
        # This audits the deleted catalog against the installed binary.
        for command in ("new change", "status", "instructions", "list", "show", "validate",
                        "archive", "doctor", "context", "schemas", "view"):
            if "--store <id>" not in run(*command.split(), "--help"):
                raise ValueError(f"Pinned help lacks the historical store option for {command}")
        if "--store <id>" in run("store", "list", "--help") or "unknown option '--store'" not in run(
                "store", "list", "--store", "registered", code=1):
            raise ValueError("The unsupported store-list option was accepted")
        call("store", "setup", "empty", "--path", str(root / "empty"), "--no-init-git")
        if "openspec new change <name> --store empty" not in run(
                "status", "--change", "missing", "--store", "empty", code=1):
            raise ValueError("The CLI's missing-change hint lost its selected store")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bun", default=shutil.which("bun"))
    args = parser.parse_args()
    if not args.bun:
        parser.error("Bun 1.4.4 path required")
    verify_ranges()
    verify_store(args.bun)
    print("Verified 36 baseline ranges and pre-edit manifests, supported/unsupported flags, selected roots and scoped hint")
