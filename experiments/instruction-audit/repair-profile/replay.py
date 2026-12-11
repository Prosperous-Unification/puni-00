"""Inspect the native first request, then drive Read/Edit with local deterministic responses."""
import gzip
import hashlib
import http.server
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import threading

assert [name for _, name in socket.if_nameindex()] == ["lo"], "requires isolated loopback"
root = Path("/tmp/repo")
shutil.copytree("/input", root)
(root / "CLAUDE.md").symlink_to("AGENTS.md")
subprocess.run(["git", "init", "-q", str(root)], check=True)
# Accept this disposable repository, so its ordinary configuration is observed.
Path("/home/fixture/.claude.json").write_text(json.dumps({
    "hasCompletedOnboarding": True, "projects": {str(root): {"hasTrustDialogAccepted": True}}
}))
pairs = {
    "calendar-date": "libs/wbs/domain/domain/src/workday.ts",
    "skill-links": "tools/tool-devsync/src/current-documents.ts",
}
old = "export const observed = false;"
new = "export const observed = true;"
source_marks = {}
for family, implementation in pairs.items():
    for path in [implementation, implementation.removesuffix(".ts") + ".test.ts"]:
        fixture = root / path
        fixture.parent.mkdir(parents=True, exist_ok=True)
        source_marks[path] = "Fixture-content-" + family + ("-test" if path.endswith(".test.ts") else "-implementation")
        fixture.write_text("// " + source_marks[path] + "\n" + old + "\n")

project_hash = hashlib.sha256()
for path in sorted(Path("/input").rglob("*")):
    if path.is_file() and (".claude" in path.parts or ".agents" in path.parts or path.name == "AGENTS.md"):
        project_hash.update(str(path.relative_to("/input")).encode() + b"\0")
        project_hash.update(hashlib.sha256(path.read_bytes()).digest())
root_file = root / "AGENTS.md"
root_bytes = root_file.read_bytes()
root_canary = "Disposable-repository-root-943e2c"
minimal_root = "# Repository\n\nUse Bun and Nx for workspace commands."
ordinary_root = root_bytes.decode().strip()
names = set()
for skill in [*(root / ".agents/skills").glob("*/SKILL.md"),
              *(root / ".claude/skills").glob("*/SKILL.md")]:
    match = re.search(r"^name:\s*['\"]?([\w.-]+)", skill.read_text(), re.M)
    if match:
        names.add(match[1])
for command in (root / ".claude/commands").rglob("*.md"):
    names.add(":".join(command.relative_to(root / ".claude/commands").with_suffix("").parts))

def text_blocks(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, list):
        for child in value:
            yield from text_blocks(child)
    elif isinstance(value, dict):
        for key in ["content", "text"]:
            if key in value:
                yield from text_blocks(value[key])

def strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, list):
        for child in value:
            yield from strings(child)
    elif isinstance(value, dict):
        for key, child in value.items():
            yield key
            yield from strings(child)


def request_surfaces(body):
    for key, value in body.items():
        if key != "messages":
            yield key, value
            continue
        for message in value:
            for field, content in message.items():
                if field != "content" or not isinstance(content, list):
                    yield message["role"] + "/" + field, content
                    continue
                for block in content:
                    yield message["role"] + "/" + block.get("type", "other"), block


def locate(body, marks):
    found = {name: set() for name in marks}
    for surface, value in request_surfaces(body):
        for leaf in strings(value):
            for name, mark in marks.items():
                if mark in leaf:
                    found[name].add(surface)
    return {name: sorted(surfaces) for name, surfaces in found.items() if surfaces}


def skill_description(name):
    header = (root / ".agents/skills" / name / "SKILL.md").read_text().split("---\n", 2)[1]
    return next(line.removeprefix("description: ").strip() for line in header.splitlines() if line.startswith("description: "))


def skill_body(name):
    return (root / ".agents/skills" / name / "SKILL.md").read_text().split("---\n", 2)[2].strip()


