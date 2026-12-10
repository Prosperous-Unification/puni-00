"""Replay the reviewed predicates in a fresh checkout using installed dependencies."""
import argparse
import csv
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
REPORT = HERE / "scenario-predicate-runs.json"
UNIT = "tools/tool-devsync/src/shared-"
PATTERN = "TEST-AXES-|BROWSER-T2-POLICY-PREVIEW-"


def owners():
    with (HERE / "scenario-predicate-owners.tsv").open() as source:
        return sorted({r["test_path"] for r in csv.DictReader(source, delimiter="\t")})


def summarize(report):
    tree = ET.parse(report).getroot()
    passed = []
    ids = {}
    for case in tree.iter("testcase"):
        if any(case.find(kind) is not None for kind in ("failure", "error")):
            raise ValueError("Failed JUnit testcase in " + str(report))
        if case.find("skipped") is None:
            name = case.attrib["name"]
            passed.append([case.get("classname", ""), name])
            tag = re.search(r"\[((?:TEST-AXES|BROWSER-T2-POLICY-PREVIEW)-\d+)\]", name)
            if tag:
                ids[tag[1]] = ids.get(tag[1], 0) + 1
    if not passed:
        raise ValueError("No matching cases in " + str(report))
    names = json.dumps(sorted(passed), ensure_ascii=False, separators=(",", ":")).encode()
    return dict(passed=len(passed), assertions=int(tree.attrib["assertions"]),
                caseNamesSha256=hashlib.sha256(names).hexdigest(), ids=dict(sorted(ids.items())))


def execute(command, cwd, env):
    completed = subprocess.run(command, cwd=cwd, env=env, capture_output=True, text=True)
    if completed.returncode:
        raise RuntimeError(completed.stderr[-4000:] or completed.stdout[-4000:])
    return completed.stdout


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("mode", choices=["quick", "all", "fault"])
    cli.add_argument("--bun", default=shutil.which("bun"), help="Path to installed Bun 1.4.4")
    args = cli.parse_args()
    bun = str(Path(args.bun).resolve())
    environment = dict(os.environ, PATH=str(Path(bun).parent) + os.pathsep + os.environ["PATH"])
    if execute([bun, "--version"], ROOT, environment).strip() != "1.4.4":
        raise ValueError("Use the repository's pinned Bun 1.4.4")
    with tempfile.TemporaryDirectory(prefix="scenario-predicates-") as folder:
        scratch = Path(folder)
        repo = scratch / "repo"
        # Local upload-pack materializes the exact tree even when the caller itself uses alternates.
        execute(["git", "init", "-q", str(repo)], ROOT, environment)
        execute(["git", "fetch", "-q", "--depth=1", "--no-tags", str(ROOT), BASE], repo, environment)
        execute(["git", "checkout", "-q", "--detach", BASE], repo, environment)
        (repo / "node_modules").symlink_to((ROOT / "node_modules").resolve(strict=True))
        paths = [p for p in owners() if args.mode == "all" or p.startswith(UNIT)]
        if args.mode == "fault":
            checker = repo / "tools/tool-devsync/src/test-levels.ts"
            before = checker.read_text()
            predicate = " ||\n    parsed.flags.filter((flag) => flag === `--reporter-outfile=${report}`).length !== 1"
            if before.count(predicate) != 1:
                raise ValueError("Report-identity check changed")
            checker.write_text(before.replace(predicate, ""))
            observed = subprocess.run([bun,"test","-t","refuses a different report identity",*paths],
                                      cwd=repo, env=environment, capture_output=True, text=True)
            output = observed.stdout + observed.stderr
            if (observed.returncode != 1 or output.count("Received function did not throw") != len(paths)
                or len(re.findall(r"^\(fail\).*refuses a different report identity", output, re.M)) != len(paths)):
                raise ValueError("Fault produced a different outcome:\n" + output[-2000:])
            print(f"{len(paths)} exact report-identity negatives caught the disabled equality")
            return
        recorded = json.loads(REPORT.read_text())
        if set(recorded) != set(owners()):
            raise ValueError("Frozen receipt and reviewed test paths differ")
        def check_file(path):
            report = scratch / (Path(path).name + ".xml")
            match = [] if path.startswith(UNIT) else ["-t", PATTERN]
            execute([bun,"test","--reporter=junit","--reporter-outfile",str(report),"--timeout","60000",*match,path], repo, environment)
            actual = summarize(report)
            if actual != recorded[path]:
                raise ValueError(f"{path}: expected {recorded[path]}, received {actual}")
            print(f"{actual['passed']} passed: {path}", flush=True)
            report.unlink()

        with ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(check_file, paths))


if __name__ == "__main__":
    main()
