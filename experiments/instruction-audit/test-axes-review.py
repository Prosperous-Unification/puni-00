"""Check exact classifier/coverage readings and replay a bounded set of Bun tests."""
import argparse
import collections
import csv
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET


HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
SPEC = "openspec/changes/test-axes/specs/test-axes/spec.md"


def read_rows(name):
    path = HERE / name
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8", newline="") as stream:
        yield from csv.DictReader(stream, delimiter="\t")


# Ordinals are among the baseline blob's 570 previously indexed-only rows.
# A fixture witnesses its original condition; a complete asserted result has a
# separate grade. Multiple-input clauses keep partial credit where appropriate.
READINGS = [
    ("1-3", "facet", "browser:509", "Real levels and B3 reports, pins, policy identity and competing unrelated overlay refusal are sampled."),
    ("7,9,11", "asserted example", "browser:553", "Passed, failed, skipped and unobserved rows in the isolated fixture; the positive case also recomputes the full digest and checks both markers."),
    ("41", "facet", "classifier:27", "First-match test covers eight levels and overlapping declarations given facts. Discovery for every tracked test remains separate."),
    ("42,44-46", "design decision", "", "Policy overrides suffix-only inference, requires additive target rollout and leaves the separate suffix naming decision to Task 5."),
    ("47", "proposed input", "", "Classifier unit supplies a path; it does not check that Git tracks the fixture."),
    ("48", "exercised input", "classifier:46", "Three unclassified suffixes reach the no-match path."),
    ("49", "implemented", "classifier:46", "The classifier throws with the path and 'matches no row'; the test asserts the no-match diagnostic only."),
    ("50-51,53-54", "exercised input", "level-target:123", "Actual Memory and SQLite conformance filenames go through declaration-first classification."),
    ("52,55", "asserted example", "level-target:123", "Both plain and database suffixes resolve to Conformance."),
    ("56-58", "facet", "classifier:27", "Portable Browser path is in supplied membership. This run did not execute Playwright collection."),
    ("59-60,64-66", "facet", "level-target:248", "One registered aggregate drops an expected level and is refused. Full per-level rollout, renaming and all undeclared aggregate shapes are wider obligations."),
    ("61-62", "exercised input", "level-target:889", "The SQLite API target is changed to collect its Conformance fixture."),
    ("63", "asserted example", "level-target:889", "Named diagnostic includes the wrong target level, collected file and actual Conformance level."),
    ("118,121-123,129,135-137,148,170,175,322,327,387,421,430,454,476", "design boundary", "", "Keep the stated scope of observation, authority or promotion. A nearby executable reader cannot grant the excluded authority."),
    ("139-140,142,144-145", "facet", "performance-owner:291", "Selected nested fixture is bound to source, status, threshold judgment and index identity. Missing committed ownership survives a working repair. One case cannot establish every ordering or refusal."),
    ("146-147", "implemented and observed", "performance-owner:291", "The returned bindings have a fixed unresolved level; this real CLI case checks both noncertification fields and the full digest."),
    ("150-151,154", "exercised input", "performance-owner:291", "A nested committed owner is selected and its source/index join is run."),
    ("152-153,155", "facet", "performance-owner:334", "Unowned and missing committed fixtures are refused. The positive case checks the nested source and index; ambiguous ownership and every publication identity were not all asserted here."),
    ("168", "exercised input", "performance-owner:291", "The source diagnostic completes on a valid current-success publication."),
    ("169", "asserted example", "performance-owner:291", "CLI completed, leaves the level unresolved, reports absent authentication and false certification."),
    ("171-172", "implemented and observed", "manual-wrapper:341", "Actual Manual command invokes inspector for exact commit and time. Full inner report, candidate, digest, schema and markers match the positive fixture."),
    ("173", "facet", "manual-wrapper:341", "Current success is observed. Three other inner states require their own exit and preservation tests."),
    ("176-177", "exercised input", "manual-wrapper:341", "Committed report/approval fixture is observed at its named instant."),
    ("178", "asserted example", "manual-wrapper:341", "Outer result equals the real inner verdict; all fields before the digest reproduce it."),
    ("189-190", "exercised input", "manual-wrapper:487", "Valid staged replacement and refused B3 base are passed through the real wrapper."),
    ("191", "asserted example", "manual-wrapper:487", "Staging cannot repair the absent report or change the committed verdict; external B3 refusal remains visible."),
    ("200,204", "scope limitation", "", "Containing-module ownership and adoption of IDs are bounded. The source inspector cannot prove all tested behavior; native live specs include unadopted headings."),
    ("208-209,216-217", "exercised input", "split:101", "Imported EXAMPLE-001 is renamed; two new scenario headings both reference it."),
    ("210,218", "asserted example", "split:101", "Rename preserves the existing ID and both distinct split events record the old ID."),
    ("211-212", "facet", "journal:48", "Allocator imports and reserves an existing ID and advances the ordinal. No universal historical import is inferred."),
    ("222", "implemented and observed", "journal:87", "The journal rejects reuse of a retired identifier; the allocator chooses the next ordinal."),
    ("223-224", "exercised input", "journal:87", "The retired identifier is named in an attempted allocate event."),
    ("225", "asserted example", "journal:87", "deriveScenarioIndex rejects the event and identifies EXAMPLE-001."),
    ("227", "facet", "authority:258", "Removed and rewritten events both refuse. These cases do not distinguish every absent, symlink or malformed input."),
    ("228", "facet", "authority:298", "Absent base without external bootstrap refuses; supplied binding is accepted. No inference about review quality."),
    ("229", "implemented and observed", "authority:213", "Git replacement objects for the trusted base and the selected journal leave their expected digests intact."),
    ("231-232", "exercised input", "authority:284", "Candidate deletes retirement and restores the corresponding identified heading."),
    ("233", "asserted example", "authority:284", "The rewritten journal is refused despite restored source spelling."),
    ("234-235", "exercised input", "authority:298", "First journal is supplied without the required reviewed bootstrap."),
    ("236", "asserted example", "authority:298", "Output is unevaluated and the candidate is refused."),
    ("238", "asserted example", "canonical:489", "Independent cases cover missing allocation, duplicate ID and active allocation after source removal."),
    ("253-254", "exercised input", "canonical:489", "An identified heading is removed while the journal allocation remains active."),
    ("255", "asserted example", "canonical:489", "Production path refuses the missing active heading."),
    ("256-257", "exercised input", "canonical:472", "Two ancestor pins with equal journal bytes select the same candidate."),
    ("258", "asserted example", "canonical:472", "Only the trusted base differs; evidence identities differ."),
    ("259-260,262-263", "exercised input", "canonical:817", "Pointed-row overlay drops an identified scenario, or a second change targets its same canonical requirement."),
    ("261", "asserted example", "canonical:817", "Production selector refuses an overlay that drops an adopted scenario."),
    ("264", "asserted example", "canonical:799", "Production selector refuses a competing operation on the same requirement."),
    ("265-266", "exercised input", "canonical:1293", "Adopted requirement removed with its active journal entry unretired."),
    ("267", "asserted example", "canonical:1293", "Production selector refuses removal before retirement."),
    ("268-270", "facet", "canonical:1354", "An added synced copy changes input path, digest, alias and overall digest. This case does not separately mutate both content and path."),
    ("271,275-276,284,292,296,300", "design boundary", "", "Preserve the distinction between Unit, citation, structural coverage, lowest sufficient levels, and evidence of the whole delivery chain."),
    ("307,312-313", "facet", "manual:807", "An added member in a touched module makes the report stale. This case did not exercise all input changes."),
    ("314", "facet", "manual:635", "The recorded review deadline is enforced; scheduling the review and judging its rationale remain policy decisions."),
    ("315-316", "exercised input", "manual:635", "An approved disposition with a review deadline in the past is inspected."),
    ("317", "asserted example", "manual:635", "Exit 1, overdue/refused, scenario ID and date are asserted."),
    ("320", "implemented", "", "inspectSpecSources explicitly emits certifies:false. Source inspection only."),
    ("374-375,380-382", "asserted example", "find:1370", "Real manifest commands exclude nested decoys and exercise the six named targets; a separate exact assertion keeps a second ./ prefix."),
    ("376", "implemented and observed", "find:1436", "Two successive ./ prefixes lose exactly one; ordinary ./ is stripped."),
    ("377", "facet", "find:1370", "Stale report and decoy are exercised. This finite selection is not proof of every selector-error path."),
    ("378-379", "exercised input", "find:1370", "Real shell manifest selects fixtures with nested same-path decoys and an existing report."),
    ("444,448", "implemented", "", "inspectScenarioLedger explicitly emits unassigned for missing obligations and unsupported-level for other automated levels in this version."),
    ("446", "design boundary", "", "An external obligation names its level. Choosing the lowest sufficient one requires a reviewer."),
    ("514", "implemented", "", "inspectBrowserSourceLevels sets absent authentication and certifies:false on its composed result."),
    ("537-539", "implemented", "", "inspectBunTestReports hashes the stable case tuple without outcome, emits unresolved level and isolation, and hashes the whole payload with noncertification markers."),
]


