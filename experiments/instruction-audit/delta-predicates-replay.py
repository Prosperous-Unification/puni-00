"""Validate original delta readings and exercise both generations of the step resolver offline."""
import argparse
from collections import Counter, defaultdict
import csv
from functools import cache
import gzip
from hashlib import sha1, sha256
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
PARSER = "5bd1bee1ec6e004520612bfd229f3d54717715a6"
DOMAIN = "libs/wbs/domain/domain/src/"
CHANGE = "accept-padded-step-reference-aliases"
PATH = f"openspec/changes/{CHANGE}/specs/wbs-domain/spec.md"
PATHS = re.compile(r"openspec/changes/(?!archive/)[^/]+/specs/(?:[^/]+/)+spec\.md$")
OPEN = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")


@cache
def blob(path, revision=BASE):
    return subprocess.check_output(["git", "-C", REPO, "show", f"{revision}:{path}"])


def tsv(name):
    with gzip.open(HERE/name, "rt") as stream:
        return list(csv.DictReader(stream, delimiter="\t"))


def sections(text):
    structure = [(0, 0, "")]
    heading = scenario = 0
    phase = fence = ""
    for line, content in enumerate(text.splitlines(), 1):
        marker = OPEN.match(content)
        if marker:
            if not fence:
                fence = marker[1]
            elif marker[1].startswith(fence) and not marker[2].strip():
                fence = ""
        elif not fence:
            if re.match(r"^#{1,2}\s", content):
                heading = scenario = 0
                phase = ""
            elif re.match(r"^###\s+Requirement\s*:", content, re.I):
                heading, scenario, phase = line, 0, ""
            elif re.match(r"^####\s+Scenario\s*:", content, re.I):
                scenario, phase = line, ""
            elif marker := re.match(r"^\s*[-*] \*\*(?:AND )?(GIVEN|WHEN|THEN)\*\*", content, re.I):
                phase = marker[1].upper()
        structure.append((heading, scenario, phase))
    return structure


def inventory(ledger):
    with (HERE/"files.tsv").open() as stream:
        specs = {r["file_id"]:r for r in csv.DictReader(stream, delimiter="\t")
                 if r["snapshot"]=="baseline" and PATHS.fullmatch(r["path"])}
    claims = defaultdict(dict)
    with gzip.open(HERE/"claims.tsv.gz", "rt") as stream:
        for row in csv.DictReader(stream, delimiter="\t"):
            if row["file_id"] in specs:
                claims[row["file_id"]][(row["start_byte"],row["end_byte"])] = row
    old = {(r["file_id"],r["start_byte"],r["end_byte"]):r for r in tsv("delta-additional.tsv.gz")}
    reviewed = defaultdict(list)
    covered = set()
    with gzip.open(ledger, "rt") as stream:
        for r in csv.DictReader(stream, delimiter="\t"):
            fid, b, e = r["file_id"], r["start_byte"], r["end_byte"]
            if (fid,b,e) in covered:
                raise ValueError("duplicate original locator")
            loc = claims[fid][(b,e)]
            if (r["path"]!=specs[fid]["path"] or r["initial_class"]!=loc["class"] or
                (r["first_line"],r["last_line"])!=(loc["start_line"],loc["end_line"]) or
                r["previous_delta_coverage"]!=old[(fid,b,e)]["coverage"]):
                raise ValueError(f"source locator differs at {fid}:{b}")
            if r["status"] in {"human-decision","mixed-or-incomplete-oracle","historical-unverified"}:
                required = {"human-decision":"J","mixed-or-incomplete-oracle":"P","historical-unverified":"U"}[r["status"]]
                if r["class"] != required: raise ValueError(f"Promoted unresolved judgment or history at {fid}:{b}")
            if r["class"] not in {"M","J","P","U"} or not r["oracle"] or not r["status"]:
                raise ValueError(f"unqualified decision at {fid}:{b}")
            for owner in r["owners"].split(";"):
                path, number = owner.rsplit(":",1)
                if not 0 < int(number) <= len(blob(path).splitlines()):
                    raise ValueError(f"unknown owner {owner}")
            reviewed[fid].append(r)
            covered.add((fid,b,e))
    output = io.StringIO()
    writer = csv.writer(output, delimiter="\t", lineterminator="\n")
    writer.writerow("file_id path original_spans original_indexed requirements scenarios reviewed_ranges reviewed_requirements reviewed_scenarios prior_indexed_reviewed".split())
    for fid, file in sorted(specs.items(), key=lambda it:it[1]["path"]):
        source = blob(file["path"])
        header = b"blob " + str(len(source)).encode() + b"\x00"
        if sha1(header + source).hexdigest() != file["git_blob"]:
            raise ValueError(f"Incorrect frozen source {file['path']}")
        structure = sections(source.decode())
        all_req = {h for h,s,p in structure if h}; all_scen = {s for h,s,p in structure if s}
        req = set(); scen = set()
        entries = reviewed[fid]
        if sum(r["review_basis"]=="per-file-outcome" for r in entries)!=1:
            raise ValueError(f"missing unique reviewed file outcome in {file['path']}")
        for r in entries:
            h,s,phase=structure[int(r["first_line"])]
            if (h,s)!=(int(r["requirement_line"]),int(r["scenario_line"])):
                raise ValueError(f"wrong enclosing requirement/scenario at {r['path']}:{r['first_line']}")
            if r["review_basis"]!="normative-contrast" and (not s or phase!="THEN"):
                raise ValueError(f"expected outcome context at {r['path']}:{r['first_line']}")
            if h: req.add(h)
            if s: scen.add(s)
        indexed=sum(old.get((fid,b,e),{}).get("coverage")=="indexed" for b,e in claims[fid])
        writer.writerow([fid,file["path"],len(claims[fid]),indexed,len(all_req),len(all_scen),len(entries),
                         len(req),len(scen),sum(r["previous_delta_coverage"]=="indexed" for r in entries)])
    return output.getvalue().encode()