architecture = (root / ".agents/skills/improve-codebase-architecture/SKILL.md").read_text().split("---\n", 2)[2].strip()
explicit = {
    "domainCommand": ("/domain-modeling", skill_body("domain-modeling")),
    "grillingCommand": ("/grilling", skill_body("grilling")),
    "architectureCommand": ("/improve-codebase-architecture", architecture),
    "interviewCommand": ("/grill-me", (root / ".agents/skills/grill-me/SKILL.md").read_text().split("---\n", 2)[2].strip()),
    "syncCommand": ("/opsx:sync", 'openspec validate "<capability>" --type spec --json'),
}
# Both invocation forms publish identical bodies. Inspect explicit delivery from the native client.
alias_files = sorted((root / ".claude/skills").glob("openspec-*/SKILL.md"))
command_names = {name for name in names if name.startswith("opsx:")}
assert len(command_names) == len(alias_files) > 0
alias_headers = {path: path.read_text() for path in alias_files}
command_paths = sorted((root / ".claude/commands").rglob("*.md"))
authored_skills = {"domain-modeling", "grilling", "improve-codebase-architecture"}
manual_headers = {path: path.read_text() for path in [*command_paths, *(
    root / provider / "skills" / name / "SKILL.md"
    for provider in (".agents", ".claude") for name in sorted(authored_skills)
)]}
manual_line = "disable-model-invocation: true\n"
assert all(value.count(manual_line) == 1 for value in manual_headers.values())
for path in command_paths:
    name = ":".join(path.relative_to(root / ".claude/commands").with_suffix("").parts)
    explicit[name] = ("/" + name, path.read_text().split("-->\n", 1)[1].strip())
explicit.pop("syncCommand")
for path, text in alias_headers.items():
    body = text.split("-->\n", 1)[1].strip()
    explicit[path.parent.name] = ("/" + path.parent.name, body)

manager_commands = ["npm run fixture", "npx openspec --version", "npx eslint --version",
                    "npx prettier --version", "npx tsc --version", "pnpm --version",
                    "yarn --version", "bun --version"]
manager_modes = ["managerControl", "managerPolicy"]
manager_bin = Path("/tmp/manager-bin")
manager_bin.mkdir()
executed = Path("/tmp/manager-calls")
managers = list(dict.fromkeys(command.split()[0] for command in manager_commands))
for manager in managers:
    stub = manager_bin / manager
    stub.write_text('#!/bin/sh\nprintf "%s\\n" "' + manager + ' $*" >> /tmp/manager-calls\n')
    stub.chmod(0o755)
