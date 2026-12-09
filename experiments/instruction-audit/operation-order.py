"""Compare every published matrix cell and helper entry with the preserved operation packet."""

import argparse
import csv
import gzip
import hashlib
import io
import json
import re
from pathlib import Path
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
FOLDER = Path("openspec/changes/workflow-postgres-provider/evidence")
PUBLICATION = "f1790d53052f6cae9f5f14fadc87d456b0d1b651"
ARTICLE = FOLDER / "postgres-operation-order.md"
PACKET = FOLDER / "postgres-operation-order.json.gz"


def frozen(revision, path):
    return subprocess.check_output(["git", "show", f"{revision}:{path}"], cwd=ROOT)


def compare():
    packet = json.loads(gzip.decompress((ROOT / PACKET).read_bytes()))
    commit = packet["source"]["commit"]
    published = frozen(PUBLICATION, ARTICLE).decode().splitlines()
    original = {}
    for source in packet["sourceFiles"]:
        body = frozen(commit, source["path"])
        assert len(body) == source["bytes"] and hashlib.sha256(body).hexdigest() == source["sha256"]
        original[source["path"]] = body.decode().splitlines()
    assert len(original) == 212 and len(packet["rows"]) == 28

    def cite(ref):
        path, start = ref["path"], ref["startLine"]
        assert 0 < start <= ref["endLine"] <= len(original[path])
        name = path.removeprefix("apps/twilight-structure/twilight-dash/cli/src/runs/")
        return f"[{name}:{start}](https://github.com/Prosperous-Unification/puni-00/blob/{commit}/{path}#L{start})"

    owners = {}
    for index, row in enumerate(packet["rows"]):
        name, port = row["method"], row["port"]
        for ref, key in [(port, "signature"), (row["implementation"], "source")]:
            excerpt = "\n".join(original[ref["path"]][ref["startLine"] - 1:ref["endLine"]])
            assert ref[key] in excerpt
        source = f"`{port['port']}.{name}`<br>{cite(row['implementation'])}<br>Port {cite(port)}"
        labels = ["Boundary", row["mode"].title() + " queue/transaction", "Integrity", "Adapter guards",
                  "Replay/planner", "Publication", "Completion"]
        stages = "<br><br>".join(f"**{label}:** {stage['detail']}" for label, stage in
                                 zip(labels, row["orderedStages"], strict=True))
        suites = "; ".join(f"`{ref['symbol']}` {cite(ref)}" for ref in row["primarySuites"])
        tests = [f"{cite(ref)} — {' '.join(ref['titleExpression'].split())}" for ref in row["focusedTests"]]
        assert [cell.strip() for cell in published[20 + index].split("|")[1:-1]] == [
            source, stages, "<br><br>".join([suites, *tests])]
        notes = " — " + " ".join(row["notes"]) if row["notes"] else ""
        helpers = ", ".join(cite(ref) for ref in row["helpers"])
        assert published[51 + index] == f"- `{name}`: {helpers}{notes}."
        owners[index + 21] = (name, "Source, seven stages, suite citations and focused test titles match the packet.")
        owners[index + 52] = (name, "Every helper citation and operation note matches the packet.")
    return owners


CALL_ARTICLE = FOLDER / "provider-acceptance-inventory-v3.md"
CALL_PUBLICATION = "459f2b7e51507e4c3f24f781b35f030f1f94db3f"


def compare_calls():
    packet = json.loads(gzip.decompress((ROOT / CALL_ARTICLE.with_suffix(".json.gz")).read_bytes()))
    for source in packet["inputs"]:
        body = frozen(packet["head"], source["path"])
        assert len(body) == source["bytes"] and hashlib.sha256(body).hexdigest() == source["sha256"]
    published = frozen(CALL_PUBLICATION, CALL_ARTICLE).decode().splitlines()
    prefix = f"https://github.com/Prosperous-Unification/puni-00/blob/{packet['head']}/"

    def parse_link(text):
        label, href = re.fullmatch(r"\[([^]]+)\]\(([^)]+)\)", text).groups()
        assert href.startswith(prefix)
        path, number = href.removeprefix(prefix).split("#L")
        assert label == path.removeprefix("apps/twilight-structure/twilight-dash/cli/src/runs/") + ":" + number
        return {"path": path, "line": int(number)}

    reader = ROOT / FOLDER / "read-provider-calls.sh"
    actual = [json.loads(line) for line in subprocess.check_output(["bash", reader], cwd=ROOT).splitlines()]
    assert len(actual) == 28
    owners = {}
    for line, (printed, row) in enumerate(zip(published[8:36], actual, strict=True), 9):
        name, declaration, calls, ordinary = [c.strip() for c in printed.split("|")[1:-1]]
        count, examples = calls.split(" — ")
        assert row == {"operation": name.strip("`"), "declaration": parse_link(declaration),
                       "shared": int(count), "examples": [parse_link(t) for t in examples.split(", ")],
                       "ordinary": int(ordinary)}
        owners[line] = (row["operation"], "The declaration, both counts and both shared-call locations match the publication.")
    return owners


def ledger(owners, article):
    stream = io.StringIO()
    out = csv.writer(stream, delimiter="\t", lineterminator="\n")
    out.writerow("file_id start_byte end_byte first_line last_line scope owner observation class initial".split())
    with (HERE / "files.tsv").open() as files:
        file_id, = [row[0] for row in csv.reader(files, delimiter="\t")
                    if row[1:3] == ["baseline", str(article)]]
    with gzip.open(HERE / "claims.tsv.gz", "rt") as claims:
        for row in csv.DictReader(claims, delimiter="\t"):
            line = int(row["start_line"])
            if row["file_id"] == file_id and row["end_line"] == str(line) and line in owners:
                method, observation = owners[line]
                out.writerow([file_id, row["start_byte"], row["end_byte"], line, line, "qualified",
                              str(article.with_suffix(".json.gz")), f"{method}. {observation}", "R", row["class"]])
    return stream.getvalue().encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    output = ledger(compare(), ARTICLE)
    calls = ledger(compare_calls(), CALL_ARTICLE)
    output += calls.split(b"\n", 1)[1]
    target = HERE / "operation-order-claims.tsv.gz"
    if args.write:
        target.write_bytes(gzip.compress(output, mtime=0))
    assert gzip.decompress(target.read_bytes()) == output
    print(f"212 source hashes, 56 port/implementation excerpts, 28 matrix and 28 helper rows, 28 call-reference rows, {len(output.splitlines())-1} ranges.")
