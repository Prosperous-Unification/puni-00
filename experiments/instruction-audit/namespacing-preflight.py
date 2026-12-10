"""Verify the original preflight against the executable queries and the CI migration fixture."""

import argparse
from collections import Counter, defaultdict
import csv
import gzip
import io
import re
import shlex
import tempfile
from pathlib import Path
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DOC = Path("openspec/changes/repo-namespacing/preflight-inventory.md")
SCRIPT = DOC.with_name("read-preflight.sh")
FIXTURE = Path("tools/tool-devsync/fixtures/namespaced-migrations.tsv")
BEFORE = "6ca89944d37ee1bdaed7f7290df0fc4272847d81"
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"


def read_section(key):
    return subprocess.check_output(["bash", SCRIPT, key], cwd=ROOT).decode().splitlines()


def git_source(revision, name):
    return subprocess.check_output(["git", "show", f"{revision}:{name}"], cwd=ROOT).decode()


def check_queries(original, owners):
    def fence(heading):
        start = original.index("```text", original.index("## "+heading)) + 1
        return start, original[start:original.index("```",start)]

    start, published = fence("Depth-sensitive app/library configuration")
    configs = [line.split("\t") for line in read_section("configs")]
    by_folder = defaultdict(set)
    for path, prop, value in configs:
        folder, name = path.rsplit("/",1)
        by_folder[folder].add(name)
        assert value.startswith("../../../../" if "supervisor-protocol" in path else "../../")
    assert len(configs) == len(set(map(tuple,configs))) == 148
    assert sum(map(len,by_folder.values())) == 72 and len(by_folder) == len(published) == 18
    for index, line in enumerate(published, start+1):
        folder, names = line.split(None,1)
        assert sorted(by_folder[folder]) == sorted(names.split(", "))
        owners[index] = (str(SCRIPT),"configs: every published filename matches a parent-relative setting in its project.")
    kinds = Counter("alias" if p.startswith("compilerOptions.paths.") else p for _,p,_ in configs)
    assert kinds == {"$schema":18,"extends":17,"compilerOptions.outDir":37,"alias":76}
    aliases = defaultdict(dict)
    for path,prop,value in configs:
        if prop.startswith("compilerOptions.paths."):
            aliases[path][prop]=value
    assert set(aliases) == {"apps/fe-01/"+p for p in ("tsconfig.json","tsconfig.app.json","tsconfig.spec.json","tsconfig.e2e.json")}
    assert all(len(a)==19 and a==next(iter(aliases.values())) for a in aliases.values())
    assert ["apps/be-01/tsconfig.tools.json","compilerOptions.outDir","../../dist/out-tsc-tools"] in configs
    start, published = fence("Cross-project relative reads")
    reads = read_section("reads")
    assert Counter(published) == Counter(reads) and len(reads)==94 and len(set(reads))==87
    for index in range(start+1,start+1+len(published)):
        owners[index] = (str(SCRIPT),"reads: the AST reader reproduced this project, source and target including its multiplicity.")
    # These are the original commands, executed on tracked bytes from before the move.
    with tempfile.TemporaryDirectory() as scratch:
        archive = subprocess.run(["git","archive",BEFORE,"--","apps","libs","tools","bin",".github",
                                  "package.json",".gitignore"],cwd=ROOT,stdout=subprocess.PIPE,check=True)
        subprocess.run(["tar","-x","-C",scratch],input=archive.stdout,check=True)
        paths=set(read_section("tokens"))
        for name in ("apps/fe-01/vite.config.ts", "apps/fe-01/vitest.config.ts"):
            assert name in paths and "../../libs/" in (Path(scratch) / name).read_text()
        outsiders=set()
        for mode, command, count, unique_extra in zip(("selectors","targets"),
                (x for x in original if x.startswith("rg -n --hidden")), (27,60),(5,22),strict=True):
            rows=subprocess.check_output(shlex.split(command),cwd=scratch).decode().splitlines()
            assert len(rows)==count and sorted(rows)==sorted(read_section(mode))
            extra={line.split(":",1)[0] for line in rows} - paths
            assert len(extra)==unique_extra
            outsiders.update(extra)
        assert len(outsiders)==23 and {"package.json","bin/h2puni-gate-steps.sh"} <= outsiders
        command, = [x for x in original if x.startswith("rg -n '")]
        matches=subprocess.check_output(shlex.split(command),cwd=scratch).decode().splitlines()
        for line in original[382:386]:
            site,description=line.split(None,1)
            literal=description.split(" -> ")[0]
            assert any(m.startswith(site+":") and literal in m for m in matches)
    facade=git_source(BEFORE,"tools/tool-remote-scripts/src/lib/deploy-contract.ts")
    for line in original[768:771]:
        name,printed = line.split(" = ")
        declaration=re.search(r"export const "+name+r": Record<[^>]+> = (\{[^}]+\})",facade)
        assert declaration and re.findall(r"(be|gw|fe): ([^,}\s]+)",declaration[1])==re.findall(r"(be|gw|fe): ([^,}\s]+)",printed)
    assert "PORT=3300" in git_source(BEFORE,"apps/mcp-01/.env.example").splitlines()
    assert "port: Number(process.env['PORT'] ?? 4200)," in git_source(BEFORE,"apps/fe-01/vite.config.ts")


