from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from cad.document.cad_dwg_conversion import normalize_libredwg_line_endings, validated_dxf_cache_path
from cad.document.cad_dxf_validation import validate_normalized_dxf


MINIMAL_DXF_CRCRLF = (
    b"999\r\r\nLibreDWG crcrlf fixture\r\r\n"
    b"  0\r\r\nSECTION\r\r\n  2\r\r\nHEADER\r\r\n"
    b"  9\r\r\n$ACADVER\r\r\n  1\r\r\nAC1027\r\r\n"
    b"  0\r\r\nENDSEC\r\r\n  0\r\r\nEOF\r\r\n"
)

NATIVE_PATH_VAR = "CAD_NATIVE_GEOMETRY_KERNEL_PATH"
NATIVE_REQUIRED_VAR = "CAD_NATIVE_GEOMETRY_REQUIRED"
VENDORED_NATIVE_GEOMETRY = (
    Path(__file__).resolve().parents[6]
    / ".codex-runtime"
    / "cad-takeoff"
    / "native-build-windows-vs18"
    / "Release"
    / "foundry-cad-geometry-kernel.exe"
)


class LineEndingBackendTest(unittest.TestCase):
    def setUp(self) -> None:
        self._previous_env = {
            name: os.environ.get(name) for name in (NATIVE_PATH_VAR, NATIVE_REQUIRED_VAR)
        }
        for name in (NATIVE_PATH_VAR, NATIVE_REQUIRED_VAR):
            os.environ.pop(name, None)

    def tearDown(self) -> None:
        for name, value in self._previous_env.items():
            if value is None:
                os.environ.pop(name, None)
            else:
                os.environ[name] = value

    def _fixture(self, tmp: str) -> Path:
        path = Path(tmp) / "normalized.dxf"
        path.write_bytes(MINIMAL_DXF_CRCRLF)
        return path

    def test_python_fallback_collapses_crcrlf_without_a_kernel(self) -> None:
        with tempfile.TemporaryDirectory(prefix="foundry-cad-crlf-") as tmp:
            path = self._fixture(tmp)
            self.assertTrue(normalize_libredwg_line_endings(path))
            data = path.read_bytes()
            self.assertNotIn(b"\r\r\n", data)
            self.assertIn(b"\r\n", data)
            validate_normalized_dxf(path)

    def test_native_required_without_kernel_fails_closed(self) -> None:
        os.environ[NATIVE_REQUIRED_VAR] = "1"
        with tempfile.TemporaryDirectory(prefix="foundry-cad-crlf-") as tmp:
            path = self._fixture(tmp)
            with self.assertRaisesRegex(RuntimeError, "CAD_NATIVE_GEOMETRY_KERNEL_PATH"):
                normalize_libredwg_line_endings(path)
            # The canonical source bytes stay untouched for forensics.
            self.assertIn(b"\r\r\n", path.read_bytes())

    @unittest.skipUnless(VENDORED_NATIVE_GEOMETRY.is_file(), "vendored native kernel is not built")
    def test_vendored_native_kernel_normalizes_and_reports_metrics(self) -> None:
        os.environ[NATIVE_PATH_VAR] = str(VENDORED_NATIVE_GEOMETRY)
        with tempfile.TemporaryDirectory(prefix="foundry-cad-crlf-") as tmp:
            path = self._fixture(tmp)
            self.assertTrue(normalize_libredwg_line_endings(path))
            self.assertNotIn(b"\r\r\n", path.read_bytes())
            validate_normalized_dxf(path)
            self.assertFalse(normalize_libredwg_line_endings(path))


class LineEndingNormalizationTest(unittest.TestCase):
    def test_crcrlf_are_collapsed_and_reported(self) -> None:
        with tempfile.TemporaryDirectory(prefix="foundry-cad-crlf-") as tmp:
            path = Path(tmp) / "normalized.dxf"
            path.write_bytes(MINIMAL_DXF_CRCRLF)
            changed = normalize_libredwg_line_endings(path)
            self.assertTrue(changed)
            data = path.read_bytes()
            self.assertNotIn(b"\r\r\n", data)
            self.assertIn(b"\r\n", data)
            # The canonical file must satisfy the governed validation gate.
            validate_normalized_dxf(path)

    def test_clean_files_pass_through_untouched(self) -> None:
        with tempfile.TemporaryDirectory(prefix="foundry-cad-crlf-") as tmp:
            path = Path(tmp) / "normalized.dxf"
            path.write_bytes(MINIMAL_DXF_CRCRLF.replace(b"\r\r\n", b"\r\n"))
            self.assertFalse(normalize_libredwg_line_endings(path))
            validate_normalized_dxf(path)

    def test_cache_path_version_bumps_invalidate_stale_canonical_forms(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = validated_dxf_cache_path(Path(tmp), "a" * 64)
            self.assertTrue(target.name.endswith(".v5.dxf"))


if __name__ == "__main__":
    unittest.main()