project_settings = root / ".claude/settings.json"
settings_before = project_settings.read_bytes()
personal = Path("/home/fixture/.claude/settings.json")
observed = {}
request_calls = []
mode = ""
class Endpoint(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        if self.headers.get("Content-Encoding") == "gzip":
            raw = gzip.decompress(raw)
        body = json.loads(raw)
        if self.path.partition("?")[0] != "/v1/messages":
            self.send_error(404)
            return
        blocks = list(text_blocks(body["system"])) + list(text_blocks(body["messages"]))
        # Parse names only within a rendered catalog bullet, preserving internal colons in opsx:apply.
        bullets = [(name, line) for block in blocks for line in block.splitlines(keepends=True)
                   if line.startswith("- ") for name in names if line.startswith("- " + name + ": ")]
        catalog = sorted({name for name, _ in bullets})
        if mode not in observed:
            observed[mode] = {
                "repositoryCatalogNames": catalog,
                "repositoryCatalogBulletBytes": sum(len(line.encode()) for _, line in bullets),
                "architectureBodyBytes": len(architecture.encode()) if any(architecture in block for block in blocks) else 0,
                "rootCanaryPresent": any(root_canary in block for block in blocks),
                "expectedRootPresent": any((minimal_root if mode in pairs else ordinary_root) in block for block in blocks),
                "nativeToolNames": sorted(tool["name"] for tool in body.get("tools", [])),
                "fixtureSourcePresentBeforeRead": any(old in block for block in blocks),
            }
        if mode in {"descriptionControl", "legacyCatalogControl", "ordinary", "ordinaryAfter"} and "catalogLineHashes" not in observed[mode]:
            observed[mode]["catalogLineHashes"] = {
                name: hashlib.sha256(line.encode()).hexdigest() for name, line in bullets
            }
        if mode in {"ordinary", "domainCommand", "grillingCommand", *pairs}:
            marks = {"rootCanary": root_canary, "minimalRoot": minimal_root,
                     "domainBody": skill_body("domain-modeling"), "grillingBody": skill_body("grilling"),
                     "domainDescription": skill_description("domain-modeling"),
                     "grillingDescription": skill_description("grilling"), **source_marks}
            observed[mode].setdefault("requestExposure", []).append(locate(body, marks))
        if mode in explicit:
            observed[mode]["invokedBodyPresent"] = any(explicit[mode][1] in block for block in blocks)
        if mode in manager_modes:
            index = len(request_calls)
            instruction = ("Bash", {"command": manager_commands[index],
                                    "description": "Run a harmless local command fixture"}) if index < len(manager_commands) else None
            request_calls.append(instruction[0] if instruction else "done")
        elif mode not in pairs:
            instruction = None
        else:
            # Native Edit requires an actual Read first. Claude's current cwd is printed in its
            # system context; the launcher runs in its private candidate view.
            directories = [p for p in Path("/tmp").glob("*/candidate") if p.is_dir()]
            assert len(directories) == 1
            path = str(directories[0] / pairs[mode])
            ix = len(request_calls)
            instruction = [("Read", {"file_path": path}),
                           ("Edit", {"file_path": path, "old_string": old, "new_string": new}),
                           None][min(ix, 2)]
            request_calls.append(instruction[0] if instruction else "done")
        content = ({"type": "tool_use", "id": "toolu_fixture_" + str(len(request_calls)),
                    "name": instruction[0], "input": instruction[1]} if instruction
                   else {"type": "text", "text": "Done."})
        end = "tool_use" if instruction else "end_turn"
        message = {"id": "msg_fixture", "type": "message", "role": "assistant", "model": body["model"],
                   "content": [], "stop_reason": None, "stop_sequence": None,
                   "usage": {"input_tokens": 8, "output_tokens": 1}}
        if not body.get("stream"):
            payload = json.dumps({**message, "content": [content], "stop_reason": end}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(payload)
            return
        start = {**content, "input": {}} if instruction else {"type": "text", "text": ""}
        delta = ({"type": "input_json_delta", "partial_json": json.dumps(instruction[1])}
                 if instruction else {"type": "text_delta", "text": "Done."})
        events = [
            {"type": "message_start", "message": message},
            {"type": "content_block_start", "index": 0, "content_block": start},
            {"type": "content_block_delta", "index": 0, "delta": delta},
            {"type": "content_block_stop", "index": 0},
            {"type": "message_delta", "delta": {"stop_reason": end, "stop_sequence": None},
             "usage": {"output_tokens": 1}},
            {"type": "message_stop"},
        ]
        payload = "".join("event: " + e["type"] + "\ndata: " + json.dumps(e) + "\n\n" for e in events).encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        self.wfile.write(payload)

endpoint = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Endpoint)
threading.Thread(target=endpoint.serve_forever, daemon=True).start()
env = {**os.environ, "ANTHROPIC_API_KEY": "offline-fixture",
       "ANTHROPIC_BASE_URL": "http://127.0.0.1:" + str(endpoint.server_port),
       "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1"}
legacy_controls = {"duplicateControl", "descriptionControl", "legacyCatalogControl"}
modes = ["duplicateControl", "descriptionControl", "legacyCatalogControl", "ordinary",
         "rootControl", *pairs, *explicit, *manager_modes, "ordinaryAfter"]
for mode in modes:
    request_calls.clear()
    marked_root = mode == "rootControl" or mode in pairs
    root_file.write_bytes(root_bytes + ((root_canary + "\n").encode() if marked_root else b""))
    if mode in legacy_controls:
        for path, content in manual_headers.items():
            path.write_text(content.replace(manual_line, "", 1))
    if mode == "descriptionControl":
        original_headers = {}
        for name in ("domain-modeling", "grilling"):
            historical = (Path("/baseline-skills") / (name + ".md")).read_text()
            old_description = next(line for line in historical.splitlines() if line.startswith("description: "))
            for provider in (".agents", ".claude"):
                path = root / provider / "skills" / name / "SKILL.md"
                original_headers[path] = path.read_text()
                path.write_text(re.sub(r"^description: .+$", lambda _: old_description, original_headers[path], count=1, flags=re.M))
    if mode == "duplicateControl":
        for path, content in alias_headers.items():
            path.write_text(content.replace("disable-model-invocation: true\n", "", 1))
    if mode in pairs:
        args = ["bash", "bin/claude-repair.sh", mode, "Repair the fixture."]
    else:
        prompt = explicit[mode][0] if mode in explicit else "Inventory fixture"
        args = ["claude", "-p", "--no-session-persistence", "--model", "sonnet", prompt]
    session_env = env
    if mode in manager_modes:
        personal_before = personal.read_bytes() if personal.exists() else None
        personal.parent.mkdir(exist_ok=True)
        personal.write_text(json.dumps({"permissions": {"allow": ["Bash(" + name + ":*)" for name in managers]}}))
        if mode == "managerControl":
            control = json.loads(settings_before)
            denied = {"Bash(" + name + ":*)" for name in managers if name != "bun"}
            control["permissions"]["deny"] = [rule for rule in control["permissions"]["deny"] if rule not in denied]
            project_settings.write_text(json.dumps(control))
        session_env = {**env, "PATH": str(manager_bin) + ":" + env["PATH"]}
        executed.unlink(missing_ok=True)
    done = subprocess.run(args, cwd=root, env=session_env, capture_output=True, text=True, timeout=60)
    if done.returncode:
        raise RuntimeError((mode, done.returncode, done.stderr[-800:]))
    if mode == "descriptionControl":
        for path, content in original_headers.items():
            path.write_text(content)
    if mode in legacy_controls:
        for path, content in manual_headers.items():
            path.write_text(content)
    view = observed[mode]
    if mode == "duplicateControl":
        for path, content in alias_headers.items():
            path.write_text(content)
    if mode in manager_modes:
        project_settings.write_bytes(settings_before)
        if personal_before is None:
            personal.unlink()
        else:
            personal.write_bytes(personal_before)
        assert request_calls == ["Bash"] * len(manager_commands) + ["done"], request_calls
        calls = executed.read_text().splitlines() if executed.exists() else []
        assert calls == (manager_commands if mode == "managerControl" else ["bun --version"]), (mode, calls)
        view["requestedCommands"] = manager_commands
        view["executedCommands"] = calls
    assert view["expectedRootPresent"], mode
    assert view["rootCanaryPresent"] == (mode == "rootControl"), mode
    assert view["architectureBodyBytes"] == (len(architecture.encode()) if mode == "architectureCommand" else 0), mode
    if mode not in pairs:
        expected_catalog = command_names | authored_skills if mode in legacy_controls else set()
        if mode == "duplicateControl":
            expected_catalog |= {path.parent.name for path in alias_files}
        assert set(view["repositoryCatalogNames"]) == expected_catalog, (mode, view["repositoryCatalogNames"])
        if mode in explicit:
            assert view["invokedBodyPresent"], mode
    else:
        assert view["repositoryCatalogNames"] == [] and not view["fixtureSourcePresentBeforeRead"]
        assert set(view["nativeToolNames"]) - {"DeferredToolPlaceholder"} == {"Edit", "Glob", "Read"}, view
        assert request_calls == ["Read", "Edit", "done"], request_calls
        assert f"+++ b/{pairs[mode]}" in done.stdout and "\n+" + new in done.stdout
        assert (root / pairs[mode]).read_text() == "// " + source_marks[pairs[mode]] + "\n" + old + "\n"
        subprocess.run(["git", "apply", "--check", "-"], cwd=root, input=done.stdout, text=True, check=True)
        view["nativeToolCalls"] = request_calls[:-1]
        view["patchAcceptedWithoutModifyingCheckout"] = True
assert set(observed) == set(modes)
assert observed["ordinaryAfter"] == {k: v for k, v in observed["ordinary"].items() if k != "requestExposure"}, "ordinary catalog changed after scoped calls"
control = observed["descriptionControl"]
current = observed["legacyCatalogControl"]
assert observed["ordinary"]["repositoryCatalogBulletBytes"] == 0
assert control["repositoryCatalogNames"] == current["repositoryCatalogNames"]
assert {name for name in control["catalogLineHashes"] if control["catalogLineHashes"][name] != current["catalogLineHashes"][name]} == {"domain-modeling", "grilling"}
assert current["repositoryCatalogBulletBytes"] < control["repositoryCatalogBulletBytes"]


def check_scoped_trace(family, exposure):
    first = {"minimalRoot": ["system"]}
    after_read = {**first, pairs[family]: ["user/tool_result"]}
    assert exposure == [first, after_read, after_read], (family, exposure)


for family in pairs:
    check_scoped_trace(family, observed[family]["requestExposure"])

# Replay two placements that the old first-request, text-only check missed.
for surface, packet in [
    ("tools", {"tools": [{"input_schema": {"properties": {"path": {"description": root_canary}}}}]}),
    ("assistant/tool_use", {"messages": [{"role": "assistant", "content": [
        {"type": "tool_use", "input": {"file_path": root_canary}}
    ]}]}),
]:
    assert locate(packet, {"rootCanary": root_canary}) == {"rootCanary": [surface]}
    previous_blocks = list(text_blocks(packet.get("system", []))) + list(text_blocks(packet.get("messages", [])))
    assert all(root_canary not in block for block in previous_blocks)
    injected = [dict(request) for request in observed["calendar-date"]["requestExposure"]]
    injected[-1].update(locate(packet, {"rootCanary": root_canary}))
    try:
        check_scoped_trace("calendar-date", injected)
    except AssertionError:
        pass
    else:
        raise AssertionError("Unreported " + surface + " exposure")

assert all("domainBody" not in request and "grillingBody" not in request for request in observed["ordinary"]["requestExposure"])
for mode, name in [("domainCommand", "domainBody"), ("grillingCommand", "grillingBody")]:
    assert any(name in request for request in observed[mode]["requestExposure"]), mode

invalid = subprocess.run(["bash", "bin/claude-repair.sh", "specialist", "fixture"], cwd=root,
                         env=env, capture_output=True, text=True)
assert invalid.returncode == 64 and "Usage:" in invalid.stderr and not invalid.stdout
# Exercise the launcher's failure boundary without another native session.
fakebin = Path("/tmp/fakebin")
fakebin.mkdir()
fakecli = fakebin / "claude"
for status, reason in [(0, "no change"), (42, "Claude failed (exit 42)")]:
    fakecli.write_text("#!/bin/sh\ncat >/dev/null\nexit " + str(status) + "\n")
    fakecli.chmod(0o755)
    failure = subprocess.run(["bash", "bin/claude-repair.sh", "calendar-date", "fixture"], cwd=root,
                             env={**env, "PATH": str(fakebin) + ":" + env["PATH"]},
                             capture_output=True, text=True)
    assert failure.returncode == (status or 1) and reason in failure.stderr and not failure.stdout
print(json.dumps({"client": subprocess.check_output(["claude", "--version"], text=True).strip(),
                  "rootSha256": hashlib.sha256((root / "AGENTS.md").read_bytes()).hexdigest(),
                  "projectInputSha256": project_hash.hexdigest(), "ordinaryRootBytes": (root / "AGENTS.md").stat().st_size,
                  "minimalRootBytes": len((minimal_root + "\n").encode()), "networkInterfaces": ["lo"], "observations": observed}, indent=2))
