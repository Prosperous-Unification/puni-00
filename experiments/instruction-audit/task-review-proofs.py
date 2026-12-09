"""Re-run two scheduler task fault claims against immutable production code."""

import argparse
import io
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile

BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
REPO = Path(__file__).resolve().parents[2]
DOMAIN = Path("libs/wbs/domain/domain/src")


def replay(bun):
    if subprocess.check_output([bun, "--version"]).strip() != b"1.4.4":
        raise ValueError("Expected Bun 1.4.4")
    with tempfile.TemporaryDirectory(prefix="task-fault-") as folder:
        workspace = Path(folder)
        source = subprocess.check_output(["git", "-C", REPO, "archive", BASE, str(DOMAIN)])
        with tarfile.open(fileobj=io.BytesIO(source)) as archive:
            archive.extractall(workspace, filter="data")
        (workspace / "node_modules").symlink_to(REPO / "node_modules")
        def probe(module, original, broken, names):
            path = workspace / DOMAIN / f"{module}.ts"
            test = DOMAIN / f"{module}.test.ts"
            restored = path.read_text()
            if restored.count(original) != 1:
                raise ValueError(f"Unexpected source for {module}")
            for phase, code in [("original", 0), ("broken", 1), ("restored", 0)]:
                if phase == "broken":
                    path.write_text(restored.replace(original, broken))
                elif phase == "restored":
                    path.write_text(restored)
                run = subprocess.run([bun, "test", str(test), "-t", "|".join(names)], cwd=workspace,
                                     env={"HOME": folder, "PATH": os.defpath, "NO_COLOR": "1"},
                                     text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
                marker = "(fail)" if code else "(pass)"
                if run.returncode != code or not all(
                    any(marker in line and title in line for line in run.stdout.splitlines())
                    for title in names
                ):
                    raise ValueError(f"{module} {phase}: unexpected test outcome\n{run.stdout}")
                print(f"{module} {phase}: exit {code}; {len(names)} named assertions observed")
        probe("workday",
              "  const dayZero = toUtc(nextWorkday(projectStart));\n"
              "  const at = toUtc(previousWorkday(deadline));\n"
              "  if (at.getTime() < dayZero.getTime()) return { kind: 'before-project-start' };\n"
              "  return { kind: 'offset', offset: workdayIndexOf(at) - workdayIndexOf(dayZero) };",
              "  return { kind: 'offset', offset: workdaysBetween(projectStart, deadline) };",
              ["never grants a weekend deadline the following Monday", "never turns a deadline before the plan into offset zero"])
        probe("leaf-constraints", "Math.min(own, noLaterThan)", "Math.max(own, noLaterThan)",
              ["keeps each leaf the EARLIEST of its own deadline and every ancestor’s"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bun", required=True)
    replay(parser.parse_args().bun)