def verify():
    original = subprocess.check_output(["git", "show", f"{BASE}:{DOC}"], cwd=ROOT).decode().splitlines()
    owners = {}
    for key, title, count in [
        ("projects","Project roots, Nx identities and tags",31),
        ("tokens","Workspace-root path token consumers",288),
        ("documents","Documentation path references",41),
        ("aliases","Alias keys",51),
        ("migrations","Migration path/blob manifest",124),
    ]:
        header = original.index("## " + title)
        start = original.index("```text",header)+1
        end = original.index("```",start)
        captured = original[start:end]
        output = subprocess.check_output(["bash", SCRIPT, key], cwd=ROOT)
        rows = output.decode().splitlines()
        assert len(rows) == len(set(rows)) == len(captured) == count
        if key == "tokens":
            # The archived list placed label-mismatch.test.ts on the other side of one neighbor.
            assert sorted(captured) == rows and sum(a != b for a,b in zip(captured,rows,strict=True)) == 2
        elif key == "migrations":
            assert output == (ROOT / FIXTURE).read_bytes()
            assert [row.replace(" apps/be-01/drizzle/","\t",1) for row in captured] == rows
            first = subprocess.check_output(["git","ls-tree","-r","--format=%(objectname)%x09%(path)",
                                            BEFORE+":apps/be-01/drizzle"], cwd=ROOT).decode().splitlines()
            assert len(first) == 92 and set(first).issubset(rows)
        else:
            assert captured == rows
        owner = str(FIXTURE if key == "migrations" else SCRIPT)
        for line in range(start+1,end+1):
            owners[line] = (owner,f"{key}: the published row is in the independently reproduced {count}-row set.")
    check_queries(original,owners)
    return owners,original


