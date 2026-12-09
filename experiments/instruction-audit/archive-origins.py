"""Replay archived Markdown lineage and qualified semantic equivalents against pinned Git bytes."""
import argparse
import bisect
from collections import Counter, defaultdict
import csv
from difflib import SequenceMatcher
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

REV = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
FOLDER = Path(__file__).resolve().parent
ARCHIVE = "openspec/changes/archive/"


def git(*arguments):
    return subprocess.check_output(["git", *arguments])


def rows(path):
    with (gzip.open(path, "rt") if str(path).endswith(".gz") else open(path)) as stream:
        yield from csv.DictReader(stream, delimiter="\t")


def tree(revision, path):
    entries = {}
    for record in git("ls-tree", "-rz", revision, "--", path).split(b"\0"):
        if record:
            header, name = record.split(b"\t", 1)
            mode, kind, oid = header.decode().split()
            if kind == "blob" and mode in {"100644", "100755"}:
                entries[name.decode()] = oid
    return entries


class Blobs:
    def __init__(self):
        self.reader = subprocess.Popen(["git", "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        self.cache = {}

    def read(self, oid):
        if oid not in self.cache:
            self.reader.stdin.write(oid.encode() + b"\n")
            self.reader.stdin.flush()
            header = self.reader.stdout.readline().decode().split()
            if len(header) != 3 or header[1] != "blob":
                raise ValueError("missing Git blob " + oid)
            content = self.reader.stdout.read(int(header[2]))
            if self.reader.stdout.read(1) != b"\n":
                raise ValueError("invalid git cat-file stream")
            self.cache[oid] = content
        return self.cache[oid]

    def close(self):
        self.reader.stdin.close()
        if self.reader.wait() != 0:
            raise ValueError("git cat-file did not finish")


def boundaries(content):
    return [0, *(match.end() for match in re.finditer(b"\n", content)), len(content)]


def span_key(row):
    return row["file_id"] + ":" + row["start_byte"] + "-" + row["end_byte"]


def starting_commits(paths):
    found = {}
    commits = git("log", "--topo-order", "--format=commit %H %P", "--diff-filter=A",
                  "--no-renames", "--name-only", REV, "--", ARCHIVE).decode().splitlines()
    for line in commits:
        if line.startswith("commit "):
            _, commit, *parents = line.split()
        elif line in paths:
            if line in found:
                raise ValueError("archive path has multiple introductions: " + line)
            found[line] = commit, parents
    if set(found) != paths:
        raise ValueError("missing archived path introduction")
    return found


def predecessor(f, birth, parents, trees, deleted):
    path = f["path"]
    retired, rel = path[len(ARCHIVE):].split("/", 1)
    candidate = "openspec/changes/" + re.sub(r"^\d{4}-\d\d-\d\d-", "", retired) + "/" + rel
    matches = []
    for parent in parents:
        if parent not in trees:
            trees[parent] = tree(parent, "openspec/changes")
        if candidate in trees[parent]:
            matches.append((parent, candidate, trees[parent][candidate], "same-change-path"))
    exact = [m for m in matches if m[2] == f["git_blob"]]
    if len(exact) == 1:
        return exact[0]
    if not matches:
        for parent in parents:
            key = (parent, birth)
            if key not in deleted:
                deleted[key] = git("diff-tree", "-r", "--no-renames", "--diff-filter=D", "--name-only",
                                   "-z", parent, birth, "--", "openspec/changes").decode().split("\0")
            for old in deleted[key]:
                parts = old.split("/", 3)
                if (len(parts) == 4 and parts[2] != "archive" and parts[3] == rel
                        and trees[parent].get(old) == f["git_blob"]):
                    matches.append((parent, old, f["git_blob"], "unique-deleted-role-and-blob"))
    if len(matches) == 1:
        return matches[0]
    return "", "", "", "ambiguous-parent" if matches else "no-parent-source"


def equal_blocks(old, current):
    if old == current:
        return [(0, len(current), 0)]
    before, after = old.splitlines(keepends=True), current.splitlines(keepends=True)
    a, b = [0], [0]
    for line in before:
        a.append(a[-1] + len(line))
    for line in after:
        b.append(b[-1] + len(line))
    return [(b[j], b[j+n], a[i]) for i, j, n in SequenceMatcher(None, before, after, autojunk=False).get_matching_blocks() if n]


def normative_contexts(content):
    # Fenced examples and block comments are never treated as requirement/scenario headers.
    headings = []
    fence, comment = None, False
    offsets = boundaries(content)
    for line_no, raw in enumerate(content.splitlines()):
        line = raw.strip()
        if fence:
            if re.fullmatch(re.escape(fence[:1]) + b"{" + str(len(fence)).encode() + b",}", line):
                fence = None
            continue
        match = re.match(rb"^ {0,3}(`{3,}|~{3,})", raw)
        if match:
            fence = match[1]
            continue
        if comment:
            comment = b"-->" not in line
            continue
        if b"<!--" in line:
            comment = b"-->" not in line.split(b"<!--", 1)[1]
            if line.startswith(b"<!--"):
                continue
        match = re.match(rb"^(#{2,4}) (.+?)\s*$", raw)
        if match:
            headings.append((offsets[line_no], len(match[1]), match[2]))
    headings.append((len(content), 2, b""))
    sections = []
    req, intro, op = None, None, None
    for (start, depth, name), (end, _, _) in zip(headings, headings[1:]):
        if depth == 2:
            req = intro = None
            op = name
        if depth == 3:
            req = name if name.startswith(b"Requirement: ") else None
            intro = content[start:end].rstrip(b"\r\n")
        if req is None or op not in (b"Requirements", b"ADDED Requirements", b"MODIFIED Requirements"):
            continue
        if depth == 3 or (depth == 4 and name.startswith(b"Scenario: ")):
            block = content[start:end].rstrip(b"\r\n")
            sections.append((start, start + len(block), req, intro, name, hashlib.sha256(block).digest(), op))
    return sections


def semantic_key(section, capability, start, end):
    lo, _, req, intro, name, blockhash, _ = section
    return capability, req, intro, name, blockhash, start-lo, end-lo


def spec_cap(path):
    match = re.fullmatch(r"openspec/(?:specs|changes/[^/]+/specs|changes/archive/[^/]+/specs)/(.+)/spec\.md", path)
    return match[1] if match else None


def main(destination):
    files = {r['file_id']: r for r in rows(FOLDER / 'files.tsv') if r['snapshot'] == 'baseline'}
    archive = {k: f for k, f in files.items() if f['role'] == 'archived-change' and f['path'].startswith(ARCHIVE)}
    current = {k: f for k, f in files.items() if not f['path'].startswith(ARCHIVE) and spec_cap(f['path'])}
    templates = {k: f for k, f in files.items() if re.fullmatch('openspec/schemas/[^/]+/templates/[^/]+\\.md', f['path'])}
    study = archive | current | templates
    all_claims = defaultdict(list)
    for r in rows(FOLDER / 'claims.tsv.gz'):
        if r['file_id'] in study:
            all_claims[r['file_id']].append(r)
    decisions = {}
    for r in rows(FOLDER / 'live-contract-claims.tsv'):
        decisions[span_key(r)] = (r['reviewed_class'], r['baseline_owners'])
    for r in rows(FOLDER / 'delta-contract-claims.tsv.gz'):
        decisions[r['span_id']] = (r['class'], r['baseline_owner'])
    receipts = {}
    for r in rows(FOLDER / 'markdown-receipts.tsv.gz'):
        if r['claim_id'].partition(':')[0] in archive:
            receipts[r['claim_id']] = r
    source_ids = defaultdict(list)
    for k, f in files.items():
        if not f['path'].startswith(ARCHIVE) and f['git_mode'] in {'100644', '100755'}:
            source_ids[f['git_blob']].append(k)
    blob = Blobs()
    normative, patterns = (defaultdict(list), defaultdict(list))
    try:
        for k, f in (current | templates).items():
            content = blob.read(f['git_blob'])
            if k in templates:
                for r in all_claims[k]:
                    lo, hi = (int(r['start_byte']), int(r['end_byte']))
                    fragment = content[lo:hi]
                    if len(fragment) >= 24 and len(fragment.split()) >= 4:
                        parts = f['path'].split('/')
                        patterns[parts[-1], fragment].append((span_key(r), parts[2]))
                continue
            sections = normative_contexts(content)
            for r in all_claims[k]:
                lo, hi = (int(r['start_byte']), int(r['end_byte']))
                for section in sections:
                    if section[0] <= lo < hi <= section[1]:
                        key = semantic_key(section, spec_cap(f['path']), lo, hi)
                        normative[key].append((span_key(r), f['path'], section[-1], content[lo:hi]))
                        break
        births = starting_commits({f['path'] for f in archive.values()})
        trees, deleted = ({}, {})
        bypath = {f['path']: f for f in files.values()}
        file_rows, span_rows = ([], [])
        counters = defaultdict(Counter)
        for k, f in archive.items():
            path = f['path']
            birth, parents = births[path]
            parent, old_path, oid, how = predecessor(f, birth, parents, trees, deleted)
            content = blob.read(f['git_blob'])
            before = blob.read(oid) if oid else b''
            blocks = equal_blocks(before, content) if oid else []
            block_starts = [m[0] for m in blocks]
            sections = normative_contexts(content) if spec_cap(path) else []
            archive_lines = content.splitlines()
            relation = 'same-blob' if oid == f['git_blob'] else 'changed-blob' if oid else how
            retired, rel = path[len(ARCHIVE):].split('/', 1)
            meta = bypath.get(ARCHIVE + retired + '/.openspec.yaml')
            cfg = re.search(b'(?m)^schema:\\s*([a-zA-Z0-9_-]+)\\s*$', blob.read(meta['git_blob'])) if meta else None
            schema = cfg[1].decode() if cfg else ''
            role = rel if rel in {'proposal.md', 'tasks.md', 'verify.md', 'design.md'} else 'delta-spec' if spec_cap(path) else 'other-attachment'
            counters['files'][relation] += 1
            file_rows.append([k, path, role, birth, parent, old_path, oid, how, relation, schema, ','.join(source_ids[f['git_blob']])])
            for r in all_claims[k]:
                if r['class'] != 'U':
                    continue
                lo, hi = (int(r['start_byte']), int(r['end_byte']))
                fragment = content[lo:hi]
                sid = span_key(r)
                position = bisect.bisect_right(block_starts, lo) - 1
                earlier = ('', '')
                if position >= 0:
                    a, b, at = blocks[position]
                    if hi <= b:
                        earlier = (at + lo - a, at + hi - a)
                if earlier[0] == '' and oid and (len(fragment) >= 40):
                    at = before.find(fragment)
                    if at >= 0 and before.find(fragment, at + 1) < 0:
                        earlier = (at, at + len(fragment))
                if earlier[0] != '':
                    assert before[earlier[0]:earlier[1]] == fragment
                equivalents = []
                for section in sections:
                    if section[0] <= lo < hi <= section[1]:
                        any_equal = normative.get(semantic_key(section, spec_cap(path), lo, hi), [])
                        equivalents = [(s, p) for s, p, op, body in any_equal if body == fragment and (op == b'Requirements' or op == section[-1])]
                        break
                # Main specs take precedence over active change proposals.
                equivalents.sort(key=lambda x: (not x[1].startswith('openspec/specs/'), x[1], x[0]))
                qualified = [(s, p, *decisions[s]) for s, p in equivalents if s in decisions and decisions[s][0] in {'R', 'M', 'J'} and decisions[s][1]]
                inherited = source = owner = ''
                if qualified and len({(c, o) for _, _, c, o in qualified}) == 1:
                    source, _, inherited, owner = qualified[0]
                    for locator in owner.split(' | '):
                        evidence_path, separator, line = locator.rpartition(':')
                        if not separator or evidence_path not in bypath or (not line.isdigit()):
                            raise ValueError('invalid current evidence owner: ' + locator)
                        evidence = blob.read(bypath[evidence_path]['git_blob']).splitlines()
                        if int(line) < 1 or int(line) > len(evidence) or (not evidence[int(line) - 1].strip()):
                            raise ValueError('absent current evidence owner: ' + locator)
                tmpl = patterns.get((Path(path).name, fragment), [])
                # Template matches identify wording only, even with a declared schema.
                matching = [s for s, n in tmpl if not schema or n == schema]
                receipt = receipts.get(sid, {})
                line_text = archive_lines[int(r['start_line']) - 1]
                checklist = re.match(b'^\\s*[-*]\\s+\\[([xX ])\\]\\s', line_text)
                if receipt.get('reading'):
                    reading = receipt['reading']
                elif role == 'tasks.md' and checklist:
                    reading = 'retired-marked-task' if checklist[1].lower() == b'x' else 'retired-unmarked-task'
                elif role == 'delta-spec' and any((sec[0] <= lo < hi <= sec[1] for sec in sections)):
                    reading = 'archived-normative-delta'
                else:
                    reading = 'historical-document-prose'
                counters['archive-reading'][reading] += 1
                span_rows.append([sid, role, reading, *earlier, ','.join((s for s, _ in equivalents)), ','.join(matching), source, inherited, owner, receipt.get('reading', '')])
                for group, value in [('former-role', role), ('historical-bytes', 'exact' if earlier[0] != '' else 'unmatched'), ('canonical-equivalent', bool(equivalents)), ('template-equivalent', bool(matching)), ('semantic-transfer', inherited or 'none')]:
                    counters[group][str(value)] += 1
    finally:
        blob.close()
    outputs = [
        ("archive-origin-files.tsv.gz", [
            "file_id", "archive_path", "archived_role", "archive_introduction",
            "predecessor_revision", "predecessor_path", "predecessor_blob",
            "predecessor_basis", "blob_relation", "declared_schema", "equal_nonarchive_blob_ids",
        ], file_rows),
        ("archive-origin-spans.tsv.gz", [
            "span_id", "archived_role", "archive_reading", "predecessor_start_byte",
            "predecessor_end_byte", "equal_current_normative_spans", "equal_role_template_spans",
            "transferred_from", "transferred_class", "qualified_owners", "prior_receipt_reading",
        ], span_rows),
    ]
    destination.mkdir(parents=True, exist_ok=True)
    for name, header, records in outputs:
        buf = io.StringIO(newline='')
        w = csv.writer(buf, delimiter='\t', lineterminator='\n')
        w.writerow(header)
        w.writerows(records)
        (destination / name).write_bytes(gzip.compress(buf.getvalue().encode(), mtime=0))
    summary = {
        "revision": REV, "archivedMarkdown": len(archive),
        "filesWithInitialU": len({r[0].partition(":")[0] for r in span_rows}),
        "initialU": len(span_rows),
        "archivedChanges": len({f["path"].split("/")[3] for f in archive.values()}),
        "counts": dict(counters),
    }
    (destination / 'archive-origin-summary.json').write_text(json.dumps(summary, indent=2, sort_keys=True) + '\n')
    print(json.dumps(summary))


def check_purposes():
    repository = Path(git("rev-parse", "--show-toplevel").decode().strip())
    cli = repository / "node_modules/.bin/openspec"
    environment = {**os.environ, "OPENSPEC_TELEMETRY": "0"}
    placeholder = re.compile(rb"(?m)^TBD - created by archiving change [a-z0-9-]+\. Update Purpose after archive\.$")

    def invoke(cwd, *args, status):
        run = subprocess.run([cli, *args], cwd=cwd, env=environment, capture_output=True, text=True)
        if run.returncode != status:
            raise ValueError(f"openspec {args}: {run.returncode} ({run.stderr[:200]})")
        return run.stdout

    outcomes = {}
    for path, oid in tree(REV, "openspec/specs").items():
        original = git("cat-file", "blob", oid)
        if not placeholder.search(original):
            continue
        edited = (repository / path).read_bytes()
        before, after = placeholder.split(original)
        if not edited.startswith(before) or not edited.endswith(after) or placeholder.search(edited):
            raise ValueError("expected only the generated Purpose to change: " + path)
        name = Path(path).parent.name
        normal = json.loads(invoke(repository, "validate", name, "--type", "spec", "--json", status=0))
        remaining = normal["items"][0]["issues"]
        if any("placeholder" in issue["message"].lower() for issue in remaining):
            raise ValueError("generated Purpose still reported: " + path)
        strict = 1 if remaining else 0
        invoke(repository, "validate", name, "--type", "spec", "--strict", "--json", status=strict)
        outcomes[name] = {"strictExit": strict, "remainingIssues": len(remaining)}
    if len(outcomes) != 6:
        raise ValueError("expected six baseline placeholder live specs")
    for path in (repository / "openspec/specs").glob("*/spec.md"):
        if placeholder.search(path.read_bytes()):
            raise ValueError("generated Purpose remains: " + str(path))

    with tempfile.TemporaryDirectory(prefix="archive-origin-") as temp:
        sandbox = Path(temp)
        change = sandbox / "openspec/changes/roundtrip"
        delta = change / "specs/archive-fixture/spec.md"
        delta.parent.mkdir(parents=True)
        (sandbox / "openspec/specs").mkdir(parents=True)
        (change / "proposal.md").write_text("## Why\n\nRecord a local reproducible test of archive visibility and producer ownership.\n\n## What Changes\n\nArchive an isolated fixture.\n")
        (change / "tasks.md").write_text("- [x] 1.1 Verify this local fixture.\n")
        delta.write_text("## ADDED Requirements\n\n### Requirement: Retain proof\nThe fixture SHALL retain the captured revision.\n\n#### Scenario: Inspect the revision\n- **WHEN** the archived revision is inspected\n- **THEN** it retains its original identity\n")
        names = lambda: [r["name"] for r in json.loads(invoke(sandbox, "list", "--json", status=0))["changes"]]
        if names() != ["roundtrip"]:
            raise ValueError("fixture missing from active list")
        invoke(sandbox, "archive", "roundtrip", "--yes", status=0)
        promoted = sandbox / "openspec/specs/archive-fixture/spec.md"
        if names() or not placeholder.search(promoted.read_bytes()):
            raise ValueError("archive did not retire the change and generate its Purpose")
        check = ["validate", "archive-fixture", "--type", "spec", "--strict", "--json"]
        issues = json.loads(invoke(sandbox, *check, status=1))["items"][0]["issues"]
        if len(issues) != 1 or "placeholder" not in issues[0]["message"].lower():
            raise ValueError("unexpected synthetic validator warning")
        promoted.write_bytes(placeholder.sub(b"Define how the fixture keeps the original revision available for inspection.", promoted.read_bytes()))
        invoke(sandbox, *check, status=0)
        invoke(sandbox, "validate", "--archived", "--json", status=0)
        archived_tasks, = (sandbox / "openspec/changes/archive").glob("*/tasks.md")
        archived_tasks.write_text("- [ ] 1.1 Incomplete archive control.\n")
        if not any("incomplete" in i["message"].lower() or "unchecked" in i["message"].lower() for i in json.loads(invoke(sandbox, "validate", "--archived", "--json", status=1))["items"][0]["issues"]):
            raise ValueError("archive lint lacked an incomplete-task diagnostic")
    print(json.dumps(outcomes, sort_keys=True))


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output",type=Path,help="directory for regenerated reports")
    parser.add_argument("--check-purposes", action="store_true", help="also exercise the installed archive and validator on a disposable fixture")
    arguments = parser.parse_args()
    main(arguments.output)
    if arguments.check_purposes:
        check_purposes()