def command(args, **kwargs):
    return subprocess.run(args, check=True, cwd=kwargs.pop("cwd", ROOT), capture_output=True, **kwargs).stdout


def baseline(path):
    return command(["git", "show", f"{BASE}:{path}"])


def native_heads(raw):
    with tempfile.TemporaryDirectory(prefix="puni-test-axes-spec-") as tmp:
        root = Path(tmp)
        spec = root / SPEC
        spec.parent.mkdir(parents=True)
        spec.write_bytes(raw)
        proposal = "openspec/changes/test-axes/proposal.md"
        (root / proposal).write_bytes(baseline(proposal))
        cli = ROOT / "node_modules/.bin/openspec"
        env = {**os.environ, "CI": "1", "OPENSPEC_TELEMETRY": "0", "XDG_CONFIG_HOME": str(root / ".config")}
        assert command([cli, "--version"], cwd=root, env=env).strip() == b"1.14.3"
        native = json.loads(command([cli, "show", "test-axes", "--type", "change", "--json", "--deltas-only"], cwd=root, env=env))
        return {d["requirement"]["name"]: d["requirement"] for d in native["deltas"]}


def expand(ranges):
    for part in ranges.split(","):
        interval = part.split("-")
        yield from range(int(interval[0]), int(interval[-1]) + 1)


