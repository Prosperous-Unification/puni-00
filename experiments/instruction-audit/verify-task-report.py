"""Measure the verification reporter on all active changes in the pinned repository."""

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import csv
import gzip
import hashlib
import io
import json
import os
import re
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile

BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
LEDGER = HERE / "verify-task-report.tsv.gz"
CONTEXT = HERE / "apply-context-paths.tsv.gz"


def check_projection(source, report, name):
    tasks = source["tasks"]
    unfinished = [
        {field: task[field] for field in ("description", "sourcePath", "line")}
        for task in tasks if not task["done"]
    ]
    unavailable = source.get("unavailableTrackingFiles", [])
    remaining = source["progress"]["remaining"]
    if not source["taskTrackingConfigured"]:
        expected = "inapplicable"
    elif unavailable or not tasks:
        expected = "unverified"
    else:
        expected = "incomplete" if remaining else "complete"

    if source["changeName"] != name or "tasks" in report:
        raise ValueError(f"{name}: incorrect change or unfiltered task list")
    for field, value in source.items():
        if field != "tasks" and report[field] != value:
            raise ValueError(f"{name}: changed native field {field}")
    if report["critical"] != {"tasks": unfinished, "withoutDescription": remaining - len(unfinished)}:
        raise ValueError(f"{name}: unfinished task evidence differs")
    if report["unavailableTrackingFiles"] != unavailable or report["status"] != expected:
        raise ValueError(f"{name}: task tracking status differs")
    return expected