def prose(original, row):
    line, offset = int(row["start_line"]), int(row["start_byte"])
    script = str(SCRIPT)
    if original[line-1].startswith(("#", "```")):
        return "X", str(DOC), "Structural section or fence delimiter in the published inventory."
    if offset == 40:
        return "H", BEFORE, "The pre-move commit and publication 35677e3e6 are dated September 14. Later additions to the migration ledger have a separate identity."
    if offset in (132,33785):
        return "H", "openspec/changes/repo-namespacing/tasks.md", "The handoff designates its comparison input. CI now reads the authenticated migration fixture."
    if offset == 318:
        return "H", "openspec/changes/repo-namespacing/verify.md", "The journal reports agreement of the enumerator and Nx. The pinned Git manifests independently reproduce 31 entries, including the nested supervisor."
    if offset == 443:
        return "R", "35677e3e6:tools/tool-devsync/src/workspace-projects.test.ts", "The publication added the explicit application/library root-name fixture and its comparison."
    if line in (45,47,48,49) or offset == 182:
        if offset == 3416:
            return "M", script, "All four exclusions apply to the source search. The separate document search covers docs Markdown. It does not re-inventory every excluded directory."
        return "M", script, "The pinned token query reproduces file membership, including comments and tests, with no classification of runtime use."
    if line == 343:
        return "J", str(DOC), "The author groups consumers by operational responsibility. Path matching establishes membership only."
    if line in (347,349,372,373,374,375):
        return "R", "tools/tool-devsync/workspace-inventory.mjs", "JSONC traversal reproduced the exact files, property families, values and frontend alias repetitions."
    if offset in (18807,18898):
        return "M", script, "The predicate requires a parent-relative string. Sibling references travel with their config; workspace-root tokens use the separate search."
    if line in (380,383,384,385,386,393,396):
        return "M", str(Path(__file__).resolve().relative_to(ROOT)), "Running the original non-JSON search in the Git snapshot found the four cited path/line/literal triples. The list is a selection."
    if line == 389:
        return "M", script, "Vite/Vitest readers carry workspace-root references; the path scan proves file membership rather than enumerating every value."
    if line in (390,391,476):
        return "M", "tools/tool-devsync/src/outside-path-literals.ts", "The source reader resolves selected literals outside their project and preserves repeats. The coverage gate compares the deduplicated target paths with test inputs."
    if line == 401 or line == 402 or offset in (22281,22310):
        return "M", script, "The document query selects the 41 tracked Markdown documents with a matching root token, including historical material."
    if line == 403:
        return "J", str(DOC), "Deciding whether a reference should be updated requires understanding its purpose and date."
    if line == 458 or line in (462,463):
        return "M", script, "The original searches on pinned files returned 27 and 60 matching lines. File membership differs from the path-token search."
    if line in (466,467,468) or offset == 24024:
        return "H", str(DOC), "The handoff assigns these invocation sites to the historical move. Lexical selector matches include non-command text."
    if offset == 24073:
        return "H", script, "The recorded selectors include test code, refusals and comments. The reproduced matches retain their paths and line contents."
    if offset == 24309:
        return "M", script, "Contradicted. The two selector queries find 23 distinct files absent from the token list, including the root package manifest."
    if line == 577:
        return "M", "tools/tool-devsync/src/repo-namespacing-handoff.test.ts", "The handoff pins public alias identities and verifies tracked destinations. The historical query lists the original 51 keys."
    if offset == 33722:
        return "M", str(FIXTURE), "Recomputed Git blob identities bind the 124 roster entries across the rename."
    if line == 766:
        return "X", str(DOC), "Introduces the deployment-identity excerpt."
    if line in (769,770,771):
        return "R", "tools/tool-remote-scripts/src/lib/deploy-contract.ts", "All three tier/value pairs match the pinned exported mapping."
    if line in (772,773):
        owner="apps/mcp-01/.env.example" if line==772 else "apps/fe-01/vite.config.ts"
        return "R", BEFORE+":"+owner, "Pinned development configuration supplies the exact port."
    if line == 776:
        return "M", str(DOC), "The port and name tuples have source owners. The wider no-change obligation includes routing, storage, filenames and registry identities; the port probe alone cannot prove it."
    raise ValueError(f"Unclassified original range at byte {offset}, line {line}")


def ledger():
    owners,original = verify()
    with (HERE / "files.tsv").open() as entries:
        ident, = [r["file_id"] for r in csv.DictReader(entries,delimiter="\t") if
                  r["snapshot"] == "baseline" and r["path"] == str(DOC)]
    stream = io.StringIO()
    records = csv.writer(stream,delimiter="\t",lineterminator="\n")
    records.writerow("file_id start_byte end_byte first_line last_line scope owner observation class initial".split())
    with gzip.open(HERE / "claims.tsv.gz","rt") as entries:
        for row in csv.DictReader(entries,delimiter="\t"):
            first, last = int(row["start_line"]), int(row["end_line"])
            if row["file_id"] != ident:
                continue
            if first in owners and first == last:
                owner, reading = owners[first]
                kind = "R"
            else:
                kind, owner, reading = prose(original,row)
            grade = "partial" if first == 776 else "qualified"
            records.writerow([ident,row["start_byte"],row["end_byte"],first,last,grade,owner,reading,kind,row["class"]])
    return stream.getvalue().encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args=parser.parse_args()
    payload=ledger()
    path=HERE / "namespacing-preflight-claims.tsv.gz"
    if args.write:
        path.write_bytes(gzip.compress(payload,mtime=0))
    assert gzip.decompress(path.read_bytes()) == payload
    print(f"31 projects, 288 token files, 72 config files, 41 documents, 94 outside references, 51 aliases and 124 migrations. {len(payload.splitlines())-1} ranges.")