def review(write):
    raw = baseline(SPEC)
    original = native_heads(raw)
    current = native_heads((ROOT / SPEC).read_bytes())
    assert len(original) == 50 and sum(len(r["scenarios"]) for r in original.values()) == 158
    assert original.keys() == current.keys()
    assert all([s["name"] for s in original[n]["scenarios"]] ==
               [s["name"] for s in current[n]["scenarios"]] for n in original)
    ids = {s["name"].split("]", 1)[0].removeprefix("[") for r in original.values() for s in r["scenarios"]}

    families = {int(r["requirement_line"]): r for r in read_rows("test-axes-owner-readings.tsv")}
    lines = raw.decode().splitlines()
    headings = {i for i, line in enumerate(lines, 1) if line.startswith("### Requirement: ")}
    assert headings == families.keys()
    for family in families.values():
        path, line = family["baseline_owner"].rsplit(":", 1)
        assert baseline(path).decode().splitlines()[int(line) - 1].strip()
    recorded = json.loads((HERE / "test-axes-case-runs.json").read_text())
    custom = {}
    for ranges, grade, source, limit in READINGS:
        for i in expand(ranges):
            if i in custom:
                raise ValueError(f"overlapping reading {i}")
            if source:
                group, line = source.split(":")
                path = recorded[group]["path"]
                assert len(baseline(path).splitlines()) >= int(line)
            custom[i] = grade, source, limit
    earlier = {(r["start_byte"],r["end_byte"]):r["scope"]
               for r in read_rows("scenario-predicate-ranges.tsv.gz") if r["file_id"]=="15921"}
    claims = {(r["start_byte"],r["end_byte"]):r for r in read_rows("claims.tsv.gz") if r["file_id"]=="15921"}
    pending = [r for r in read_rows("delta-additional.tsv.gz") if r["file_id"]=="15921" and r["coverage"]=="indexed"]
    assert len(pending) == 570 and max(custom) <= len(pending)
    report = io.StringIO()
    tsv = csv.writer(report, delimiter="\t", lineterminator="\n")
    tsv.writerow(["span_id","line","requirement_line","scenario_id","reading","scope","baseline_owner","fresh_test","test_line","earlier_scope","qualification"])
    counts = collections.Counter()
    full = {"asserted example","implemented and observed","implemented","native heading","exercised input"}
    for i,r in enumerate(pending,1):
        key = r["start_byte"], r["end_byte"]
        initial = claims[key]
        low,high=map(int,key)
        text=raw[low:high].decode().strip()
        assert initial["class"]=="M" and int(r["start_line"])==int(initial["start_line"])
        line=int(r["start_line"])
        req=max(j for j in headings if j <= line)
        before=lines[req-1:line]
        titles=[s for s in before if s.startswith("#### Scenario: ")]
        scenario_id=titles[-1].split("[",1)[1].split("]",1)[0] if titles else ""
        assert not scenario_id or scenario_id in ids
        if i in custom:
            grade,source,limit=custom[i]
        elif text.startswith("#### Scenario: "):
            grade,source,limit="native heading","","Native show retains this scenario identity inside its requirement."
        elif earlier.get(key):
            grade,source,limit="earlier "+earlier[key],"","See the original case-specific assertion ledger for this exact byte interval."
        elif text.startswith(("- **GIVEN**","- **WHEN**")):
            grade,source,limit="proposed input","","Authored precondition or operation. No fresh test for the full input range was established here."
        elif text.startswith(("- **THEN**","- **AND**")):
            grade,source,limit="proposed outcome","","The requirement names an observable outcome; the cited implementation entry alone does not prove it."
        else:
            grade,source,limit="contract; owner located","","This is a normative acceptance claim. The adjacent implementation or diagnostic is identified with its bounds in the owner table; full execution was not established here."
        scope="whole" if grade in full or grade in {"earlier complete","earlier structural"} else "partial"
        if source:
            group,loc=source.split(":")
            witness=recorded[group]["path"]
        else:
            loc=witness=""
        counts[grade]+=1
        tsv.writerow([f"15921:{low}-{high}",line,req,scenario_id,grade,scope,families[req]["baseline_owner"],witness,loc,earlier.get(key,""),limit])
    path=HERE/"test-axes-indexed-ranges.tsv.gz"
    payload=report.getvalue().encode()
    if write:
        path.write_bytes(gzip.compress(payload,mtime=0))
    elif gzip.decompress(path.read_bytes())!=payload:
        raise ValueError("indexed range ledger differs")
    print(f"570 indexed ranges under 50 native requirements and 158 scenarios: {dict(sorted(counts.items()))}")