def revision(folder, rev, *paths):
    with tempfile.TemporaryFile() as archive:
        subprocess.run(["git","-C",REPO,"archive",rev,*paths],stdout=archive,check=True)
        archive.seek(0)
        with tarfile.open(fileobj=archive) as source:
            source.extractall(folder,filter="data")


def corrected(source):
    pairs = [
        ("The step-reference resolver SHALL accept an ordinal alias with one or more leading zeroes when its positive ordinal and immutable step code name the same step in the current project address space. It SHALL continue accepting the unpadded alias and code-only reference, and SHALL return the existing code-only canonical reference. Zero, out-of-range ordinals, unsafe integers and mismatched ordinal/code pairs SHALL remain refused. The address revision requirement SHALL remain in force.",
         "At the current address revision the resolver SHALL accept code-only references and matching positive ordinals, padded or unpadded. Refuse zero, unsafe, out-of-range and mismatched ordinals. This release returned code-only output until the [successor](https://github.com/Prosperous-Unification/puni-00/blob/646f8bdd175eeb6d70ae7931bf122c8c55404ec1/openspec/changes/sortable-step-references/specs/wbs-domain/spec.md) changed its spelling."),
        ("it returns that step node ID and canonical reference `010.impl`",
         "it returns the same step node ID as `010.impl` and `010.s2-impl`"),
    ]
    for old,new in pairs:
        if source.count(old)!=1: raise ValueError(f"misplaced edit {old}")
        source=source.replace(old,new)
    return source


