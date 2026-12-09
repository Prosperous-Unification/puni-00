"""Join original live/delta X ranges to the pinned native OpenSpec JSON reader."""

import argparse
import collections
import concurrent.futures
import csv
import gzip
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile


HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
CLI = ROOT / "node_modules/.bin/openspec"
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
LIVE = re.compile(r"openspec/specs/([^/]+)/spec\.md$")
DELTA = re.compile(r"openspec/changes/(?!archive/)([^/]+)/specs/(.+)/spec\.md$")
OPERATIONS = {"ADDED", "MODIFIED", "REMOVED", "RENAMED"}
DEADLINE = {
    26: "inclusive displayed-end predicate",
    48: "date converter parameters",
    49: "offset result",
    50: "before-project-start result",
    76: "ancestor minimum",
    206: "inclusive solver bound in units",
    309: "ordered seven-argument scheduling input",
}


def rows(path):
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8", newline="") as stream:
        yield from csv.DictReader(stream, delimiter="\t")


def run_cli(root, *args, ok=True):
    env = {**os.environ, "OPENSPEC_TELEMETRY": "0", "CI": "1", "XDG_CONFIG_HOME": str(root / ".config")}
    proc = subprocess.run([CLI, *args], cwd=root, env=env, capture_output=True, text=True, check=False)
    if ok and proc.returncode:
        raise RuntimeError(f"{args} failed: {proc.stderr} {proc.stdout[:300]}")
    return proc


def show(root, name, kind):
    args = ["show", name, "--type", kind, "--no-interactive", "--json"]
    if kind == "change":
        args.append("--deltas-only")
    return json.loads(run_cli(root, *args).stdout)


def inspect(root, query):
    kind, name = query
    if kind == "spec":
        return show(root, name, kind), "original"
    reply = run_cli(root, "show", name, "--type", kind, "--json", "--deltas-only", ok=False)
    if reply.returncode == 0:
        return json.loads(reply.stdout), "original"
    issues = json.loads(reply.stdout)["status"]
    messages = sorted({s["message"] for s in issues})
    if messages not in (["Change must have a Why section"], ["Change must have a What Changes section"]):
        raise ValueError(f"unexpected original CLI refusal for {name}: {messages}")
    # Some live change proposals use a different heading vocabulary. Isolate the unchanged
    # delta bytes behind valid Why/What Changes sections and disclose the original refusal.
    proposal = root / f"openspec/changes/{name}/proposal.md"
    original = proposal.read_bytes()
    try:
        proposal.write_text("## Why\n\nInspect delta parser.\n\n## What Changes\n\nRead delta files.\n")
        return show(root, name, kind), "isolated after: " + " | ".join(messages)
    finally:
        proposal.write_bytes(original)


def unique(matches):
    if len(matches) > 1:
        raise ValueError(f"ambiguous native correspondence: {matches}")
    return next(iter(matches), None)


