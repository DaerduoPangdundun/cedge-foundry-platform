from __future__ import annotations

import json
import os
import shutil
import tempfile
import unittest
from pathlib import Path

import bridge

REPO_ROOT = Path(__file__).resolve().parents[6]
VENDORED_DWGREAD = REPO_ROOT / ".codex-runtime" / "cad-takeoff" / "libredwg-0.14.8578-win64" / "dwgread.exe"


def _resolve_dwgread() -> str | None:
    configured = os.environ.get("CAD_TEST_DWGREAD_PATH")
    if configured and Path(configured).is_file():
        return configured
    if VENDORED_DWGREAD.is_file():
        return str(VENDORED_DWGREAD)
    located = shutil.which("dwgread")
    return str(Path(located)) if located else None


def _resolve_source_root() -> tuple[Path, str] | None:
    root_value = os.environ.get("CAD_TEST_SOURCE_ROOT")
    if root_value:
        root = Path(root_value)
        drawings = sorted(root.rglob("*.dwg"))
        if drawings:
            return root, drawings[0].name
        return None
    return None


@unittest.skipUnless(_resolve_dwgread(), "GNU LibreDWG dwgread is not available")
@unittest.skipUnless(_resolve_source_root(), "no real DWG source root is available for integration testing")
class RealDwgIntegrationTest(unittest.TestCase):
    """End-to-end conversion of a production DWG through dwgread → ezdxf.

    The regular suite exercises LibreDWG through hand-built JSON fixtures;
    this test proves the full DWG chain against a real drawing when the
    optional GPL runtime and sample drawings are present locally.
    """

    def setUp(self) -> None:
        resolved = _resolve_source_root()
        assert resolved is not None
        self.source_root, self.dwg_name = resolved
        self.temporary = tempfile.TemporaryDirectory(prefix="foundry-cad-real-dwg-")
        self.artifact_root = Path(self.temporary.name) / "artifacts"
        self.artifact_root.mkdir()
        self.base = {
            "sourceRoot": str(self.source_root),
            "artifactRoot": str(self.artifact_root),
            "file": self.dwg_name,
            "dwgreadPath": _resolve_dwgread(),
            "timeoutSeconds": 120,
        }

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def test_probe_reports_dwgread_ready(self) -> None:
        probe = bridge.dispatch({
            "operation": "probe",
            "sourceRoot": str(self.source_root),
            "artifactRoot": str(self.artifact_root),
            "dwgreadPath": self.base["dwgreadPath"],
        })
        self.assertTrue(probe["ok"])
        self.assertTrue(probe["dwgreadReady"])
        self.assertEqual(probe["documentBackendPolicy"], "canonical_dxf_step_mesh_and_gltf2")
        self.assertFalse(probe["degradedDocumentBackendAllowed"])
        self.assertIn(".dwg", probe["supportedExtensions"])

    def test_extract_materializes_reference_backed_artifacts_from_real_dwg(self) -> None:
        result = bridge.dispatch({**self.base, "operation": "extract"})
        self.assertTrue(result["ok"], result.get("error"))
        manifest_path = Path(result["manifestPath"])
        self.assertTrue(manifest_path.is_file())
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        self.assertEqual(manifest["source"]["format"], "dwg")
        self.assertEqual(manifest["parser"]["backend"], "ezdxf")
        self.assertTrue(manifest["parser"]["libreDwgUsed"])
        self.assertIsNotNone(manifest["normalizedArtifact"])

        tables = {artifact["table"]: artifact for artifact in result["artifacts"]}
        self.assertEqual(set(tables), set(bridge.TABLE_NAMES))
        for table, artifact in tables.items():
            path = Path(artifact["path"])
            self.assertTrue(path.is_file(), table)
            self.assertEqual(bridge.sha256_file(path), artifact["sha256"], table)
        # Derived tables may legitimately be empty on real drawings; the
        # structural tables must always carry rows.
        for table in ("drawings", "entities", "layers"):
            self.assertGreater(tables[table]["rowCount"], 0, table)

        entities_preview = bridge.dispatch({**self.base, "operation": "preview", "table": "entities", "limit": 5})
        self.assertTrue(entities_preview["ok"])
        self.assertGreaterEqual(entities_preview["rowCount"], len(entities_preview["rows"]))

        drawing_preview = bridge.dispatch({**self.base, "operation": "preview", "table": "drawings", "limit": 1})
        fields = [item["name"] for item in drawing_preview["schema"]]
        drawing_row = dict(zip(fields, drawing_preview["rows"][0]))
        self.assertEqual(drawing_row["format"], "dwg")
        self.assertEqual(drawing_row["sceneKind"], "cad_scene")
        self.assertEqual(drawing_row["sceneEncoding"], "gzip+base64")
        self.assertTrue(drawing_row["sceneData"])
        self.assertEqual(drawing_row["sceneError"], "")
        self.assertNotEqual(drawing_preview["diagnostics"], [])

    def test_repeated_extraction_reuses_normalized_dxf_cache(self) -> None:
        first = bridge.dispatch({**self.base, "operation": "extract"})
        normalized_dir = self.artifact_root / "_normalized_dxf"
        cached = list(normalized_dir.glob("*.dxf"))
        self.assertEqual(len(cached), 1)
        cache_stamp = cached[0].stat().st_mtime_ns
        second = bridge.dispatch({**self.base, "operation": "extract"})
        self.assertEqual(first["sourceSha256"], second["sourceSha256"])
        self.assertEqual(cached[0].stat().st_mtime_ns, cache_stamp)


if __name__ == "__main__":
    unittest.main()
