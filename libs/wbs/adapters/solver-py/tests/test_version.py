"""Check the solver version fixtures, package metadata and locked dependencies."""

from __future__ import annotations

import json
import re
import sys
import tomllib
import unittest
from pathlib import Path

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = PACKAGE_ROOT.parents[3]
sys.path.insert(0, str(PACKAGE_ROOT / "src"))

from wbs_solver import __version__  # noqa: E402

FIXTURES = REPO_ROOT / "libs" / "wbs" / "domain" / "contracts" / "solver" / "fixtures" / "request"


class VersionPin(unittest.TestCase):
    def test_the_golden_corpus_spends_this_exact_version(self) -> None:
        fixtures = sorted(FIXTURES.glob("valid-*.json"))
        self.assertTrue(fixtures, f"no valid request fixtures under {FIXTURES}")
        for fixture in fixtures:
            with self.subTest(fixture=fixture.name):
                request = json.loads(fixture.read_text())
                self.assertEqual(request["solverVersion"], __version__)
                # The composed field, so a corpus edited on one side only is
                # caught here as well as by the TypeScript prefix test.
                self.assertTrue(
                    request["contractVersion"].endswith(f"+{__version__}"),
                    f"{fixture.name} contractVersion {request['contractVersion']!r} "
                    f"does not end with +{__version__}",
                )

    def test_setuptools_reads_the_version_from_the_package(self) -> None:
        """`version` is dynamic and sourced from `wbs_solver.__version__`.

        Watched red: hard-code a `version = "..."` in pyproject.toml and this
        fails, because the two would then be free to disagree.
        """
        pyproject = tomllib.loads((PACKAGE_ROOT / "pyproject.toml").read_text())
        self.assertEqual(pyproject["project"]["dynamic"], ["version"])
        self.assertNotIn("version", pyproject["project"])
        self.assertEqual(
            pyproject["tool"]["setuptools"]["dynamic"]["version"],
            {"attr": "wbs_solver.__version__"},
        )


class LockPin(unittest.TestCase):
    LOCK = PACKAGE_ROOT / "requirements.lock"

    def parse_lock(self) -> dict[str, str]:
        body = self.LOCK.read_text().replace("\\\n", " ")
        lines = [line.strip() for line in body.splitlines()]
        self.assertIn("--require-hashes", lines)

        pins: dict[str, str] = {}
        for line in lines:
            if not line or line.startswith("#") or line == "--require-hashes":
                continue
            requirement, *hashes = line.split()
            with self.subTest(requirement=requirement):
                match = re.fullmatch(r"([A-Za-z0-9._-]+)==([^\s\\!=<>~;@*,]+)", requirement)
                self.assertIsNotNone(match, f"expected a version pin in {requirement!r}")
                if match is None:
                    continue
                self.assertTrue(hashes, f"{requirement} has no SHA-256 hash")
                for digest in hashes:
                    self.assertRegex(digest, r"\A--hash=sha256:[a-fA-F0-9]{64}\Z")
                name = re.sub(r"[-_.]+", "-", match[1]).lower()
                self.assertNotIn(name, pins, f"{name} has a duplicate lock entry")
                pins[name] = match[2]
        return pins

    def test_every_declared_dependency_is_pinned_to_the_locked_version(self) -> None:
        pyproject = tomllib.loads((PACKAGE_ROOT / "pyproject.toml").read_text())
        declared = {}
        for requirement in pyproject["project"]["dependencies"]:
            name, _, version = requirement.partition("==")
            self.assertTrue(version, f"{requirement!r} is not pinned with ==")
            declared[re.sub(r"[-_.]+", "-", name.strip()).lower()] = version.strip()
        self.assertTrue(declared)

        locked = self.parse_lock()
        for name, version in declared.items():
            with self.subTest(dependency=name):
                self.assertIn(name, locked, f"{name} is declared but absent from requirements.lock")
                self.assertEqual(locked[name], version)


if __name__ == "__main__":
    unittest.main()
