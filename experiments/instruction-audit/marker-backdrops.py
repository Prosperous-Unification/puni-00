"""Replay each omitted chart backdrop and the rounded label decision against both suites."""

import argparse
import csv
import json
import math
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

AUDIT = Path(__file__).resolve().parent
ROOT = AUDIT.parents[1]
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
MODULE = Path("libs/wbs/domain/domain/src/marker-color.ts")
SUITE = MODULE.with_name("marker-color.test.ts")
PAINT = [
    "libs/shared/adapters/ui-saas-01/src/theme.css",
    "apps/wbs/fe-01/src/styles.css",
]


def original(path):
    return subprocess.check_output(["git", "-C", ROOT, "show", f"{BASE}:{path}"])


def replace_once(source, old, new):
    if source.count(old) != 1:
        raise ValueError(f"Expected exactly one injection location: {old}")
    return source.replace(old, new)


def verify_palette(bun):
    change = Path("openspec/changes/gantt-calendar-markers")
    frozen = original(change / "verify.md").decode()
    report = json.loads(subprocess.check_output([bun, ROOT / "libs/wbs/domain/domain/src/measure-marker-palette.ts"], cwd=ROOT))

    def table(prefix):
        section = frozen[frozen.index(prefix):].split("\n\n", 1)[0]
        return [[cell.strip().strip("`") for cell in line.strip("|").split("|")]
                for line in section.splitlines()]

    matrix = table("| entry     | light:base")
    backdrop_names = [row["name"] for row in report["backdrops"]]
    assert len(backdrop_names) == len(set(backdrop_names)) == 20
    assert matrix[0][1:] == backdrop_names
    assert len(report["palette"]) == 8
    for summary, ratios, entry in zip(table("| entry     | fill")[2:], matrix[2:], report["palette"], strict=True):
        assert summary == [entry["name"], entry["fill"], entry["label"], f'{entry["luminance"]:.5f}',
                           f'{entry["minimum"]:.4f}', f'{entry["inkRatio"]:.4f}']
        assert ratios == [entry["name"], *[f'{entry["ratios"][name]:.3f}' for name in backdrop_names]]
    assert {theme + ":" + name: color for name, light, dark in table("| backdrop  ")[2:]
            for theme, color in [("light", light), ("dark", dark)]} == {
        row["name"]: row["color"] for row in report["backdrops"]}
    suite = (ROOT / SUITE).read_text()
    for marker_id, hash_value, slot, labelled_fill in table("| marker id")[2:]:
        entry = report["palette"][int(slot)]
        assert int(hash_value) % 8 == int(slot)
        assert labelled_fill.replace("`", "") == f'{entry["fill"]} ({entry["name"]})'
        assert f"['{marker_id}', {hash_value}, '{entry['fill']}']" in suite

    def luminance(color):
        channels = [int(color[i:i+2], 16) / 255 for i in (1, 3, 5)]
        return sum(weight * (v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4)
                   for weight, v in zip((.2126, .7152, .0722), channels))

    grounds = {row["name"]: luminance(row["color"]) for row in report["backdrops"]}
    light = min(v for name, v in grounds.items() if name.startswith("light:"))
    dark = max(v for name, v in grounds.items() if name.startswith("dark:"))
    ceiling = math.sqrt((light + .05) / (dark + .05))
    alternative = ["#f70100", "#a96f00", "#3e8c04", "#058e40", "#0486a5", "#5d6afe", "#bc31fa", "#eb0193"]
    improved = min((max(luminance(c), v) + .05) / (min(luminance(c), v) + .05)
                   for c in alternative for v in grounds.values())
    actual = min(entry["minimum"] for entry in report["palette"])
    assert actual < improved < ceiling
    print(f"Reproduced 8 summaries, 160 ratios and 20 backdrops. Minima {actual:.6f} and {improved:.6f}; ceiling {ceiling:.6f}.")


def verify(bun):
    source = original(MODULE).decode()
    old_suite, new_suite = original(SUITE), (ROOT / SUITE).read_bytes()
    names = re.findall(r"name: '(light:[^']+|dark:[^']+)'", source)
    if len(names) != 20 or len(set(names)) != 20:
        raise ValueError("Expected twenty different pinned surfaces")
    with (AUDIT / "marker-backdrop-faults.tsv").open() as stream:
        observations = list(csv.DictReader(stream, delimiter="\t"))
    if [row["omitted_backdrop"] for row in observations] != ["restored", *names]:
        raise ValueError("The receipt must include the restoration and every injected fault in order")
    with tempfile.TemporaryDirectory(prefix="marker-backdrops-") as directory:
        scratch = Path(directory)
        for path in [MODULE, *PAINT]:
            dest = scratch / path
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(original(path))

        def test(suite, expected, witness=None):
            (scratch / SUITE).write_bytes(suite)
            tested = subprocess.run(
                [bun, "test", "./" + str(SUITE)], cwd=scratch,
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            )
            if tested.returncode != expected or (witness and witness not in tested.stdout):
                raise ValueError(tested.stdout.decode())

        for row in observations:
            name = row["omitted_backdrop"]
            revised = source
            if name != "restored":
                loop = "for (const backdrop of MARKER_BACKDROPS) {"
                revised = replace_once(source, loop, loop + f"\n    if (backdrop.name === '{name}') continue;")
            (scratch / MODULE).write_text(revised)
            test(old_suite, int(row["original_suite_exit"]))
            expected = int(name != "restored")
            if int(row["revised_suite_exit"]) != expected:
                raise ValueError(f"Invalid recorded decision: {name}")
            test(new_suite, expected, name.encode() if expected else None)

        precise = "return onBlack >= onWhite ? '#000000' : '#ffffff';"
        rounded = "return Math.round(onBlack * 1000) >= Math.round(onWhite * 1000) ? '#000000' : '#ffffff';"
        (scratch / MODULE).write_text(replace_once(source, precise, rounded))
        test(old_suite, 0)
        test(new_suite, 1, b"chooses the higher-contrast ink on either side")
    print("Reproduced 20 omission pairs, both restorations and the rounded-contrast fault.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bun", default=shutil.which("bun"))
    options = parser.parse_args()
    if not options.bun:
        parser.error("Pass --bun with the pinned Bun executable")
    verify_palette(options.bun)
    verify(options.bun)
