"""Replay the pinned OpenSpec task registry and compare the two revised introductions."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import csv
import gzip
from hashlib import sha256
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile

BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
CHANGES = {"dual-optimized-scheduler": "TASK-218", "work-item-deadline": "TASK-240"}

SCHEDULER_CACHE_BASE = "0f4d8132564d7f8a17331e4a706f82b487b722df"
SCHEDULER_TASK_PATH = "openspec/changes/dual-optimized-scheduler/tasks.md"
SCHEDULER_REVIEWED_LABELS = {
    b"5.1": b"- [x] 5.1 Ship a versioned, locked solver package with a one-request CLI.\n",
    b"5.2": b"- [x] 5.2 Build the model and solve one objective term per stage.\n",
    b"5.3": b"- [x] 5.3 Verify request parsing, objective arithmetic and response serialization.\n",
    b"5.4": b"- [x] 5.4 Check small scheduling oracles against exact placements.\n",
    b"5.5": b"- [x] 5.5 Verify reproducibility under the pinned test configuration.\n",
    b"5.6": b"- [x] 5.6 Verify that a truncated solve publishes a feasible incumbent.\n",
    b"5.7": b"- [x] 5.7 Verify sensitivity to baseline movement and weighted objectives.\n",
    b"4.9": b"- [x] 4.9 Materialise solver offsets through the shared scheduling pass.\n",
    b"5.8": b"- [x] 5.8 Verify staged optimization and publish the last incumbent on timeout.\n",
    b"5.9": b"- [x] 5.9 Use a feasible quantised Fast baseline as a hint and stage-one upper bound.\n",
    b"5.10": b"- [x] 5.10 Verify lexicographic staging and objective representability.\n",
    b"2.1": b"- [x] 2.1 Use the current solver wire schema as the source for the contract.\n",
    b"3.1": b"- [x] 3.1 Define the migrated optimization cache and versioned payload.\n",
    b"3.2": b"- [x] 3.2 Persist release-scoped generations, solver slots and queue entries.\n",
    b"3.1b": b"- [x] 3.1b Add the durable deletion marker to the optimizer tables migration.\n",
    b"3.7": b"- [x] 3.7 Verify rollback and reapplication of the optimizer tables migration.\n",
    b"3b.1": b"- [x] 3b.1 Add the optimizer settings through the additive migration.\n",
    b"3b.2": b"- [x] 3b.2 Read and update optimizer settings through the Work Package contract.\n",
    b"3b.3": b"- [x] 3b.3 Broadcast a Work Package settings change after a persisted update.\n",
    b"3b.4": b"- [x] 3b.4 Verify defaults, mounted read and write, authorization and events.\n",
    b"3b.5": b"- [x] 3b.5 Prove the preexisting-row default keeps the optimizer off.\n",
    b"3b.7": b"- [x] 3b.7 Verify rollback and reapplication of each optimizer setting column.\n",
}
OPTIMIZED_CACHE_TEST = "libs/wbs/adapters/store-sqlite/src/optimized-cache.db.test.ts"
CACHE_TASKS = {
    b"5.1": (
        "libs/wbs/adapters/solver-py/pyproject.toml",
        "libs/wbs/adapters/solver-py/tests/test_version.py",
        "libs/wbs/adapters/solver-py/tests/test_cli.py",
    ),
    b"5.2": (
        "libs/wbs/adapters/solver-py/tests/test_model.py",
        "libs/wbs/adapters/solver-py/tests/test_solve.py",
        "libs/wbs/domain/contracts/solver/src/revalidate-solver-result.test.ts",
    ),
    b"5.3": (
        "libs/wbs/adapters/solver-py/tests/test_validate.py",
        "libs/wbs/adapters/solver-py/tests/test_solve.py",
    ),
    b"5.4": (
        "libs/wbs/adapters/solver-py/tests/test_oracles.py",
        "libs/wbs/adapters/solver-py/tests/test_solve.py",
    ),
    b"5.5": (
        "libs/wbs/adapters/solver-py/tests/test_determinism.py",
    ),
    b"5.6": (
        "libs/wbs/adapters/solver-py/tests/test_budget.py",
    ),
    b"5.7": (
        "libs/wbs/adapters/solver-py/tests/test_model.py",
        "libs/wbs/adapters/solver-py/tests/test_lexicographic.py",
    ),
    b"4.9": (
        "libs/wbs/domain/contracts/solver/src/materialise-optimized.test.ts",
        "libs/wbs/domain/domain/src/schedule-annotate.test.ts",
        "libs/wbs/domain/domain/src/schedule-joint-capacity.test.ts",
    ),
    b"5.8": (
        "libs/wbs/domain/contracts/solver/solver-wire.v5.json",
        "libs/wbs/domain/contracts/solver/src/stage-budget.test.ts",
        "libs/wbs/adapters/solver-py/tests/test_budget.py",
        "libs/wbs/adapters/solver-py/tests/test_solve.py",
    ),
    b"5.9": (
        "libs/wbs/adapters/solver-py/tests/test_bound.py",
        "libs/wbs/domain/domain/src/publication-guard.test.ts",
    ),
    b"5.10": (
        "libs/wbs/adapters/solver-py/tests/test_lexicographic.py",
        "libs/wbs/domain/contracts/solver/src/solver-preflight.test.ts",
    ),
    b"1.3": (
        "libs/wbs/domain/domain/src/canonical-schedule-input.test.ts",
        "libs/wbs/adapters/store-sqlite/src/schedule-input-hash.test.ts",
    ),
    b"1.6": (
        "libs/wbs/domain/domain/src/fast-golden-corpus.test.ts",
        "libs/wbs/domain/contracts/solver/src/wire-contract-version.test.ts",
    ),
    b"2.1": (
        "libs/wbs/domain/contracts/solver/solver-wire.v5.json",
        "libs/wbs/domain/contracts/solver/src/wire-types.test.ts",
        "libs/wbs/domain/contracts/solver/fixtures/manifest.json",
        "libs/wbs/domain/contracts/solver/src/build-solver-request.test.ts",
        "libs/wbs/adapters/solver-py/tests/test_validate.py",
        "libs/wbs/domain/contracts/solver/src/solver-failure-disposition.test.ts",
        "libs/wbs/domain/contracts/solver/src/wire-vocabulary.test.ts",
    ),
    b"2.2": (
        "libs/wbs/domain/contracts/solver/solver-wire.v5.json",
        "libs/wbs/domain/contracts/solver/src/build-solver-request.test.ts",
        "libs/wbs/domain/contracts/solver/src/solver-units.test.ts",
    ),
    b"2.3": (
        "libs/wbs/domain/contracts/solver/src/parse-solver-response.test.ts",
        "libs/wbs/domain/contracts/solver/src/wire-types.test.ts",
        "libs/wbs/domain/contracts/solver/src/solver-failure-disposition.test.ts",
    ),
    b"2.4": (
        "libs/wbs/domain/contracts/solver/src/revalidate-solver-result.test.ts",
        "libs/wbs/domain/contracts/solver/src/solver-exit-outcome.test.ts",
        "libs/wbs/domain/contracts/solver/src/solver-failure-disposition.test.ts",
    ),
    b"2.5": (
        "libs/wbs/domain/contracts/solver/src/parse-solver-response.test.ts",
        "libs/wbs/domain/contracts/solver/src/revalidate-solver-result.test.ts",
        "libs/wbs/domain/contracts/solver/src/solver-failure-disposition.test.ts",
    ),
    b"2.6": (
        "libs/wbs/domain/contracts/solver/src/build-solver-request.test.ts",
        "libs/wbs/domain/domain/src/schedule-priority.test.ts",
        "libs/wbs/domain/domain/src/solver-quantum.test.ts",
    ),
    b"2.7": (
        "libs/wbs/domain/contracts/solver/src/revalidate-solver-result.test.ts",
        "libs/wbs/domain/contracts/solver/src/build-solver-request.test.ts",
        "libs/wbs/domain/contracts/solver/src/golden-request.test.ts",
    ),
    b"2.8": (
        "libs/wbs/domain/domain/src/solver-quantum.test.ts",
        "libs/wbs/domain/domain/src/solver-quantum-golden-corpus.test.ts",
    ),
    b"2.9": ("libs/wbs/domain/contracts/solver/src/revalidate-solver-result.test.ts",),
    b"2.11": (
        "libs/wbs/domain/contracts/solver/src/quantised-baseline.test.ts",
        "libs/wbs/domain/contracts/solver/src/baseline-feasibility.test.ts",
        "libs/wbs/domain/contracts/solver/src/golden-request.test.ts",
        "libs/wbs/adapters/solver-py/tests/test_bound.py",
    ),
    b"3.1": (
        "libs/wbs/adapters/store-sqlite/src/optimized-schedule-cache.db.test.ts",
        "libs/wbs/adapters/store-sqlite/src/optimized-cache.db.test.ts",
        "apps/wbs/be-01/src/services.db.test.ts",
    ),
    b"3.2": (
        "libs/wbs/adapters/store-sqlite/src/optimization-generation.db.test.ts",
        "libs/wbs/adapters/store-sqlite/src/optimization-queue.db.test.ts",
        "libs/wbs/adapters/store-sqlite/src/optimized-schedule-cache.db.test.ts",
    ),
    b"3.1b": ("libs/wbs/adapters/store-sqlite/src/optimized-schedule-cache.db.test.ts",),
    b"3.7": ("libs/wbs/adapters/store-sqlite/src/optimized-schedule-cache.db.test.ts",),
    b"3.8": ("libs/wbs/adapters/store-sqlite/src/optimizer-rows.db.test.ts",),
    b"4.1": (
        OPTIMIZED_CACHE_TEST,
        "libs/wbs/adapters/store-sqlite/src/optimization-generation.db.test.ts",
    ),
    b"4.1b": (OPTIMIZED_CACHE_TEST,),
    b"4.2": (OPTIMIZED_CACHE_TEST,),
    b"4.3": (OPTIMIZED_CACHE_TEST,),
    b"4.4": (OPTIMIZED_CACHE_TEST,),
    b"4.5": (OPTIMIZED_CACHE_TEST,),
    b"4.6": (OPTIMIZED_CACHE_TEST,),
    b"4.7": (OPTIMIZED_CACHE_TEST,),
    b"4.10b": ("libs/wbs/domain/domain/src/schedule-placement-order.test.ts",),
    b"4.11": (
        "apps/wbs/be-01/src/service/optimized-plan-read.test.ts",
        "apps/wbs/be-01/src/service/optimized-plan-read-annotations.test.ts",
        "libs/wbs/domain/domain/src/schedule-annotate.test.ts",
        "libs/wbs/domain/domain/src/schedule-joint-capacity.test.ts",
    ),
    b"4.11b": (
        "libs/wbs/domain/domain/src/publication-guard.test.ts",
        "libs/wbs/adapters/store-sqlite/src/optimized-cache.db.test.ts",
    ),
    b"4.11c": ("libs/wbs/domain/domain/src/schedule-joint-capacity.test.ts",),
    b"4.12b": (
        "libs/wbs/domain/contracts/solver/src/optimized-result-dto.ts",
        "libs/wbs/adapters/store-sqlite/src/optimized-schedule-cache.db.test.ts",
        "libs/wbs/adapters/store-sqlite/src/optimized-cache.db.test.ts",
    ),
    b"3b.1": (
        "apps/wbs/be-01/drizzle/20260904140000_add_project_settings/migration.sql",
        "libs/wbs/adapters/store-sqlite/src/work-package-settings.db.test.ts",
        "libs/wbs/domain/contracts/solver/src/wire-vocabulary.test.ts",
    ),
    b"3b.2": (
        "libs/wbs/adapters/store-sqlite/src/work-package.db.test.ts",
        "apps/wbs/be-01/src/controller/work-package.controller.test.ts",
    ),
    b"3b.3": (
        "apps/wbs/be-01/src/controller/work-package.controller.test.ts",
    ),
    b"3b.4": ("apps/wbs/be-01/src/controller/work-package.controller.test.ts",),
    b"3b.5": (
        "libs/wbs/adapters/store-sqlite/src/work-package-settings.db.test.ts",
    ),
    b"3b.7": (
        "apps/wbs/be-01/drizzle/20260904140000_add_project_settings/down.sql",
        "libs/wbs/adapters/store-sqlite/src/work-package-settings.db.test.ts",
    ),
}
NODE_ROLE_BASE = "b039b95f223d3cf2529716e752ec0c7c13243657"
NODE_ROLE_TASK_PATH = "openspec/changes/separate-node-roles/tasks.md"
NODE_ROLE_TASKS = {
    b"1.1": ("tools/tool-fleet/src/contracts.test.ts",),
    b"1.2": (
        "tools/tool-fleet/src/contracts.test.ts",
        "tools/tool-fleet/src/placement.test.ts",
        "tools/tool-fleet/src/node-access.test.ts",
        "infra/ansible/tests/node-roles.test.ts",
        "tools/tool-fleet/src/ansible.test.ts",
    ),
    b"1.8": (
        "infra/versions/toolchain.json",
        "infra/ansible/tests/node-roles.test.ts",
        "tools/tool-fleet/src/ansible.test.ts",
        "tools/tool-fleet/src/node-access.test.ts",
        "tools/tool-fleet/src/placement.test.ts",
        "tools/tool-fleet/src/access-policy.test.ts",
    ),
    b"1.9": (
        "infra/ansible/tests/node-roles.test.ts",
        "tools/tool-fleet/src/node-access.test.ts",
        "tools/tool-fleet/src/placement.test.ts",
        "tools/tool-fleet/src/ansible.test.ts",
    ),
}

MODULE_ALIGNMENT_BASE = "0faf66e04eef18f02b0d9bf40c337fad37795d1f"
MODULE_ALIGNMENT_TASK_PATH = "openspec/changes/adopt-di-composition/tasks.md"
MODULE_ALIGNMENT_TASKS = {
    b"7.5": (
        "apps/twilight-structure/twilight-burokrat/cli/src/policy/pilot-policy.test.ts",
        "tools/tool-devsync/src/module-labels.test.ts",
    ),
    b"7.6": ("tools/tool-devsync/src/module-labels.test.ts",),
}


def reviewed_task_blocks(owners):
    return re.compile(
        rb"(?ms)^(- \[x\] (" + b"|".join(map(re.escape, owners))
        + rb") [^\n]*\n)(.*?)(?=^- \[[x ]\] |^#{1,3} |\Z)"
    )



def revised(change, original):
    ticket = CHANGES[change]
    old = (
        "TDD slices for the change described in `proposal.md`, `design.md` and\n"
        "`specs/scheduler-optimization/spec.md`. Every slice names the test that proves\n"
        "it; every safety check names the negative test watched failing with the check\n"
        f"removed (R5). Nothing here is implemented yet — this is the plan {ticket}\n"
        "delivers, and implementation lands as its own queue tasks."
    ).encode()
    new = (
        f"{ticket} scoped this plan. Its implementation was assigned to separate\n"
        "queue tasks. The change's proposal, design and\n"
        "`specs/scheduler-optimization/spec.md` describe the intended behavior.\n"
        "\n"
        "The task list below records subsequent progress."
    ).encode()
    if original.count(old) != 1 or old.count(b"\n") != new.count(b"\n"):
        raise ValueError(f"Unexpected planning introduction in {change}")
    return original.replace(old, new)


def pinned_task_file(revision, path):
    return subprocess.check_output([
        "git", "--no-replace-objects", "-C", REPO, "show", f"{revision}:{path}",
    ])


def restore_reviewed_task_details(working, revision, path, owners, labels=None):
    labels = labels or {}
    pinned = pinned_task_file(revision, path)
    pattern = reviewed_task_blocks(owners)
    originals = {block[2]: block for block in pattern.finditer(pinned)}
    seen = set()

    def restore(block):
        number = block[2]
        if number in seen or number not in originals:
            raise ValueError(f"Ambiguous reviewed task {path}:{number.decode()}")
        seen.add(number)
        original = originals[number]
        first = pinned.count(b"\n", 0, original.start(3)) + 1
        last = pinned.count(b"\n", 0, original.end(3))
        ref = (
            f"https://github.com/Prosperous-Unification/puni-00/blob/{revision}/"
            f"{path}?plain=1#L{first}-L{last}"
        ).encode()
        body = block[3]
        if (
            block[1] != labels.get(number, original[1])
            or len(body) >= len(original[3])
            or body.count(ref) != 1
            or any(("](/" + owner + ")").encode() not in body or not (REPO / owner).is_file()
                   for owner in owners[number])
        ):
            raise ValueError(f"Task evidence differs at {path}:{number.decode()}")
        return original[0]

    restored = pattern.sub(restore, working)
    if seen != owners.keys() or restored != pinned:
        raise ValueError(f"Replay changed text outside the approved completed tasks in {path}")
    return restored


def observe_change(path, apply, openspec):
    answer = apply()
    for task in answer["tasks"]:
        source = Path(task["sourcePath"])
        line = source.read_bytes().splitlines()[task.pop("line") - 1]
        task["sourceLine"] = line.decode()
    change = path.parent.name
    shown = json.loads(openspec("show", change, "--json"))
    validated = json.loads(openspec("validate", change, "--json"))
    for entry in validated["items"]:
        entry.pop("durationMs", None)
    return answer, shown, validated


def check_withdrawal(path, working, apply, openspec):
    """Compare two closed TASK-260 paragraphs while preserving complete open task text."""
    previous = path.read_bytes()
    compressed = working
    working = restore_reviewed_task_details(
        working, SCHEDULER_CACHE_BASE, SCHEDULER_TASK_PATH, CACHE_TASKS,
        SCHEDULER_REVIEWED_LABELS,
    )
    original_labels = {
        block[2]: block[1].decode().rstrip("\n")
        for block in reviewed_task_blocks(SCHEDULER_REVIEWED_LABELS).finditer(working)
    }
    start = b"- [x] 1.7 **WITHDRAWN"
    end = b"- [x] 1.9 Extend"

    def split(body):
        if body.count(start) != 1 or body.count(end) != 1:
            raise ValueError("Missing or ambiguous scheduler task boundaries")
        left, rest = body.split(start)
        middle, right = rest.split(end)
        return left, start + middle, end + right

    _, older, _ = split(previous)
    left, handoff, right = split(working)
    before_handoff = left + older + right
    if sha256(handoff).hexdigest() != "b0892232255f9be166f9c72accb8c7a37253385282d8e4c40255fad63ce69570":
        raise ValueError("The reviewed TASK-260 handoff changed")


    try:
        path.write_bytes(before_handoff)
        before = observe_change(path, apply, openspec)
        path.write_bytes(working)
        if observe_change(path, apply, openspec) != before:
            raise ValueError("Handoff changed the task registry, specification or validation")
        path.write_bytes(compressed)
        after = observe_change(path, apply, openspec)
        for number, approved in SCHEDULER_REVIEWED_LABELS.items():
            new_label = approved.decode().rstrip("\n")
            reviewed = [
                task for task in after[0]["tasks"]
                if task["sourceLine"] == new_label and task["done"] is True
            ]
            if len(reviewed) != 1 or reviewed[0]["description"] != new_label.removeprefix("- [x] "):
                raise ValueError(f"The reviewed scheduler task label differs: {number.decode()}")
            original_label = original_labels[number]
            reviewed[0]["sourceLine"] = original_label
            reviewed[0]["description"] = original_label.removeprefix("- [x] ")
        if after != before:
            raise ValueError("Cache task reductions changed native task or specification evidence")
        for number in (b"1.7", b"1.8"):
            checkbox = b"- [x] " + number + b" **WITHDRAWN"
            if handoff.count(checkbox) != 1:
                raise ValueError("Expected one checked withdrawal per task")
            path.write_bytes(left + handoff.replace(checkbox, checkbox.replace(b"[x]", b"[ ]")) + right)
            changed = apply()
            if changed["progress"]["remaining"] != before[0]["progress"]["remaining"] + 1 or not any(
                not task["done"] and task["description"].startswith(number.decode() + " **WITHDRAWN")
                for task in changed["tasks"]
            ):
                raise ValueError("OpenSpec failed to surface a reopened scheduler task")
    finally:
        path.write_bytes(previous)


def check_deadline_checkpoint(path, working, apply):
    """Replay the integrated deadline reduction and the one shortened checked label."""
    checkpoint = pinned_task_file(
        "430007febc67cdb0989f70474c2716c3c70af76a",
        "openspec/changes/work-item-deadline/tasks.md",
    )
    if working != checkpoint:
        raise ValueError("Working deadline tasks differ from the integrated review")
    pending = re.compile(rb"(?ms)^- \[ \].*?(?=^- \[[x ]\] |^#{1,3} |\Z)")
    previous = path.read_bytes()
    if pending.findall(working) != pending.findall(previous):
        raise ValueError("The deadline review changed a pending task body")
    before = apply()
    try:
        path.write_bytes(working)
        after = apply()
        def identity(task):
            return {key: value for key, value in task.items() if key != "line"}

        changes = [
            (old, new)
            for old, new in zip(before["tasks"], after["tasks"], strict=True)
            if identity(old) != identity(new)
        ]
        if (
            len(changes) != 1
            or not changes[0][0]["done"]
            or not changes[0][0]["description"].startswith("8.3 The CP-SAT constraint")
            or changes[0][1]["description"] != (
                "8.3 The [CP-SAT deadline clause](/libs/wbs/adapters/solver-py/src/wbs_solver/model.py)"
            )
            or identity({**changes[0][1], "description": changes[0][0]["description"]})
                != identity(changes[0][0])
            or {**after, "tasks": before["tasks"]} != before
        ):
            raise ValueError("The deadline review changed native evidence beyond checked task 8.3")
    finally:
        path.write_bytes(previous)


def check_reviewed_change(workspace, revision, task_path, owners, openspec):
    change_dir = Path(task_path).parent
    source = subprocess.check_output([
        "git", "--no-replace-objects", "-C", REPO, "archive", revision, str(change_dir),
    ])
    with tarfile.open(fileobj=io.BytesIO(source)) as frozen:
        frozen.extractall(workspace, filter="data")
    path = workspace / task_path
    working = (REPO / task_path).read_bytes()
    restore_reviewed_task_details(working, revision, task_path, owners)

    def apply():
        return json.loads(openspec("instructions", "apply", "--change", change_dir.name, "--json"))

    before = observe_change(path, apply, openspec)
    path.write_bytes(working)
    if observe_change(path, apply, openspec) != before:
        raise ValueError(f"Reviewed reductions changed native task evidence in {task_path}")


def replay(bun, check_edits):
    cli = REPO / "node_modules/@fission-ai/openspec/bin/openspec.js"
    with tempfile.TemporaryDirectory(prefix="openspec-task-review-") as directory:
        scratch = Path(directory)
        workspace = scratch / "repository"
        workspace.mkdir()
        home = scratch / "home"
        home.mkdir()
        env = {"HOME": str(home), "PATH": os.defpath, "XDG_CONFIG_HOME": str(home / "config"),
               "XDG_DATA_HOME": str(home / "data"), "OPENSPEC_TELEMETRY": "0"}
        def openspec(*args):
            return subprocess.run([bun, cli, *args], cwd=workspace, env=env, check=True,
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout
        if openspec("--version").strip() != b"1.14.3" or subprocess.check_output([bun, "--version"]).strip() != b"1.4.4":
            raise ValueError("Expected OpenSpec 1.14.3 and Bun 1.4.4")
        archive = scratch / "source.tar"
        with archive.open("wb") as out:
            subprocess.run(["git", "-C", REPO, "archive", BASE, "openspec"], stdout=out, check=True)
        with tarfile.open(archive) as frozen:
            frozen.extractall(workspace, filter="data")
        listed = {entry["name"] for entry in json.loads(openspec("list", "--json"))["changes"]}
        def inspect(path):
            change = path.parent.name
            if change not in listed:
                raise ValueError(f"Not an active change: {change}")
            def apply():
                return json.loads(openspec("instructions", "apply", "--change", change, "--json"))
            body = path.read_bytes()
            answer = apply()
            if change in CHANGES:
                edited = revised(change, body)
                path.write_bytes(edited)
                if apply() != answer:
                    raise ValueError(f"Revised guidance altered CLI output: {change}")
                if check_edits:
                    working = (REPO / path.relative_to(workspace)).read_bytes()
                    if change == "dual-optimized-scheduler":
                        check_withdrawal(path, working, apply, openspec)
                    else:
                        check_deadline_checkpoint(path, working, apply)
            tasks = answer["tasks"]
            lines = body.splitlines()
            in_fence = set()
            fence = None
            for line_number, line in enumerate(lines, 1):
                marker = re.match(rb"^ {0,3}(`{3,}|~{3,})(.*)$", line)
                if fence is None and marker:
                    fence = marker[1]
                elif fence is not None and marker and marker[1].startswith(fence) and not marker[2].strip():
                    fence = None
                elif fence is not None:
                    in_fence.add(line_number)
            digest = sha256()
            in_file = fenced = 0
            for task in tasks:
                source = Path(task["sourcePath"]).relative_to(workspace)
                line = task["line"]
                if workspace / source == path:
                    in_file += 1
                    fenced += line in in_fence
                identity = [task["id"], str(source), line, task["description"], task["done"]]
                digest.update(json.dumps(identity, ensure_ascii=False, separators=(",", ":")).encode() + b"\n")
            p = answer["progress"]
            return [str(path.relative_to(workspace)), sha256(body).hexdigest(), len(body), answer["schemaName"],
                    answer["state"], p["total"], p["complete"], p["remaining"], in_file,
                    len(tasks)-in_file, fenced, digest.hexdigest()]
        paths = sorted(workspace.glob("openspec/changes/*/tasks.md"))
        with ThreadPoolExecutor(max_workers=4) as pool:
            rows = list(pool.map(inspect, paths))
        if check_edits:
            for revision, task_path, owners in (
                (NODE_ROLE_BASE, NODE_ROLE_TASK_PATH, NODE_ROLE_TASKS),
                (MODULE_ALIGNMENT_BASE, MODULE_ALIGNMENT_TASK_PATH, MODULE_ALIGNMENT_TASKS),
            ):
                check_reviewed_change(workspace, revision, task_path, owners, openspec)

    out = io.StringIO()
    writer = csv.writer(out, delimiter="\t", lineterminator="\n")
    writer.writerow(["path", "sha256", "bytes", "schema", "state", "total", "complete", "remaining",
                     "listed_in_file", "listed_elsewhere", "listed_in_fences", "task_identity_sha256"])
    writer.writerows(rows)
    return out.getvalue().encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bun", required=True)
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--check-edits", action="store_true")
    args = parser.parse_args()
    expected = replay(args.bun, args.check_edits)
    receipt = HERE / "task-review-native.tsv.gz"
    if args.write:
        receipt.write_bytes(gzip.compress(expected, mtime=0))
    elif gzip.decompress(receipt.read_bytes()) != expected:
        raise SystemExit("Task registry receipt differs")
    print(f"Verified {len(expected.splitlines())-1} files and source-located task identities")
