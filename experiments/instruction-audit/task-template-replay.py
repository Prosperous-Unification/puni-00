"""Compare native apply responses before and after task-template pruning at one revision."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import csv
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile

AUDIT = Path(__file__).resolve().parent
BASELINE = json.loads((AUDIT / "protocol.json").read_text())["baseline"]
SCHEMAS = Path("openspec/schemas")
TEMPLATES = [SCHEMAS / name / "templates/tasks.md" for name in
             ("sdd-lean", "sdd-plus-superpowers", "twilight-v1")]
LEAN = SCHEMAS / "sdd-lean/schema.yaml"


def replay(checkout, revision, destination):
    def git(*args):
        return subprocess.check_output(["git", "-C", checkout, *args])

    cli = checkout / "node_modules/.bin/openspec"
    with tempfile.TemporaryDirectory(prefix="openspec-task-templates-") as directory:
        scratch = Path(directory)
        env = dict(os.environ, HOME=str(scratch / "home"), XDG_DATA_HOME=str(scratch / "data"),
                   XDG_CONFIG_HOME=str(scratch / "config"), OPENSPEC_TELEMETRY="0")
        with tempfile.TemporaryFile() as archive:
            subprocess.run(["git", "-C", checkout, "archive", revision, "openspec"],
                           stdout=archive, check=True)
            archive.seek(0)
            with tarfile.open(fileobj=archive) as source:
                source.extractall(scratch, filter="data")

        def native(*args):
            return subprocess.check_output([cli, *args], cwd=scratch, env=env, stderr=subprocess.PIPE)

        if native("--version").strip() != b"1.14.3":
            raise ValueError("Replay requires the repository's pinned OpenSpec 1.14.3")
        changes = sorted(p.name for p in (scratch / "openspec/changes").iterdir()
                         if p.is_dir() and p.name != "archive")

        reporter = scratch / "task-completion.ts"
        reporter.write_bytes(git("show", revision + ":tools/tool-workflows/src/task-completion.ts"))
        (scratch / "node_modules").symlink_to(checkout / "node_modules", target_is_directory=True)
        if subprocess.check_output(["bun", "--version"]).strip() != b"1.4.4":
            raise ValueError("Replay requires the repository's Bun 1.4.4")

        def inspect(change, check_reporter=False):
            raw = native("instructions", "apply", "--change", change, "--json")
            view = json.loads(raw)
            if check_reporter:
                def report(*flags):
                    return json.loads(subprocess.check_output(
                        ["bun", reporter, *flags], input=raw, cwd=scratch, env=env))
                pending = [task for task in view["tasks"] if not task["done"]]
                if report("--pending") != {**view, "tasks": pending}:
                    raise ValueError(f"Changed pending apply response for {change}")
                verification = report()
                critical = [{key: task[key] for key in ("description", "sourcePath", "line")}
                            for task in pending]
                if verification["critical"] != {
                    "tasks": critical,
                    "withoutDescription": view["progress"]["remaining"] - len(pending),
                }:
                    raise ValueError(f"Changed verification task list for {change}")
            instruction = view.pop("instruction").encode()
            canonical = json.dumps(view, sort_keys=True, separators=(",", ":")).encode()
            local = str(scratch).encode()
            return (view["schemaName"], view["state"], len(view["tasks"]), instruction,
                    hashlib.sha256(canonical).digest(),
                    hashlib.sha256(canonical.replace(local, b"$WORKSPACE")).hexdigest())

        with ThreadPoolExecutor(6) as pool:
            current = list(pool.map(lambda name: inspect(name, check_reporter=True), changes))
            for path in TEMPLATES:
                (scratch / path).write_bytes(git("show", f"{BASELINE}:{path}"))
            key = b"\napply:\n"
            original = git("show", f"{BASELINE}:{LEAN}").split(key)[1]
            current_schema = (scratch / LEAN).read_bytes()
            # The apply instruction is the schema's final scalar. Keep all other fields fixed.
            marker = b"  instruction: |\n"
            prefix, apply = current_schema.split(key)
            (scratch / LEAN).write_bytes(prefix + key + apply.split(marker)[0] + marker +
                                         original.split(marker)[1])
            previous = list(pool.map(inspect, changes))
        rows = []
        saved = []
        for name, before, after in zip(changes, previous, current, strict=True):
            schema, state, tasks, instruction, digest, portable = after
            if before[:3] != after[:3] or before[4:] != (digest, portable):
                raise ValueError(f"Changed native apply fields for {name}")
            if before[3] != instruction:
                if (schema, state) != ("sdd-lean", "ready") or len(before[3]) <= len(instruction):
                    raise ValueError(f"Unexpected instruction change for {name}")
                saved.append(len(before[3]) - len(instruction))
            rows.append((name, schema, state, tasks, portable, len(before[3]), len(instruction)))
        with destination.open("w") as out:
            writer = csv.writer(out, delimiter="\t", lineterminator="\n")
            writer.writerow(("change", "schema", "state", "named_tasks", "common_fields_sha256",
                             "before_instruction_bytes", "after_instruction_bytes"))
            writer.writerows(rows)
        print(len(rows), "changes,", sum(row[3] for row in rows), "named tasks;",
              len(saved), "shorter instructions,", sum(saved), "bytes saved;",
              dict(Counter(row[2] for row in rows)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    parser.add_argument("revision")
    parser.add_argument("output", type=Path)
    options = parser.parse_args()
    replay(options.checkout.resolve(), options.revision, options.output)