def review(path, content, claims, native):
    live = LIVE.fullmatch(path)
    capability = live[1] if live else DELTA.fullmatch(path)[2]
    operations = collections.defaultdict(list)
    requirements = collections.defaultdict(list)
    scenarios = collections.defaultdict(list)
    if live:
        blocks = [("", f"/requirements/{i}", req) for i, req in enumerate(native["requirements"])]
    else:
        blocks = []
        for i, delta in enumerate(native["deltas"]):
            if delta["spec"] != capability:
                continue
            op = delta["operation"]
            pointer = f"/deltas/{i}"
            operations[op].append(pointer)
            if "requirement" in delta:
                blocks.append((op, pointer + "/requirement", delta["requirement"]))
    for op, pointer, req in blocks:
        name = req["name"]
        requirements[op, name].append((pointer, req))
        for i, scenario in enumerate(req["scenarios"]):
            scenarios[op, name, scenario["name"]].append((f"{pointer}/scenarios/{i}", scenario))

    lines = content.splitlines(keepends=True)
    claims_by_line = {int(row["start_line"]): row for row in claims}
    if len(claims_by_line) != len(claims):
        raise ValueError("multiple X ranges on the same line " + path)
    op = req = scenario = ""
    section = req_line = 0
    offset = 0
    for line, raw in enumerate(lines, 1):
        start = offset
        offset += len(raw)
        title = raw.decode().strip()
        pointer = kind = meaning = ""
        if title.startswith("## "):
            section = line
            req_line = 0
            op = req = scenario = ""
            section_name = title[3:]
            if live and section_name in ("Purpose", "Requirements"):
                kind = "live-section"
                pointer = "/overview" if section_name == "Purpose" else "/requirements"
                if not native[pointer[1:]]:
                    raise ValueError(f"empty {path} {pointer}")
            elif not live and section_name.removesuffix(" Requirements") in OPERATIONS:
                op = section_name.removesuffix(" Requirements")
                kind = "delta-operation"
                # One native operation can occur under repeated section headings. Bind a
                # local member below rather than counting the whole capability for each.
                for following in lines[line:]:
                    heading = following.decode().strip()
                    if heading.startswith("## "):
                        break
                    if heading.startswith("### Requirement: "):
                        names = requirements[op, heading.removeprefix("### Requirement: ")]
                        if names:
                            pointer = unique(names)[0]
                            break
                    if op == "RENAMED" and "FROM:" in heading:
                        for candidate in operations[op]:
                            rename = native["deltas"][int(candidate.rsplit("/", 1)[1])]["rename"]
                            if rename["from"] in heading:
                                pointer = candidate + "/rename"
                                break
                if not pointer:
                    kind = "unwitnessed-operation"
            else:
                kind = "unapplied-section"
                meaning = section_name
        elif title.startswith("# "):
            kind = "document-title"
            meaning = "Markdown heading; native identity is the capability path"
        elif title.startswith("### Requirement: "):
            req_line = line
            req = title.removeprefix("### Requirement: ")
            scenario = ""
            block = unique(requirements[op, req])
            kind = "requirement-key" if block else "unwitnessed-requirement"
            pointer = block[0] + "/name" if block else ""
        elif title.startswith("#### Scenario: "):
            scenario = title.removeprefix("#### Scenario: ")
            matched = unique(scenarios[op, req, scenario])
            kind = "scenario-key" if matched else "unwitnessed-scenario"
            pointer = matched[0] + "/name" if matched else ""
            if matched and not matched[1]["rawText"].strip():
                raise ValueError("native scenario has no body")
        row = claims_by_line.get(line)
        if row is None:
            continue
        low, high = int(row["start_byte"]), int(row["end_byte"])
        if not (start <= low < high <= offset):
            raise ValueError(f"original byte mismatch {path}:{line}")
        if not kind:
            field = "rawText" if scenario else "text"
            block = (unique(scenarios[op, req, scenario]) if scenario else unique(requirements[op, req]))
            if block and title in [s.strip() for s in block[1][field].splitlines()]:
                pointer = block[0] + "/" + field
            if row["basis"] == "example-line" and row["file_id"] == "17074":
                kind, meaning = "proposed-contract-example", DEADLINE[line]
            elif row["basis"] == "fence-marker":
                kind = "code-delimiter"
            elif re.fullmatch(r"\|[ |:-]+\|", title):
                kind = "table-delimiter"
            else:
                raise ValueError(f"unreviewed ancillary form: {path}:{line}")
        byte_scope = "line" if content[low:high].strip() == raw.strip() else "part of line"
        key = f"{row['file_id']}:{low}-{high}"
        yield [key, "live" if live else "delta", line, kind, section or "", req_line or "", op, pointer, meaning, byte_scope]


def controls(root):
    project = "project-assignment-reads"
    path = root / f"openspec/specs/{project}/spec.md"
    text = path.read_text()
    before = show(root, project, "spec")
    path.write_text(text.partition("\n")[2])
    assert show(root, project, "spec") == before
    for section in ["Purpose", "Requirements"]:
        path.write_text(text.replace("## " + section + "\n", "## Reader control\n", 1))
        assert run_cli(root, "show", project, "--type", "spec", "--json", ok=False).returncode != 0
        invalid = run_cli(root, "validate", project, "--type", "spec", "--json", ok=False)
        assert invalid.returncode != 0 and not json.loads(invalid.stdout)["items"][0]["valid"]
    original = "Tiny project among unrelated projects"
    path.write_text(text.replace(original, "Renamed fixture", 1))
    first = show(root, project, "spec")["requirements"][0]["scenarios"][0]
    assert first["name"] == before["requirements"][0]["scenarios"][0]["name"].replace(original, "Renamed fixture")
    assert first["rawText"] == before["requirements"][0]["scenarios"][0]["rawText"]
    path.write_text(text)
    change = "work-item-deadline"
    capability = "scheduler-optimization"
    path = root / f"openspec/changes/{change}/specs/{capability}/spec.md"
    text = path.read_text()
    before = [d for d in show(root, change, "change")["deltas"] if d["spec"] == capability]
    assert before and all(d["operation"] == "ADDED" for d in before)
    path.write_text(text.replace("## ADDED Requirements", "## MODIFIED Requirements"))
    after = [d for d in show(root, change, "change")["deltas"] if d["spec"] == capability]
    assert [(d["operation"], d["requirement"]) for d in after] == [("MODIFIED", d["requirement"]) for d in before]
    path.write_text(text.replace("## ADDED Requirements", "## Reader control"))
    assert all(d["spec"] != capability for d in show(root, change, "change")["deltas"])
    path.write_text(text)

    change = "cross-project-dependencies"
    path = root / f"openspec/changes/{change}/specs/{change}/spec.md"
    text = path.read_text()
    heading = "## ADDED Requirements — original-context initial handoff (proposal)"
    proposed = text.split(heading + "\n", 1)[1].split("\n## ", 1)[0]
    names = set(re.findall(r"^### Requirement: (.+)$", proposed, re.MULTILINE))
    assert len(names) == 6

    def additions():
        return {d["requirement"]["name"] for d in show(root, change, "change")["deltas"]
                if d["spec"] == change and d["operation"] == "ADDED"}

    before_names = additions()
    assert names.isdisjoint(before_names)
    path.write_text(text.replace(heading, "## ADDED Requirements", 1))
    assert additions() == before_names | names
    path.write_text(text)


