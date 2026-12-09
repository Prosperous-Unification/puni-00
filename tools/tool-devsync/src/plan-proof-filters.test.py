import hashlib
import os
import runpy
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PLANS = ROOT / "docs/superpowers/plans"
CHECK = PLANS / "checks/select-proof-tests.py"


class ProofFilters(unittest.TestCase):
    def test_packet_records(self):
        selector = runpy.run_path(str(CHECK))
        digest = hashlib.sha256()
        for name, sizes in sorted(selector["SLICE_SIZES"].items()):
            (packet,) = PLANS.glob("*/" + name + ".md")
            self.assertIn('select-proof-tests.py "$packet" "$section"', packet.read_text())
            for index in range(1, len(sizes) + 1):
                section = f"8.{index}"
                rows = selector["read_records"](packet, section)
                fields = "\n".join(field for row in rows for field in row)
                digest.update(f"{name}\n{section}\n{fields}\n".encode())
        # All 173 records in the original 25 slice manifests, including their order.
        self.assertEqual(digest.hexdigest(), "333235173a942f3fd78f3b4f98f5f4d45e74d30d843883f5a8b9e9799755a610")

    def check_runner(self, runner, slug, section, count):
        with tempfile.TemporaryDirectory() as folder:
            cwd = Path(folder)
            (cwd / "node_modules").symlink_to(ROOT / "node_modules", target_is_directory=True)
            project = cwd / "apps/wbs/fe-01" if runner == "vitest" else cwd
            src = project / "src"
            src.mkdir(parents=True)
            suite = "src/sample.test.ts" if runner == "vitest" else "."
            module = "vitest" if runner == "vitest" else "bun:test"
            (src / "sample.test.ts").write_text(
                f"import {{test,expect}} from '{module}';\n"
                "test('one choice', () => expect(1).toBe(1));\n"
                "test('two choices', () => expect(1).toBe(1));\n"
            )
            packet = cwd / f"{slug}.md"
            manifest = cwd / "proofs.txt"

            def run(names, title="one choice", *, borrowed=False, extra=()):
                fields = [value for name in names for value in (name, "file.ts", suite, title)]
                block = "\n".join([*fields, *extra]) + "\n"
                neighbor = "### 8.9 Another slice\n" if borrowed else ""
                packet.write_text(f"### {section} Selected slice\n{neighbor}\n```text\n{block}```\n")
                manifest.write_text("previous selection\n")
                child = subprocess.run(
                    [sys.executable, CHECK, packet, section], cwd=cwd, capture_output=True,
                    text=True, env={**os.environ, "TMPDIR": folder},
                )
                if child.returncode == 0:
                    self.assertEqual(manifest.read_text(), block)
                    self.assertEqual(child.stdout.splitlines(), [f"{name} 1 matched | {title}" for name in names])
                else:
                    self.assertFalse(manifest.exists())
                return child

            ids = ["first", "second"][:count]
            valid = run(ids)
            self.assertEqual(valid.returncode, 0, valid.stderr)
            # Proof: the original extraction and selection accepted an adjacent slice's block.
            self.assertNotEqual(run(ids, borrowed=True).returncode, 0)
            self.assertNotEqual(run(ids, extra=["incomplete"]).returncode, 0)
            self.assertNotEqual(run(ids, "no matching test").returncode, 0)
            self.assertNotEqual(run(ids, "choice").returncode, 0)
            if runner == "vitest":
                (src / "sample.test.ts").rename(src / "sample.test.tsx")
                # Proof: the verbose-line counter accepted the similarly named suite.
                wrong_suite = run(ids)
                self.assertIn("different suite", wrong_suite.stderr)
                self.assertNotEqual(wrong_suite.returncode, 0)
            if count == 2:
                # Both shell steps exited zero after removal of a complete record or duplication of its ID.
                self.assertNotEqual(run(ids[:1]).returncode, 0)
                self.assertNotEqual(run(["same", "same"]).returncode, 0)

    def test_vitest(self):
        self.check_runner("vitest", "050-7-h-project-api-ports", "8.2", 1)

    def test_bun(self):
        self.check_runner("bun", "140-1-2-report-libraries-migration", "8.1", 2)


if __name__ == "__main__":
    unittest.main()