def prove(bun, live):
    with tempfile.TemporaryDirectory(prefix="delta-predicates-") as directory:
        root=Path(directory)
        old,now,home=[root/p for p in ("parser","current","home")]
        for path in (old,now,home): path.mkdir()
        cli=REPO/"node_modules/@fission-ai/openspec/bin/openspec.js"
        env={"HOME":str(home),"PATH":os.defpath,"XDG_DATA_HOME":str(home/"data"),"XDG_CONFIG_HOME":str(home/"config"),
             "OPENSPEC_TELEMETRY":"0","NO_COLOR":"1"}
        def run(folder,*argv,code=0):
            proc=subprocess.run([bun,*argv],cwd=folder,env=env,capture_output=True,text=True)
            if proc.returncode!=code: raise ValueError(f"unexpected status {proc.returncode} in {argv[:2]}: {proc.stderr[-1200:]}")
            return proc
        if run(now,"--version").stdout.strip()!="1.4.4" or run(now,cli,"--version").stdout.strip()!="1.14.3":
            raise ValueError("requires Bun 1.4.4 and OpenSpec 1.14.3")
        revision(old,PARSER,DOMAIN)
        revision(now,BASE,DOMAIN,"libs/shared/adapters/ui-core-01/src","openspec/config.yaml","openspec/schemas",f"openspec/changes/{CHANGE}","openspec/changes/sortable-step-references","openspec/changes/design-system-foundation")
        (now/"node_modules").symlink_to(REPO/"node_modules",target_is_directory=True)
        program="""
        import assert from 'node:assert/strict';
        import {resolveStepReference} from './libs/wbs/domain/domain/src/step-reference.ts';
        const historic = process.argv[1] === 'parser';
        let cases = 0;
        for (const count of [3,12]) {
          const codes = Array.from({length:count},(_,i)=>['plan','impl','review'][i] ?? 'extra-'+i);
          const steps=codes.map((code,i)=>({id:'step-'+i,code,position:i+1}));
          const space={workItems:[{id:'leaf',number:'010',isLeaf:true}],steps};
          for (const [index,code] of codes.entries()) {
            const ordinal = index+1;
            const expected = historic ? '010.'+code : '010.s'+String(ordinal).padStart(String(count).length,'0')+'-'+code;
            for (const input of ['010.'+code,'010.s'+ordinal+'-'+code,'010.s0'+ordinal+'-'+code]) {
              assert.deepEqual(resolveStepReference(input,space),{ok:true,ref:{workItemId:'leaf',stepId:'step-'+index},reference:expected});
              cases++;
            }
          }
          for (const [input,reason] of [['010.s02-plan','alias_mismatch'],['010.s00-impl','malformed'],['010.s999999999999999999999-impl','malformed'],['010.s99-impl','alias_mismatch']]) {
            assert.deepEqual(resolveStepReference(input,space),{ok:false,reason}); cases++;
          }
        }
        console.log(cases);
        """
        def benchmark(folder):
            return run(folder,"-e",program,"parser" if folder==old else "current").stdout.strip()
        if benchmark(old)!="53" or benchmark(now)!="53":raise ValueError("incomplete resolver benchmark")
        path=now/(DOMAIN+"step-reference.ts")
        source=path.read_text()
        good="return `${number}.s${String(ordinal).padStart(String(stepCount).length, '0')}-${code}`;"
        if source.count(good)!=1:raise ValueError("formatter substitution not unique")
        path.write_text(source.replace(good,"return `${number}.${code}`;"))
        failed=run(now,"-e",program,"current",code=1)
        if not all(x in failed.stderr for x in ["AssertionError","010.s1-plan","010.plan"]):
            raise ValueError("benchmark did not detect historical spelling")
        path.write_text(source)
        if benchmark(now)!="53":raise ValueError("failed to restore")
        suites=run(now,"test",DOMAIN+"step-reference.test.ts",DOMAIN+"workday.test.ts")
        match=re.search(r"\b(\d+) pass\b",suites.stderr)
        if not match:raise ValueError("no suite pass count")
        separate=run(now,"test",DOMAIN+"workday.test.ts","-t","reports an offset beyond Date")
        if "1 pass" not in separate.stderr:raise ValueError("calendar error type control absent")
        vocabulary_dir = "libs/shared/adapters/ui-core-01/src/"
        css = now/(vocabulary_dir+"vocabulary.css")
        clean_css = css.read_text()
        reference = "--color-background: var(--background);"
        mixed = "--color-background: color-mix(in srgb, var(--background) 50%, red);"
        def strict_values():
            script = r"""
              import {readCustomProperties} from './libs/shared/adapters/ui-core-01/src/testing';
              const css = await Bun.file('./libs/shared/adapters/ui-core-01/src/vocabulary.css').text();
              const fields = readCustomProperties(css, '@theme inline');
              if (!fields.size) throw Error('required a nonempty theme');
              for (const [name, value] of fields)
                if (!/^var\((--[a-z0-9-]+)\)$/.test(value)) console.log(name);
            """
            return run(now,"-e",script).stdout.strip()
        def vocabulary():
            output = run(now,"test",vocabulary_dir+"vocabulary.test.ts")
            if "3 pass" not in output.stderr: raise ValueError("vocabulary suite did not pass")
        radius_exceptions = ["--radius-sm", "--radius-md", "--radius-xl"]
        if clean_css.count(reference)!=1 or strict_values().splitlines()!=radius_exceptions:
            raise ValueError("unexpected baseline vocabulary exceptions")
        vocabulary()
        css.write_text(clean_css.replace(reference,mixed))
        vocabulary()
        if strict_values().splitlines()!=["--color-background",*radius_exceptions]:
            raise ValueError("audit oracle missed the mixed literal")
        css.write_text(clean_css)
        vocabulary()
        if strict_values().splitlines()!=radius_exceptions:raise ValueError("failed to restore CSS")
        def validation(change):
            answer=json.loads(run(now,cli,"validate",change,"--json").stdout)
            receipt=[(entry["id"],entry["valid"],entry["issues"]) for entry in answer["items"]]
            if receipt!=[(change,True,[])]:raise ValueError(f"unexpected diagnostics {receipt}")
            return receipt
        before=validation(CHANGE)
        draft=now/PATH; edited=corrected(draft.read_text())
        if live and edited!=(REPO/PATH).read_text():raise ValueError("unexpected working edit")
        draft.write_text(edited)
        if validation(CHANGE)!=before:raise ValueError("OpenSpec diagnostics changed")
        ui_change="design-system-foundation"
        original_ui=validation(ui_change)
        prior=blob("apps/wbs/fe-01/src/styles.css","a1a33b2ccc3751c18996b74ef9a5143398bb86ba").decode()
        radius_lines=[line.strip() for line in clean_css.splitlines() if line.strip().startswith("--radius-")]
        if len(radius_lines)!=4 or not all(prior.count(line)==1 for line in radius_lines):
            raise ValueError("WBS historical radius bindings differ")
        subprocess.run(["git","apply","--directory="+str(now.relative_to(root)),
                        "-"],cwd=root,check=True,
                       input=gzip.decompress((HERE/"delta-predicates-vocabulary.patch.gz").read_bytes()))
        owner=vocabulary_dir+"vocabulary.test.ts"
        for path in (owner,"openspec/changes/"+ui_change+"/specs/ui-core/spec.md"):
            if live:
                expected=(now/path).read_bytes()
                working=(REPO/path).read_bytes()
                if path==owner:
                    # A later checks-only edit inserted one selector/media regression before this test.
                    marker=b"  it('keeps the file to the one theme block'"
                    start=expected.index(marker)
                    end=working.index(marker)
                    if sha256(working[start:end]).hexdigest()!="19ebdceafadf9b63f8386b576ea58c71bcc468bc0305a2e064339eb739da1803":
                        raise ValueError("unexpected selector/media regression bytes")
                    working=working[:start]+working[end:]
                if expected!=working:
                    raise ValueError(f"working tree differs from patched baseline at {path}")
        if validation(ui_change)!=original_ui:raise ValueError("UI OpenSpec diagnostics changed")
        vocabulary()
        faults={
            "mixed_literal":clean_css.replace(reference,mixed),
            "swapped_fonts":clean_css.replace("var(--font-body)","var(--SWAP)").replace("var(--font-display)","var(--font-body)").replace("var(--SWAP)","var(--font-display)"),
            "radius_offset":clean_css.replace("calc(var(--radius) - 4px)","calc(var(--radius) - 3px)"),
            "shadowed_literal":clean_css.replace(reference,"--color-background: red;\n  "+reference),
            "declaration_free_theme":clean_css.replace("@theme inline {","@theme inline;\n@theme inline {"),
        }
        for fault,altered in faults.items():
            if altered==clean_css:raise ValueError(f"fault did not edit CSS: {fault}")
            css.write_text(altered)
            failure=run(now,"test",owner,"-t","binds every utility",code=1)
            if "1 fail" not in failure.stderr or "binds every utility" not in failure.stderr:
                raise ValueError(f"failed for unexpected reason: {fault}")
            css.write_text(clean_css)
            vocabulary()
        return {"resolver_cases_each_stage":53,"old_formatter_in_new_stage":"assertion failed; restored 53/53",
                "two_owning_suites_passed":int(match[1]),"vocabulary":{"baseline_non_var_values":radius_exceptions,
                "original_owner_with_mixed_literal":"3/3 passed; independent strict reading detected fourth exception",
                "historical_radius_bindings":radius_lines,"revised_owner_individually_failed":list(faults),
                "after_each_restoration":"3/3 passed"},"openspec":before+original_ui}



if __name__=="__main__":
    cmd=argparse.ArgumentParser(description=__doc__)
    cmd.add_argument("--bun");cmd.add_argument("--check-live",action="store_true")
    cmd.add_argument("--ledger",type=Path,default=HERE/"delta-predicates-claims.tsv.gz")
    cmd.add_argument("--write-counts",action="store_true")
    args=cmd.parse_args()
    receipt=HERE/"delta-predicates-files.tsv.gz"
    content=inventory(args.ledger)
    if args.write_counts: receipt.write_bytes(gzip.compress(content,mtime=0))
    elif gzip.decompress(receipt.read_bytes())!=content:raise ValueError("per-file denominators differ")
    print("Verified",len(content.splitlines())-1,"delta file inventories")
    if args.bun:print(json.dumps(prove(str(Path(args.bun).resolve()),args.check_live),indent=2))