def run_tests():
    bun = shutil.which("bun")
    assert bun and command([bun,"--version"]).strip()==b"1.4.4"
    groups=json.loads((HERE/"test-axes-case-runs.json").read_text())
    with tempfile.TemporaryDirectory(prefix="puni-test-axes-cases-") as tmp:
        for group in groups.values():
            path=ROOT/group["path"]
            assert hashlib.sha256(path.read_bytes()).hexdigest()==group["sourceSha256"]
            report=Path(tmp)/"suite.xml"
            args=[bun,"test","--preload","./tools/test/scratch/preload.ts","--timeout=20000","--reporter=junit","--reporter-outfile="+str(report),str(path)]
            if group["pattern"]:
                args+=["-t",group["pattern"]]
            command(args)
            tree=ET.parse(report).getroot()
            passed=[node.get("name") for node in tree.iter("testcase") if node.find("skipped") is None]
            assert tree.get("failures")=="0" and passed==group["passed"]
            assert int(tree.get("assertions"))==group["assertions"]
            print(f"{len(passed)} passed, {group['assertions']} assertions: {group['path']}")
        folder=Path(tmp)/"fault"
        folder.mkdir()
        owner=ROOT/"libs/shared/domain/test-levels/src"
        shutil.copy(owner/"index.test.ts",folder)
        src=(owner/"index.ts").read_text()
        faults=[
            ("  if (facts.conformanceFiles.has(path)) return 'conformance';","",3),
            ("  if (path.endsWith('.db.test.ts')) return 'api';","",1),
            ("  throw new Error(`${path} matches no row of the level-selection table`);","  return 'unit';",1),
        ]
        for old,new,failures in faults:
            assert src.count(old)==1
            (folder/"index.ts").write_text(src.replace(old,new))
            proc=subprocess.run([bun,"test","--reporter=junit","--reporter-outfile="+str(report),"index.test.ts"],cwd=folder,capture_output=True)
            assert proc.returncode==1 and int(ET.parse(report).getroot().get("failures"))==failures
        (folder/"index.ts").write_text(src)
        command([bun,"test","index.test.ts"],cwd=folder)
        print("Three classifier faults refused; restored file passed.")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write",action="store_true")
    parser.add_argument("--tests",action="store_true")
    args=parser.parse_args()
    review(args.write)
    if args.tests:
        run_tests()
