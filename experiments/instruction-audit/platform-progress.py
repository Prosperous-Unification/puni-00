"""Replay the platform map against OpenSpec at each of its two named revisions."""

import argparse
import csv
import io
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
MAP = "docs/platform-map.md"
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
OCTOBER = "69a8b38f4f63ef4242ca1ed12926909fa2b5b127"
NOVEMBER = "415fd79026239a7641a15bd44188915121fed84b"
LEDGER = HERE / "platform-progress-parts.tsv"
PAIR = re.compile(rb"`([a-z][a-z0-9-]*)` (?:\()?(\d+)/(\d+)")
BULLET = re.compile(r"^[ \t]*[-*][ \t]+\[([ xX])\]", re.M)


def git(*args):
    return subprocess.check_output(["git", "-C", REPO, *args])


def census(revision, bun):
    with tempfile.TemporaryDirectory(prefix="platform-progress-") as tmp:
        root = Path(tmp)
        with subprocess.Popen(["git", "-C", REPO, "archive", revision, "openspec"], stdout=subprocess.PIPE) as archive:
            subprocess.run(["tar", "-xf", "-", "-C", root], stdin=archive.stdout, check=True)
            archive.stdout.close()
            if archive.wait():
                raise ValueError(f"{revision}: incomplete archive")
        cli = REPO / "node_modules/@fission-ai/openspec/bin/openspec.js"
        env = {"PATH": os.defpath, "HOME": tmp, "XDG_CONFIG_HOME": tmp, "XDG_DATA_HOME": tmp, "OPENSPEC_TELEMETRY": "0"}

        def native(*args):
            return subprocess.check_output([bun, cli, *args], cwd=root, env=env)

        if native("--version").strip() != b"1.14.3":
            raise ValueError("Replay requires the repository's OpenSpec 1.14.3")
        changes = root / "openspec/changes"
        records = json.loads(native("list", "--json"))["changes"]
        pairs = {r["name"]: (r["completedTasks"], r["totalTasks"]) for r in records}
        if len(pairs) != len(records) or pairs.keys() != {d.name for d in changes.iterdir() if d.is_dir()} - {"archive"}:
            raise ValueError(f"{revision}: native inventory and Git tree differ")
        bullets = {}
        visual = set()
        for name in pairs:
            tasks = changes / name / "tasks.md"
            body = tasks.read_text() if tasks.is_file() else ""
            marks = BULLET.findall(body)
            done, total = pairs[name]
            if revision == NOVEMBER and total - done == 1:
                open_task = re.search(r"^[ \t]*(?:[-*+]|\d+\.) \[ \] [^\n]*(?:\n[ \t]{2,}[^\n]+)*", body, re.M)
                if open_task and "Dany looks" in open_task[0]:
                    visual.add(name)
            bullets[name] = (sum(mark.lower() == "x" for mark in marks), len(marks))
        if revision == NOVEMBER:
            expected_reviews = {
                "column-widths-drag", "compact-columns", "cycle-aware-dep-picker", "deep-indent",
                "dep-add-button", "dep-hover-highlights", "deps-single-line", "directory-crud", "directory-page",
                "find-in-the-tree", "gantt-bar-hover", "gantt-calendar-axis", "name-column-drag",
                "project-dropdown-details", "reference-cell-escape-and-hover", "sticky-table-frame",
            }
            if visual != expected_reviews:
                raise ValueError(f"Named visual review changes differ: {visual ^ expected_reviews}")
        def totals(progress):
            return (sum(0 < total == done for done, total in progress.values()),
                    sum(total - done == 1 for done, total in progress.values()))
        archives = sum(d.is_dir() for d in (changes / "archive").iterdir())
        capabilities = len(list((root / "openspec/specs").glob("*/spec.md")))
        absent = {name for name in pairs if not (changes / name / "verify.md").is_file()}
        if revision == NOVEMBER and absent != {
            "measure-delivery-waiting", "observability-environment-parity", "production-observability",
            "wbs-calendar-ranges", "wbs-custom-permissions", "wbs-permissions", "wbs-step-catalogue",
        }:
            raise ValueError(f"Verification record inventory changed: {absent}")
        return pairs, totals(pairs), totals(bullets), archives, capabilities


