from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from cad.document.cad_process import MAX_DIAGNOSTIC_CHARS, resolved_command, subprocess_summary


class ResolvedCommandTest(unittest.TestCase):
    def test_blank_commands_resolve_to_nothing(self) -> None:
        self.assertIsNone(resolved_command(None))
        self.assertIsNone(resolved_command(""))
        self.assertIsNone(resolved_command("   "))

    def test_existing_files_win_over_path_lookup(self) -> None:
        with tempfile.TemporaryDirectory(prefix="foundry-cad-proc-") as tmp:
            candidate = Path(tmp) / "tool.exe"
            candidate.write_bytes(b"")
            resolved = resolved_command(str(candidate))
            self.assertIsNotNone(resolved)
            self.assertTrue(resolved.is_file())
            self.assertEqual(resolved, candidate.resolve())

    def test_unresolvable_commands_stay_none(self) -> None:
        self.assertIsNone(resolved_command(str(Path("Z:") / "definitely-missing-tool.exe")))


class SubprocessSummaryTest(unittest.TestCase):
    def test_captures_exit_code_and_streams(self) -> None:
        code, stdout, stderr = subprocess_summary(
            [sys.executable, "-c", "print('out-line'); raise SystemExit(3)"],
            30,
        )
        self.assertEqual(code, 3)
        self.assertIn("out-line", stdout)
        self.assertEqual(stderr, "")

    def test_diagnostic_output_is_bounded(self) -> None:
        code, stdout, _stderr = subprocess_summary(
            [sys.executable, "-c", "print('x' * 200000)"],
            60,
        )
        self.assertEqual(code, 0)
        self.assertLessEqual(len(stdout), MAX_DIAGNOSTIC_CHARS)

    def test_timeouts_terminate_the_child(self) -> None:
        with self.assertRaises(subprocess.TimeoutExpired):
            subprocess_summary([sys.executable, "-c", "import time; time.sleep(60)"], 1)


if __name__ == "__main__":
    unittest.main()
