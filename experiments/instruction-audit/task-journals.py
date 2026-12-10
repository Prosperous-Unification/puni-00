"""Compare the two shortened task files against their frozen OpenSpec inputs."""

import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
CHANGES = {
    "gantt-calendar-markers": ("## Implementation notes — chunk 1 (TASK-235 run 1, 2026-09-05)", 52, 2),
    "work-item-deadline": ("## W6, measured", 55, 0),
}


def pending_blocks(body):
    blocks = re.split(rb"(?m)(?=^- \[[ xX]\] |^## )", body)
    return [block.rstrip() for block in blocks if block.startswith(b"- [ ] ")]


def verify(scratch):
    cli = ROOT / "node_modules/@fission-ai/openspec/bin/openspec.js"
    bun = shutil.which("bun")
    env = {**os.environ, "OPENSPEC_TELEMETRY": "0", "HOME": str(scratch / "home")}
    env["XDG_CONFIG_HOME"] = env["HOME"]
    env["XDG_DATA_HOME"] = env["HOME"]
    def native(*args):
        return json.loads(subprocess.check_output([bun, cli, *args, "--json"], cwd=scratch, env=env,
                                                  stderr=subprocess.PIPE))
    if subprocess.check_output([bun, cli, "--version"], env=env).strip() != b"1.14.3":
        raise ValueError("Expected locked OpenSpec 1.14.3")
    for name, (heading, total, remaining) in CHANGES.items():
        relative = Path("openspec/changes") / name
        target = scratch / relative / "tasks.md"
        target.parent.mkdir(parents=True)
        for path in (ROOT / relative).rglob("*"):
            if path.is_file():
                copy = scratch / path.relative_to(ROOT)
                copy.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(path, copy)
        original_ref = f"{BASE}:{relative}/tasks.md"
        original = subprocess.check_output(["git", "-C", ROOT, "show", original_ref])
        current = target.read_bytes()
        boundary = (heading + "\n").encode()
        if original.count(boundary) != 1 or original_ref.encode() not in current:
            raise ValueError(f"Ambiguous or missing historical source for {name}")
        journal = original[original.index(boundary):]
        if pending_blocks(original) != pending_blocks(current) or len(pending_blocks(current)) != remaining:
            raise ValueError(f"Pending Markdown acceptance criteria changed for {name}")
        def apply():
            return native("instructions", "apply", "--change", name)
        target.write_bytes(original)
        before = apply()
        target.write_bytes(current)
        after = apply()
        def identities(answer):
            return [(task["id"], task["done"]) for task in answer["tasks"]]
        if (before["progress"] != after["progress"] or before["state"] != after["state"]
                or identities(before) != identities(after) or after["progress"]["total"] != total
                or after["progress"]["remaining"] != remaining):
            raise ValueError(f"Native task status changed for {name}")
        def views():
            validation = native("validate", name)
            for entry in validation["items"]:
                if not entry["valid"]:
                    raise ValueError(f"Invalid change: {name}")
                del entry["durationMs"]
            return [apply(), native("show", name, "--type", "change"), validation]
        condensed = views()
        target.write_bytes(current + b"\n" + journal)
        if views() != condensed:
            raise ValueError(f"Native OpenSpec consumer reads the historical suffix for {name}")
        target.write_bytes(current + b"\n- [ ] Probe the registry\n")
        if apply()["progress"]["remaining"] != remaining + 1:
            raise ValueError(f"Registry did not detect injected pending task for {name}")
        print(name, len(original), len(current), len(journal), total, remaining,
              sum(a["description"] != b["description"] for a, b in zip(before["tasks"], after["tasks"])))


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="task-journal-check-") as directory:
        scratch = Path(directory)
        shutil.copytree(ROOT / "openspec/schemas", scratch / "openspec/schemas")
        shutil.copyfile(ROOT / "openspec/config.yaml", scratch / "openspec/config.yaml")
        verify(scratch)
