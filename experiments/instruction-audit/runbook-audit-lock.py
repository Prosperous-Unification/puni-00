"""Exercise both operator status paths in a disposable, networkless Linux namespace."""

import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
DASH = "apps/twilight-structure/twilight-dash/cli/src"
GUIDE = "docs/runbook-h2-heavy-lock-owner.md"


def run(args, code=0, **kwargs):
    completed = subprocess.run(args, capture_output=True, text=True, **kwargs)
    if completed.returncode != code:
        raise ValueError(f"Unexpected exit {completed.returncode}, expected {code}: {completed.stderr}")
    return completed.stdout, completed.stderr


def probe():
    guide = Path("/repo", GUIDE).read_text()
    shell = re.search(r"ssh h2puni 'bash -s' <<'SH'\n(.*?)\nSH\n", guide, re.S)
    if shell is None:
        raise ValueError("Owner diagnostic not found")
    cache = Path("/home/puni1/.cache")
    lock = cache / "wbs-heavy-work.lock.d"
    queue = cache / "wbs-heavy-work.lock.queue"
    checked = []
    def holder(code, message):
        stdout, stderr = run(["bash", "-s"], code, input=shell[1])
        if message not in stdout + stderr:
            raise ValueError(f"Missing status observation: {message}")
        checked.append(["lock", code, message])
    holder(0, "heavy lock: holder none")
    lock.mkdir()
    holder(75, "Holder claim is in progress")
    lock.rmdir()
    queue.mkdir()
    (queue / "not-a-ticket").write_text("fixture\n")
    holder(70, "not a <nanoseconds>-<pid> ticket")
    (queue / "not-a-ticket").unlink()
    queue.rmdir()
    invocation = ["bash", "-c", "source /repo/bin/heavy-lock-lib.sh; HEAVY_LOCK_JOB_TYPE=gate run_heavy_job -- /usr/bin/printf payload-ran"]
    stdout, _ = run(invocation)
    if stdout != "payload-ran":
        raise ValueError("Unenrolled payload did not run")
    checked.append(["dispatch", 0, "unenrolled payload ran"])
    ledger = Path("/home/puni1/.local/share/dash/host-pool/.dash/resources.sqlite")
    ledger.parent.mkdir(parents=True)
    ledger.touch()
    stdout, stderr = run(invocation, 70)
    if stdout or "is missing beside the ledger" not in stderr:
        raise ValueError("A missing enrollment configuration must block the payload")
    checked.append(["dispatch", 70, "missing config beside ledger, no payload"])
    fixture = f"""
      import {{ ampleHost, hostPoolFixture }} from './{DASH}/resources/host-pool.test.fixture';
      import {{ ResourceRuntime, loadResourceConfiguration }} from './{DASH}/resources/runtime';
      import {{ HostJobRunRecords }} from './{DASH}/ops/run-records';
      import {{ fakeCredential }} from './{DASH}/compute/testing/credential';
      const pool = hostPoolFixture({{cpuCores: 8, memoryGib: 15, headroom: {{cpuCores: 0, memoryGib: 2}}, gateTrees: 0, credential: fakeCredential()}});
      ResourceRuntime.initialize(loadResourceConfiguration(pool.config), {{ read: () => Date.now() }}, ampleHost).close();
      HostJobRunRecords.open(pool.root, false).close();
      console.log(JSON.stringify([pool.config, HostJobRunRecords.pathOf(pool.root)]));
    """
    config, records = map(Path, json.loads(run(["bun", "-e", fixture], cwd="/repo")[0]))
    selected = Path("/home/puni1/.config/dash/host-pool.json")
    selected.parent.mkdir(parents=True)
    shutil.copy2(config, selected)
    match = re.search(r"^bun [^\n]* ops job status --config [^\n]+$", guide, re.M)
    if match is None:
        raise ValueError("Published Dash invocation not found")
    argv = [os.path.expanduser(word) for word in match[0].split()]
    stdout, _ = run(argv, cwd="/repo")
    if "running none" not in stdout or "waiting none" not in stdout:
        raise ValueError(f"Idle pool did not report its jobs: {stdout}")
    checked.append(["dash", 0, "running none / waiting none"])
    records.rename(records.with_suffix(".fixture-missing"))
    _, stderr = run(argv, 70, cwd="/repo")
    if "host job run records" not in stderr or "are missing" not in stderr or records.exists():
        raise ValueError("Status failed to distinguish missing records from an idle pool")
    checked.append(["dash", 70, "missing run records, no database created"])
    print(json.dumps(checked))


def launch(bun):
    if subprocess.check_output([bun, "--version"]).strip() != b"1.4.4":
        raise ValueError("Expected Bun 1.4.4")
    with tempfile.TemporaryDirectory(prefix="runbook-status-") as directory:
        fixture = Path(directory)
        machine = fixture / "machine-id"
        machine.write_text("11111111111111111111111111111111\n")
        cache = fixture / "cache"
        cache.mkdir()
        args = ["bwrap", "--unshare-all", "--die-with-parent", "--new-session", "--clearenv"]
        for path in ["/usr", "/bin", "/lib", "/lib64"]:
            args += ["--ro-bind", path, path]
        args += ["--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--dir", "/etc",
                 "--ro-bind", str(machine), "/etc/machine-id", "--dir", "/home", "--dir", "/home/puni1",
                 "--bind", str(cache), "/home/puni1/.cache", "--ro-bind", str(REPO/"bin"), "/home/puni1/puni-00-gate-launcher/bin",
                 "--ro-bind", str(REPO), "/repo", "--ro-bind", str(Path(bun).resolve()), "/fixture/bin/bun",
                 "--setenv", "HOME", "/home/puni1", "--setenv", "PATH", "/fixture/bin:/usr/bin:/bin",
                 "--setenv", "LANG", "C.UTF-8", "--chdir", "/repo",
                 "/usr/bin/python3", "/repo/experiments/instruction-audit/runbook-audit-lock.py", "--inside-fixture"]
        subprocess.run(args, check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bun")
    parser.add_argument("--inside-fixture", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.inside_fixture:
        if Path("/proc/net/dev").read_text().count(":") != 1 or Path("/etc/machine-id").read_text().strip() != "1"*32:
            raise ValueError("Refusing outside the synthetic network namespace")
        probe()
    elif args.bun:
        launch(args.bun)
    else:
        parser.error("Supply --bun /path/to/bun")