def census(bun):
    cli = ROOT / "node_modules/@fission-ai/openspec/bin/openspec.js"
    reporter = ROOT / "tools/tool-workflows/src/task-completion.ts"
    with tempfile.TemporaryDirectory(prefix="verify-report-") as directory:
        scratch = Path(directory)
        env = {
            "HOME": str(scratch / "home"),
            "XDG_CONFIG_HOME": str(scratch / "config"),
            "XDG_DATA_HOME": str(scratch / "data"),
            "PATH": os.defpath,
            "OPENSPEC_TELEMETRY": "0",
        }
        archive = scratch / "openspec.tar"
        with archive.open("wb") as stream:
            subprocess.run(["git", "-C", ROOT, "archive", BASE, "openspec"], stdout=stream, check=True)
        with tarfile.open(archive) as pinned:
            pinned.extractall(scratch, filter="data")

        def native(*args):
            return subprocess.run(
                [bun, cli, *args], cwd=scratch, env=env, check=True, capture_output=True,
            ).stdout

        if native("--version").strip() != b"1.14.3" or subprocess.check_output([bun, "--version"]).strip() != b"1.4.4":
            raise ValueError("Replay requires OpenSpec 1.14.3 and Bun 1.4.4")
        names = sorted(entry["name"] for entry in json.loads(native("list", "--json"))["changes"])
        if len(set(names)) != len(names):
            raise ValueError("Duplicate change in the native list")

        def size(value):
            encoded = json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
            return len(encoded.replace(str(scratch), "/repo").encode())

        with (HERE / "files.tsv").open() as stream:
            inventory = {row["path"]: row for row in csv.DictReader(stream, delimiter="\t") if row["snapshot"] == "baseline"}

        def context_paths(name, source):
            found = []
            change = scratch / "openspec" / "changes" / name
            for artifact, paths in source["contextFiles"].items():
                if not isinstance(paths, list):
                    raise ValueError(f"{name}: expected a list of {artifact} paths")
                for path in paths:
                    target = Path(path)
                    if not target.is_relative_to(change):
                        raise ValueError(f"{name}: unexpected context path {target}")
                    relative = target.relative_to(scratch).as_posix()
                    owner = inventory[relative]
                    content = target.read_bytes()
                    digest = hashlib.sha1(b"blob " + str(len(content)).encode() + b"\0" + content).hexdigest()
                    if digest != owner["git_blob"] or len(content) != int(owner["bytes"]):
                        raise ValueError(f"Native context differs from the pinned file: {relative}")
                    found.append([name, source["state"], artifact, relative, owner["file_id"], digest, len(content)])
            return found

        def measure(name):
            raw = native("instructions", "apply", "--change", name, "--json")
            source = json.loads(raw)
            output = subprocess.run([bun, reporter], input=raw, cwd=ROOT, env=env, capture_output=True)
            if output.returncode:
                raise ValueError(f"{name}: reporter exited {output.returncode}: {output.stderr.decode()}")
            report = json.loads(output.stdout)
            status = check_projection(source, report, name)
            pending_output = subprocess.run([bun, reporter, "--pending"], input=raw, cwd=ROOT,
                                            env=env, check=True, capture_output=True)
            pending = json.loads(pending_output.stdout)
            if pending != {**source, "tasks": [task for task in source["tasks"] if not task["done"]]}:
                raise ValueError(f"{name}: pending apply differs from the native envelope")
            return [
                name, source["state"], status, source["progress"]["complete"],
                source["progress"]["remaining"], size(source), size(report), size(pending),
            ], context_paths(name, source)

        with ThreadPoolExecutor(max_workers=4) as pool:
            measurements = list(pool.map(measure, names))
        counts = Counter()
        for (name, _, status, complete, remaining, *_), _ in measurements:
            assumed = scratch / "openspec" / "changes" / name / "tasks.md"
            if not assumed.exists():
                counts["absent " + status] += 1
                continue
            markers = re.findall(rb"^[ \t]*- \[([ x])\](?:[ \t]|$)", assumed.read_bytes(), re.MULTILINE)
            literal = markers.count(b"x"), markers.count(b" ")
            if literal == (complete, remaining):
                counts["agree"] += 1
            else:
                counts["disagree"] += 1
                counts["completed difference"] += complete - literal[0]
                counts["remaining difference"] += remaining - literal[1]
        expected = {"agree": 310, "disagree": 12, "completed difference": 67,
                    "remaining difference": 1, "absent unverified": 1}
        if counts != expected:
            raise ValueError(f"Archive checkbox comparison changed: {counts}")
        print({"archive_literal_vs_native": dict(counts)})
    records = [record for record, _ in measurements]
    offers = sorted(row for _, paths in measurements for row in paths)

    stream = io.StringIO()
    writer = csv.writer(stream, delimiter="\t", lineterminator="\n")
    writer.writerow(["change", "apply_state", "task_status", "completed", "remaining", "native_bytes", "reported_bytes", "pending_apply_bytes"])
    writer.writerows(records)
    print({
        "changes": len(records),
        "statuses": dict(Counter(row[2] for row in records)),
        "native_bytes": sum(row[5] for row in records),
        "reported_bytes": sum(row[6] for row in records),
        "pending_apply_bytes": sum(row[7] for row in records),
        "smaller_apply_envelopes": sum(row[7] < row[5] for row in records),
        "smaller_reports": sum(row[6] < row[5] for row in records),
    })
    context = io.StringIO()
    writer = csv.writer(context, delimiter="\t", lineterminator="\n")
    writer.writerow(["change", "state", "artifact", "path", "file_id", "git_blob", "bytes"])
    writer.writerows(offers)
    print({"offered_paths": len(offers), "distinct_files": len({row[3] for row in offers}), "offered_bytes": sum(row[6] for row in offers)})
    return stream.getvalue().encode(), context.getvalue().encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bun", default=shutil.which("bun"))
    parser.add_argument("--write", action="store_true")
    options = parser.parse_args()
    if not options.bun:
        parser.error("Bun 1.4.4 must be on PATH or supplied with --bun")
    for path, measured in zip((LEDGER, CONTEXT), census(options.bun), strict=True):
        if options.write:
            path.write_bytes(gzip.compress(measured, mtime=0))
        elif gzip.decompress(path.read_bytes()) != measured:
            raise ValueError(f"Native receipt differs: {path.name}")