def main(write):
    records = {r["path"]: r for r in rows(HERE / "files.tsv") if r["snapshot"] == "baseline"}
    specs = {p: r for p, r in records.items() if LIVE.fullmatch(p) or DELTA.fullmatch(p)}
    claims = collections.defaultdict(list)
    spec_ids = {r["file_id"] for r in specs.values()}
    for row in rows(HERE / "claims.tsv.gz"):
        if row["file_id"] in spec_ids and row["class"] == "X":
            claims[row["file_id"]].append(row)
    citations = {(r["spec"], int(r["heading_line"])): r
                 for r in rows(HERE / "scenario-citations.tsv.gz")}
    changes = sorted({m[1] for p in specs if (m := DELTA.fullmatch(p))})
    live = sorted(m[1] for p in specs if (m := LIVE.fullmatch(p)))
    assert len(live) == 20 and len(specs) == 486
    with tempfile.TemporaryDirectory(prefix="puni-spec-heading-readers-") as tmp:
        root = Path(tmp)
        assert run_cli(root, "--version").stdout.strip() == "1.14.3"
        for path in [*specs, *(f"openspec/changes/{change}/proposal.md" for change in changes)]:
            if path not in records:
                continue
            blob = subprocess.check_output(["git", "rev-parse", BASE + ":" + path], cwd=ROOT).decode().strip()
            assert blob == records[path]["git_blob"]
            target = root / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(subprocess.check_output(["git", "cat-file", "blob", blob], cwd=ROOT))
        queries = [("spec", name) for name in live] + [("change", name) for name in changes]
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            replies = dict(zip(queries, pool.map(lambda q: inspect(root, q), queries)))
        table = io.StringIO()
        tsv = csv.writer(table, delimiter="\t", lineterminator="\n")
        tsv.writerow(["span_id", "scope", "line", "role", "section_line", "requirement_line", "operation", "native_pointer", "qualification", "byte_scope", "reader_context", "scenario_id", "test_title_reference"])
        counts = collections.Counter()
        for path, record in specs.items():
            native, context = (replies["spec", LIVE.fullmatch(path)[1]] if LIVE.fullmatch(path)
                      else replies["change", DELTA.fullmatch(path)[1]])
            for row in review(path, (root / path).read_bytes(), claims[record["file_id"]], native):
                citation = citations.get((path, row[2]))
                scenario_id = reference = ""
                if citation:
                    if row[3] not in ("scenario-key", "unwitnessed-scenario"):
                        raise ValueError(f"ID outside scenario in {path}:{row[2]}")
                    scenario_id = citation["scenario_id"]
                    direct = bool(citation["direct_literal_declarations"])
                    interpolated = bool(citation["interpolated_title_declarations"])
                    reference = ("literal and interpolated" if direct and interpolated else
                                 "literal" if direct else "interpolated" if interpolated else "unwitnessed")
                tsv.writerow([*row, context, scenario_id, reference])
                counts[row[1], row[3], bool(row[7])] += 1
        controls(root)
    saved = HERE / "spec-heading-ranges.tsv.gz"
    content = table.getvalue().encode()
    if write:
        saved.write_bytes(gzip.compress(content, mtime=0))
    elif gzip.decompress(saved.read_bytes()) != content:
        raise ValueError("saved range ledger differs from native OpenSpec readings")
    print(f"Read {len(live)} live specs and {len(specs)-len(live)} deltas in {len(changes)} changes.")
    for (scope, role, observed), n in sorted(counts.items()):
        print(scope, role, "native-field" if observed else "no-native-field", n)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    main(parser.parse_args().write)
