"""Replay immutable verification-path exposure using the installed OpenSpec CLI."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile

BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
LEDGER = HERE / "verify-context.tsv"
IMPLEMENTATION = "2891599e8c39aff4c1abd8974ad9cc495fbaa284532f044cb33ac02a7203a3b1"


def command(args, **kwargs):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, **kwargs).stdout


def windows(body):
    offset = 0
    for line in body.splitlines(keepends=True):
        yield offset, line.rstrip(b"\n\r")
        offset += len(line)


def find_template_lines(workspace, files):
    """Exact whole-line queries; the second pass permits only a checked option marker."""
    templates = {}
    for template in sorted(workspace.glob("openspec/schemas/*/templates/verify.md")):
        for offset, line in windows(template.read_bytes()):
            if len(line) >= 24 and not line.startswith((b"|", b"#")):
                templates.setdefault(line, []).append((str(template.relative_to(workspace)), offset))
    output = io.StringIO()
    writer = csv.writer(output, delimiter="\t", lineterminator="\n")
    writer.writerow(["path", "start_byte", "end_byte", "template_path", "template_start", "match"])
    for file in files:
        for offset, line in windows(file.read_bytes()):
            for source, start in templates.get(line, []):
                writer.writerow([str(file.relative_to(workspace)), offset, offset + len(line),
                                 source, start, "identical"])
            if line.startswith(b"- [x] "):
                for source, start in templates.get(b"- [ ] " + line[6:], []):
                    writer.writerow([str(file.relative_to(workspace)), offset, offset + len(line),
                                     source, start, "checked-choice"])
    return output.getvalue()


def verify_report_edit(workspace, cli, bun, env):
    name = "scaffold-tech-setup"
    file = Path("openspec/changes") / name / "verify.md"
    target = workspace / file
    revised = target.read_bytes()
    for start, end, replacement in [
        (9796, 9811, b"**Next step recorded on 2026-04-20**:\n"),
        (9079, 9222, b""),
        (1529, 1569, b""),
        (0, 304, b"# Pre-implementation verification, 2026-04-20\n\n"),
    ]:
        revised = revised[:start] + replacement + revised[end:]
    if hashlib.sha256(revised).hexdigest() != "ef83815e57b771fe2c27780ef5834095278bd2a3335001516815a701d4061746":
        raise ValueError("Recorded scaffold edit no longer reconstructs the reviewed bytes")
    def apply():
        return json.loads(command([bun, cli, "instructions", "apply", "--change", name, "--json"],
                                  cwd=workspace, env=env, stderr=subprocess.PIPE))
    def validation(strict):
        args = [bun, cli, "validate", name, "--json"]
        if strict:
            args.append("--strict")
        run = subprocess.run(args, cwd=workspace, env=env, capture_output=True)
        report = json.loads(run.stdout)
        return run.returncode, report["items"][0]["issues"], report["summary"]
    original = apply()
    checks = [validation(False), validation(True)]
    target.unlink()
    missing = apply()
    if "verify" in missing["contextFiles"] or str(target) not in original["contextFiles"]["verify"]:
        raise ValueError("Apply did not distinguish the missing verification artifact")
    for key in ("state", "progress", "tasks"):
        if missing[key] != original[key]:
            raise ValueError(f"Removing the report changed {key}")
    target.write_bytes(revised)
    if apply() != original or [validation(False), validation(True)] != checks:
        raise ValueError("Editing the report changed apply output or structural validation")
    return [[code, len(issues), summary["totals"]["passed"]] for code, issues, summary in checks]


def replay(bun):
    installed = REPO / "node_modules/@fission-ai/openspec"
    cli = installed / "bin/openspec.js"
    if hashlib.sha256((installed / "dist/commands/workflow/instructions.js").read_bytes()).hexdigest() != IMPLEMENTATION:
        raise ValueError("Apply implementation differs from the recorded OpenSpec 1.14.3")
    if command([bun, "--version"]).strip() != b"1.4.4":
        raise ValueError("Expected baseline Bun 1.4.4")
    with tempfile.TemporaryDirectory(prefix="openspec-verify-context-") as folder:
        root = Path(folder)
        workspace = root / "repository"
        workspace.mkdir()
        home = root / "home"
        home.mkdir()
        env = {"HOME": str(home), "PATH": os.defpath, "XDG_CONFIG_HOME": str(home / "config"),
               "XDG_DATA_HOME": str(home / "data"), "OPENSPEC_TELEMETRY": "0"}
        def openspec(*args):
            return command([bun, cli, *args], cwd=workspace, env=env, stderr=subprocess.PIPE)
        if openspec("--version").strip() != b"1.14.3":
            raise ValueError("Expected OpenSpec 1.14.3")
        archive = root / "openspec.tar"
        with archive.open("wb") as destination:
            subprocess.run(["git", "-C", REPO, "archive", BASE, "openspec"], check=True, stdout=destination)
        with tarfile.open(archive) as snapshots:
            snapshots.extractall(workspace, filter="data")
        listed = {entry["name"] for entry in json.loads(openspec("list", "--json"))["changes"]}
        files = sorted(workspace.glob("openspec/changes/*/verify.md"))
        def inspect(report):
            change = report.parent.name
            if change not in listed:
                raise ValueError(f"Verification artifact absent from active change discovery: {change}")
            apply = json.loads(openspec("instructions", "apply", "--change", change, "--json"))
            if apply["changeName"] != change:
                raise ValueError(f"Unexpected change resolution: {change}")
            offers = sorted(key for key, paths in apply["contextFiles"].items() if str(report) in paths)
            state = apply["state"]
            if state not in ("ready", "blocked", "all_done"):
                raise ValueError(f"Unexpected state for {change}: {state}")
            content = report.read_bytes()
            return [str(report.relative_to(workspace)), hashlib.sha256(content).hexdigest(),
                    len(content), apply["schemaName"], state, ",".join(offers) or "-",
                    apply["progress"]["total"], apply["progress"]["remaining"]]
        with ThreadPoolExecutor(max_workers=4) as pool:
            rows = list(pool.map(inspect, files))
        templates = find_template_lines(workspace, files)
        checks = verify_report_edit(workspace, cli, bun, env)
    table = io.StringIO()
    writer = csv.writer(table, delimiter="\t", lineterminator="\n")
    writer.writerow(["path", "sha256", "bytes", "schema", "apply_state", "offered_under",
                     "tracked_total", "tracked_remaining"])
    writer.writerows(rows)
    return {LEDGER: table.getvalue(), HERE / "verify-template-lines.tsv": templates}, len(listed), checks


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bun", default=shutil.which("bun"))
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    if not args.bun:
        parser.error("Bun 1.4.4 path required")
    receipts, discovered, checks = replay(args.bun)
    for destination, receipt in receipts.items():
        if args.write:
            destination.write_text(receipt)
        elif destination.read_text() != receipt:
            raise SystemExit(f"Verification receipt differs: {destination.name}")
    print(f"{discovered} active changes; {len(receipts[LEDGER].splitlines()) - 1} verification artifacts checked")
    print(f"scaffold validation [exit, issues, passed] before and after, ordinary/strict: {checks}")
