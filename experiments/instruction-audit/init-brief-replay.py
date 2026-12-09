"""Check the founding-brief decisions and reproduce its frozen-child collision in a temporary checkout."""
import argparse
from collections import Counter
import csv
import gzip
from pathlib import Path
import subprocess
import tarfile
import tempfile

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
SOURCE = "init-spec-prompt.md"
FORMATTED = "9775258d6b0c0ed7e0775cf7a474b5debe5efe79"
DOMAIN = "libs/wbs/domain/domain/src/derive-numbers"
FREEZE = "libs/wbs/application/core/src/service/freeze.test.ts"
SERVICE = "libs/wbs/application/core/src/module/work-item/work-item.resource.test.ts"

def git(*args):
    return subprocess.check_output(["git", "-C", REPO, *args])

def verify():
    brief = git("show", f"{BASE}:{SOURCE}")
    if brief != git("show", f"{FORMATTED}:{SOURCE}"):
        raise ValueError("Historical line attribution differs from the indexed brief")
    with (HERE/"files.tsv").open() as file:
        [entry] = [r for r in csv.DictReader(file, delimiter="\t") if r["snapshot"]=="baseline" and r["path"]==SOURCE]
    with gzip.open(HERE/"claims.tsv.gz","rt") as file:
        indexed = [r for r in csv.DictReader(file, delimiter="\t") if r["file_id"]==entry["file_id"]]
    with (HERE/"init-brief-claims.tsv").open() as file:
        decisions = list(csv.DictReader(file, delimiter="\t"))
    lengths = {}
    for old, reading in zip(indexed, decisions, strict=True):
        for field in ("file_id","start_byte","end_byte","start_line","end_line"):
            if old[field] != reading[field]: raise ValueError(f"Original {field} differs")
        if old["class"]!=reading["initial_class"] or reading["class"] not in ("P","R","X","J","M") or not all(reading[k] for k in ("owners","disposition","rationale")):
            raise ValueError("Invalid disposition")
        for owner in reading["owners"].split(";"):
            path, line = owner.rsplit(":",1)
            if path not in lengths:
                lengths[path] = len(git("show",f"{BASE}:{path}").splitlines())
            if not 1<=int(line)<=lengths[path]: raise ValueError(owner)
    print(f"{len(decisions)} original ranges, dispositions {dict(Counter(r['class'] for r in decisions))}")

def prove(bun):
    with tempfile.TemporaryDirectory(prefix="puni-init-brief-") as temp:
        stage = Path(temp)
        with tempfile.TemporaryFile() as archive:
            subprocess.run(["git","-C",REPO,"archive",BASE,"libs","tsconfig.base.json","package.json"],stdout=archive,check=True)
            archive.seek(0)
            with tarfile.open(fileobj=archive) as tree: tree.extractall(stage,filter="data")
        (stage/"node_modules").symlink_to(REPO/"node_modules",target_is_directory=True)
        def run(files, expected_code, expected_output):
            outcome=subprocess.run([bun,"test",*("./"+s for s in files)],cwd=stage,capture_output=True,text=True)
            if outcome.returncode!=expected_code or any(s not in outcome.stderr for s in expected_output):
                raise ValueError(outcome.stderr[-1600:])
        src=stage/(DOMAIN+".ts")
        original=src.read_text()
        reserve="  return segments[segments.length - 1] ?? number;"
        if original.count(reserve)!=1:raise ValueError("Ambiguous label fault")
        suites=[DOMAIN+".test.ts",FREEZE,SERVICE]
        src.write_text(original.replace(reserve,"  return segments.join('.');"))
        run(suites,0,["153 pass","0 fail"])
        (stage/FREEZE).write_bytes((REPO/FREEZE).read_bytes())
        run([FREEZE],1,["1 fail","keeps a frozen nested ticket","010.1.1","010.1.2"])
        src.write_text(original)
        run(suites,0,["154 pass","0 fail"])
        print("Whole-address mutant passed 153 original tests, failed nested sibling uniqueness, and restoration passed 154 tests")

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bun",type=Path,help="also run the collision proof using Bun 1.4.4")
    args=parser.parse_args()
    verify()
    if args.bun:
        if subprocess.check_output([args.bun,"--version"],text=True).strip()!="1.4.4":raise ValueError("Requires Bun 1.4.4")
        prove(str(args.bun.resolve()))
