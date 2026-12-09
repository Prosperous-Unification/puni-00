import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from xml.etree import ElementTree

# Record counts for each packet's 8.1, 8.2, … slices, in document order.
SLICE_SIZES = {
    "050-7-f2-delivery-call-sites": (3, 12, 8, 9, 1),
    "050-7-g-project-prerequisites": (10, 9, 7, 11, 6),
    "050-7-h-project-api-ports": (9, 1, 3),
    "050-7-i-session-runtime": (19, 4, 1),
    "050-7-j-project-runtime": (18, 1, 4),
    "050-7-k-log-out": (10, 3),
    "050-7-m-project-replacement": (3, 10),
    "140-1-2-report-libraries-migration": (2, 9),
}


def read_records(packet, section):
    sizes = SLICE_SIZES[packet.stem]
    sections = {f"8.{index}": size for index, size in enumerate(sizes, 1)}
    expected = sections[section]
    lines = packet.read_text(encoding="utf-8").splitlines()
    (start,) = [index for index, line in enumerate(lines) if line.startswith(f"### {section} ")]
    # Stop at the next section so a missing block cannot borrow a later slice.
    end = next(
        (i for i in range(start + 1, len(lines)) if re.match(r"^#{1,3} ", lines[i])),
        len(lines),
    )
    first = lines.index("```text", start + 1, end) + 1
    last = lines.index("```", first, end)
    fields = lines[first:last]
    if len(fields) != expected * 4 or any(not field.strip() for field in fields):
        raise ValueError(f"{section} requires {expected} complete four-line records")
    records = [tuple(fields[i : i + 4]) for i in range(0, len(fields), 4)]
    identifiers = [record[0] for record in records]
    if len(set(identifiers)) != expected:
        raise ValueError(f"{section} contains a duplicate fault ID")
    return records


def check_filter(packet, suite, title, report):
    env = os.environ.copy()
    bun_suite = packet.stem == "140-1-2-report-libraries-migration"
    if bun_suite:
        cwd = Path(suite)
        env.pop("CLAUDECODE", None)
        env.pop("AGENT", None)
        command = [
            "bun", "test", "./src", "-t", title,
            "--reporter=junit", f"--reporter-outfile={report}",
        ]
    else:
        cwd = Path("apps/wbs/fe-01")
        env["TZ"] = "UTC"
        command = ["bunx", "--no-install", "vitest", "run"]
        if packet.stem == "050-7-f2-delivery-call-sites" and suite == "src/test-tiers.test.ts":
            command.extend(["--config", "vitest.node.config.ts"])
        command.extend([suite, "-t", title, "--reporter=junit", "--outputFile", str(report)])
    run = subprocess.run(
        command, cwd=cwd, env=env, stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
    )
    if run.returncode:
        sys.stderr.buffer.write(run.stdout)
        run.check_returncode()
    root = ElementTree.parse(report).getroot()
    passed = []
    for group in root.iter("testsuite"):
        for case in group.findall("testcase"):
            if case.find("failure") is not None or case.find("error") is not None:
                raise ValueError(f"Failed case in report for {title!r}")
            if case.find("skipped") is None:
                passed.append(group)
    if root.tag != "testsuites" or len(passed) != 1:
        raise ValueError(f"Expected exactly one passing test for {title!r}, found {len(passed)}")
    # Vitest path filters can select a .tsx suite when the requested .ts suite is absent.
    if not bun_suite and (cwd / passed[0].attrib["name"]).resolve() != (cwd / suite).resolve():
        raise ValueError(f"Test passed in a different suite than {suite}")


def check_filters(packet, section, scratch):
    destination = scratch / "proofs.txt"
    destination.unlink(missing_ok=True)
    records = read_records(packet, section)
    with tempfile.TemporaryDirectory(dir=scratch) as folder:
        for identifier, _, suite, title in records:
            report = Path(folder).resolve() / "selection.xml"
            report.unlink(missing_ok=True)
            check_filter(packet, suite, title, report)
            print(f"{identifier} 1 matched | {title}", flush=True)
        manifest = Path(folder) / "proofs.txt"
        manifest.write_bytes("".join(field + "\n" for record in records for field in record).encode())
        manifest.replace(destination)


if __name__ == "__main__":
    packet, section = sys.argv[1:]
    check_filters(Path(packet), section, Path(os.environ["TMPDIR"]))
