from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

from cad.application.cad_probe import probe_runtime

VENDORED_NATIVE_GEOMETRY = (
    Path(__file__).resolve().parents[6]
    / ".codex-runtime"
    / "cad-takeoff"
    / "native-build"
    / "Release"
    / "foundry-cad-geometry-kernel.exe"
)

NATIVE_PATH_VAR = "CAD_NATIVE_GEOMETRY_KERNEL_PATH"
NATIVE_REQUIRED_VAR = "CAD_NATIVE_GEOMETRY_REQUIRED"


class ProbeRuntimeTest(unittest.TestCase):
    def setUp(self) -> None:
        self._previous_env = {
            name: os.environ.get(name)
            for name in (NATIVE_PATH_VAR, NATIVE_REQUIRED_VAR)
        }
        for name in (NATIVE_PATH_VAR, NATIVE_REQUIRED_VAR):
            os.environ.pop(name, None)
        self._tmp = tempfile.TemporaryDirectory(prefix="foundry-cad-probe-")
        root = Path(self._tmp.name)
        self.source_root = root / "sources"
        self.artifact_root = root / "artifacts"
        self.source_root.mkdir()
        self.artifact_root.mkdir()

    def tearDown(self) -> None:
        self._tmp.cleanup()
        for name, value in self._previous_env.items():
            if value is None:
                os.environ.pop(name, None)
            else:
                os.environ[name] = value

    def _probe(self) -> dict:
        import ezdxf

        return probe_runtime(
            {"sourceRoot": str(self.source_root), "artifactRoot": str(self.artifact_root)},
            bridge_version="test-bridge",
            schema_version="test-schema",
            table_names=["drawings", "openings"],
            ezdxf_version=ezdxf.__version__,
            ezdxf_import_error=None,
        )

    def test_healthy_runtime_reports_governed_contract_and_free_bytes(self) -> None:
        report = self._probe()
        self.assertTrue(report["ok"])
        self.assertEqual(report["operation"], "probe")
        self.assertTrue(report["ezdxfReady"])
        self.assertFalse(report["dwgreadReady"])
        self.assertIsNone(report["dwgreadPath"])
        self.assertIsNone(report["nativeGeometryPath"])
        self.assertFalse(report["nativeGeometryReady"])
        self.assertEqual(report["documentBackendPolicy"], "canonical_dxf_step_mesh_and_gltf2")
        self.assertFalse(report["degradedDocumentBackendAllowed"])
        self.assertGreater(report["artifactRootFreeBytes"], 0)
        self.assertEqual(report["tables"], ["drawings", "openings"])
        self.assertEqual(
            Path(report["sourceRoot"]).resolve(strict=True),
            self.source_root.resolve(),
        )

    def test_missing_source_root_fails_closed(self) -> None:
        missing = self.source_root / "does-not-exist"
        with self.assertRaises(OSError):
            probe_runtime(
                {"sourceRoot": str(missing), "artifactRoot": str(self.artifact_root)},
                bridge_version="test-bridge",
                schema_version="test-schema",
                table_names=[],
                ezdxf_version=None,
                ezdxf_import_error=ImportError("no ezdxf"),
            )

    def test_broken_native_kernel_is_reported_not_fatal_by_default(self) -> None:
        os.environ[NATIVE_PATH_VAR] = sys.executable
        report = self._probe()
        # python.exe exits non-zero on an unknown --probe flag: the probe must
        # surface the diagnostic while overall readiness stays governed by the
        # canonical document backend instead of the optional scale kernel.
        self.assertFalse(report["nativeGeometryReady"])
        self.assertTrue(any("probe failed" in item or "capabilities" in item for item in report["diagnostics"]))
        self.assertTrue(report["ok"])

    @unittest.skipUnless(VENDORED_NATIVE_GEOMETRY.is_file(), "vendored native kernel is not built")
    def test_vendored_native_kernel_satisfies_scale_capabilities(self) -> None:
        os.environ[NATIVE_PATH_VAR] = str(VENDORED_NATIVE_GEOMETRY)
        report = self._probe()
        self.assertTrue(report["nativeGeometryReady"])
        self.assertIn("stream-normalize-crcrlf", report["nativeGeometryVersion"])
        self.assertIn("dxf-scan-ascii-v3", report["nativeGeometryVersion"])
        self.assertIn("dxf-entity-index-v2", report["nativeGeometryVersion"])
        self.assertIn("dxf-proxy-evidence-v1", report["nativeGeometryVersion"])
        self.assertIn("step-spf-index-v1", report["nativeGeometryVersion"])
        self.assertIn("stl-facet-index-v1", report["nativeGeometryVersion"])
        self.assertIn("obj-triangle-index-v1", report["nativeGeometryVersion"])
        self.assertIn("ply-mesh-index-v1", report["nativeGeometryVersion"])
        self.assertIn("gltf2-structural-scan-v1", report["nativeGeometryVersion"])
        self.assertIn("gltf2-geometry-index-v2", report["nativeGeometryVersion"])
        self.assertIn("block-footprint-contacts-v1", report["nativeGeometryVersion"])
        self.assertIn("curve-topology-v1", report["nativeGeometryVersion"])
        self.assertTrue(report["ok"])

    def test_required_native_kernel_blocks_readiness_when_absent(self) -> None:
        os.environ[NATIVE_REQUIRED_VAR] = "1"
        report = self._probe()
        self.assertFalse(report["ok"])
        self.assertFalse(report["nativeGeometryReady"])


if __name__ == "__main__":
    unittest.main()