def review(write):
    bun = shutil.which("bun")
    if not bun:
        raise ValueError("Bun is required")
    original = git("show", f"{BASE}:{MAP}")
    with (HERE / "files.tsv").open() as inventory:
        file_id, = [r["file_id"] for r in csv.DictReader(inventory, delimiter="\t")
                    if r["snapshot"] == "baseline" and r["path"] == MAP]
    rows = []
    def record(lo, hi, kind, owner, observation):
        rows.append((file_id, lo, hi, kind, owner, observation))

    for revision, expected in [(OCTOBER, (246, (110, 72), (101, 71), 144, 18)),
                               (NOVEMBER, (304, (134, 79), (123, 78), 144, 19))]:
        pairs, native, bullets, archives, specs = census(revision, bun)
        observed = len(pairs), native, bullets, archives, specs
        if observed != expected:
            raise ValueError(f"{revision}: expected {expected}, observed {observed}")
        print(revision[:9], observed)
        if revision == OCTOBER:
            continue
        owner = revision[:9] + ":openspec/"
        for match in PAIR.finditer(original):
            name = match[1].decode()
            if pairs[name] != tuple(map(int, match.group(2, 3))):
                raise ValueError(f"{name}: printed fraction and native list differ")
            record(match.start(2), match.end(3), "R", owner + "changes/" + name,
                   "Native completedTasks/totalTasks reproduce these bytes.")
        if not all(pairs[name] == (0, 10) for name in ("production-observability", "observability-environment-parity")):
            raise ValueError("Observability pair differs")
        for phrase, kind, source, meaning in [
            ("0/10 each", "R", owner + "changes", "Native fractions match both named observability changes."),
            ("15 active changes have only a by-eye check by Dany left open.", "H", owner + "changes",
             "Sixteen changes have one native task remaining whose full text says Dany looks. Some also require deployment or driving Chrome."),
            ("19 capabilities", "R", owner + "specs", "19 directories contain spec.md."),
            ("304 active changes", "R", owner + "changes", "All 304 names agree between the tree and native list."),
            ("144 archived", "R", owner + "changes/archive", "144 archived change directories."),
            ("110 fully ticked changes", "R", OCTOBER[:9] + ":openspec/changes", "Native list counts 110 complete in October."),
            ("100 more wait on one operator step", "H", OCTOBER[:9] + ":openspec/changes", "Unsupported. Only 72 have exactly one remaining checkbox. The list has no operator assignment."),
            ("123 active changes are fully ticked and 78 have\n   one open task", "H", owner + "changes", "Reproduces dash/star-only scan. Native counts 134 and 79."),
            ("101 and 71 at 69a8b38f4", "H", OCTOBER[:9] + ":openspec/changes", "Reproduces dash/star-only scan. Native counts 110 and 72."),
            ("the archive is still 144", "R", owner + "changes/archive", "Both dated trees have 144 archive directories."),
        ]:
            encoded = phrase.encode()
            if original.count(encoded) != 1:
                raise ValueError(f"Expected one locator for {phrase!r}")
            lo = original.index(encoded)
            record(lo, lo + len(encoded), kind, source, meaning)
    output = io.StringIO()
    writer = csv.writer(output, delimiter="\t", lineterminator="\n")
    writer.writerow(["file_id", "start_byte", "end_byte", "class", "owner", "observation"])
    writer.writerows(sorted(rows, key=lambda r: r[1]))
    if write:
        LEDGER.write_text(output.getvalue())
    elif LEDGER.read_text() != output.getvalue():
        raise ValueError("Platform progress ledger differs from replay")
    print(f"{len(rows)} byte-located observations")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    review(parser.parse_args().write)
