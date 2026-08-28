from __future__ import annotations

import json
import math
import os
from pathlib import Path
import unittest

from cad.native.cad_native_curve_topology import native_curve_topology
from cad.topology.cad_curve_topology import curve_intersection_candidates
from cad.topology.cad_endpoint_topology import endpoint_topology
from cad.topology.cad_topology_paths import topology_path_record


NATIVE_KERNEL = (
    Path(__file__).resolve().parents[6]
    / ".codex-runtime"
    / "cad-takeoff"
    / "native-build"
    / "Release"
    / "foundry-cad-geometry-kernel.exe"
)
NATIVE_PATH_VAR = "CAD_NATIVE_GEOMETRY_KERNEL_PATH"
NATIVE_REQUIRED_VAR = "CAD_NATIVE_GEOMETRY_REQUIRED"


def topology_record(entity_id: str, layer: str, geometry: dict, length: float) -> dict:
    row = {
        "entityId": entity_id,
        "entityType": geometry["type"],
        "layer": layer,
        "containerType": "layout",
        "containerName": "Model",
        "length": length,
        "geometryJson": json.dumps(geometry),
    }
    record = topology_path_record(row)
    if record is None:
        raise AssertionError("test geometry must produce a topology record")
    return record


class NativeCurveTopologyTest(unittest.TestCase):
    def setUp(self) -> None:
        self.previous_env = {
            name: os.environ.get(name)
            for name in (NATIVE_PATH_VAR, NATIVE_REQUIRED_VAR)
        }
        os.environ.pop(NATIVE_PATH_VAR, None)
        os.environ.pop(NATIVE_REQUIRED_VAR, None)

    def tearDown(self) -> None:
        for name, value in self.previous_env.items():
            if value is None:
                os.environ.pop(name, None)
            else:
                os.environ[name] = value

    def test_unconfigured_optional_kernel_returns_none(self) -> None:
        self.assertIsNone(native_curve_topology(
            [], [], [], 0.001, 1.0, 100, 100, 2048, lambda entity: entity,
        ))

    def test_required_kernel_without_path_fails_closed(self) -> None:
        os.environ[NATIVE_REQUIRED_VAR] = "1"
        with self.assertRaisesRegex(RuntimeError, "required"):
            native_curve_topology(
                [], [], [], 0.001, 1.0, 100, 100, 2048, lambda entity: entity,
            )

    @unittest.skipUnless(NATIVE_KERNEL.is_file(), "vendored native kernel is not built")
    def test_native_curve_topology_matches_python_reference(self) -> None:
        records = [
            topology_record(
                "line",
                "PIPE",
                {"type": "LINE", "start": [-10, 0, 0], "end": [10, 0, 0]},
                20.0,
            ),
            topology_record(
                "circle-a",
                "PIPE",
                {"type": "CIRCLE", "center": [0, 0, 0], "radius": 5},
                10 * math.pi,
            ),
            topology_record(
                "circle-b",
                "OTHER",
                {"type": "CIRCLE", "center": [6, 0, 0], "radius": 5},
                10 * math.pi,
            ),
        ]
        analysis = endpoint_topology(records, 0.001)
        reference = curve_intersection_candidates(
            records,
            analysis.segment_grid,
            analysis.segment_values,
            analysis.segment_cell_size,
            0.001,
            analysis.component_root,
        )
        os.environ[NATIVE_PATH_VAR] = str(NATIVE_KERNEL)
        os.environ[NATIVE_REQUIRED_VAR] = "1"
        native = curve_intersection_candidates(
            records,
            analysis.segment_grid,
            analysis.segment_values,
            analysis.segment_cell_size,
            0.001,
            analysis.component_root,
        )

        self.assertEqual(native, reference)
        self.assertEqual(native[1]["candidateCount"], 5)
        self.assertEqual(native[1]["straightCurveCandidateCount"], 3)
        self.assertEqual(native[1]["curveCurveCandidateCount"], 2)
        self.assertEqual(native[1]["sameLayerCandidateCount"], 2)
        self.assertEqual(native[1]["crossLayerCandidateCount"], 3)


if __name__ == "__main__":
    unittest.main()
