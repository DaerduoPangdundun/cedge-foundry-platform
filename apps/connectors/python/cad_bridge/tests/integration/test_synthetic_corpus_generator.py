from __future__ import annotations

import importlib.util
import tempfile
import unittest
from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parents[6]
GENERATOR_PATH = REPO_ROOT / "tools" / "integrations" / "cad-takeoff" / "generate_synthetic_cad_corpus.py"
SPEC = importlib.util.spec_from_file_location("cad_synthetic_generator", GENERATOR_PATH)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"Unable to load CAD synthetic generator: {GENERATOR_PATH}")
GENERATOR = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(GENERATOR)


class SyntheticCorpusMetadataTest(unittest.TestCase):
    def test_normalization_changes_values_without_corrupting_group_codes(self) -> None:
        source = (
            "  9\n$TDCREATE\n 40\n2450000.123\n  9\n$TDUCREATE\n"
            " 40\n2450000.456\n  9\n$TDUPDATE\n 40\n2450000.789\n"
            "  0\nEOF\n"
        )
        with tempfile.TemporaryDirectory(prefix="foundry-cad-generator-") as temporary:
            path = Path(temporary) / "drawing.dxf"
            path.write_text(source, encoding="utf-8")
            GENERATOR.normalize_volatile_dxf_metadata(path, seed_text="fixture")
            lines = path.read_text(encoding="utf-8").splitlines()
        self.assertEqual(
            [line.strip() for line in lines[::2]],
            ["9", "40", "9", "40", "9", "40", "0"],
        )
        self.assertEqual(lines[3], "2461276.5000000000")
        self.assertEqual(lines[7], "2461276.5000000000")
        self.assertEqual(lines[11], "2461276.5000000000")


if __name__ == "__main__":
    unittest.main()
