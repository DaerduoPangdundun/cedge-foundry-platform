from __future__ import annotations

import json
import math
import os
from pathlib import Path
import unittest

from cad.native.cad_native_block_footprints import native_block_footprint_contacts
from cad.topology.cad_block_anchor_topology import block_anchor_record
from cad.topology.cad_block_footprint_topology import block_footprint_contacts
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


def line_record(
    entity_id: str,
    start: tuple[float, float],
    end: tuple[float, float],
    layer: str,
) -> dict:
    row = {
        "entityId": entity_id,
        "entityType": "LINE",
        "layer": layer,
        "containerType": "layout",
        "containerName": "Model",
        "length": math.dist(start, end),
        "geometryJson": json.dumps({"type": "LINE", "start": [*start, 0], "end": [*end, 0]}),
    }
    record = topology_path_record(row)
    if record is None:
        raise AssertionError("test line must produce a topology record")
    return record


def insert_record(entity_id: str, layer: str) -> dict:
    row = {
        "entityId": entity_id,
        "entityType": "INSERT",
        "layer": layer,
        "containerType": "layout",
        "containerName": "Model",
        "geometryJson": json.dumps({
            "type": "INSERT",
            "name": "VALVE",
            "insert": [0, 0, 0],
            "scale": [1, 1, 1],
        }),
    }
    block = block_anchor_record(row)
    if block is None:
        raise AssertionError("test insert must produce a block anchor")
    return block


class NativeBlockFootprintTest(unittest.TestCase):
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
        self.assertIsNone(native_block_footprint_contacts(
            [], [], [], 1e-3, 1.0, 10, 32, 4096, lambda entity: entity,
        ))

    def test_required_kernel_without_path_fails_closed(self) -> None:
        os.environ[NATIVE_REQUIRED_VAR] = "1"
        with self.assertRaisesRegex(RuntimeError, "required"):
            native_block_footprint_contacts(
                [], [], [], 1e-3, 1.0, 10, 32, 4096, lambda entity: entity,
            )

    @unittest.skipUnless(NATIVE_KERNEL.is_file(), "vendored native kernel is not built")
    def test_native_topology_matches_python_reference(self) -> None:
        records = [
            line_record("pipe-a", (-5, 5), (15, 5), "PIPE"),
            line_record("pipe-b", (-5, 6), (15, 6), "OTHER"),
            line_record("outside", (-5, 20), (15, 20), "PIPE"),
        ]
        analysis = endpoint_topology(records, 1e-3)
        blocks = [insert_record("valve-1", "PIPE")]
        definitions = {
            "valve": {
                "bounds": (0.0, 0.0, 10.0, 10.0),
                "basePoint": (0.0, 0.0),
            },
        }

        reference = block_footprint_contacts(
            blocks,
            definitions,
            records,
            analysis.segment_grid,
            analysis.segment_values,
            analysis.segment_cell_size,
            1e-3,
            analysis.component_root,
        )
        os.environ[NATIVE_PATH_VAR] = str(NATIVE_KERNEL)
        os.environ[NATIVE_REQUIRED_VAR] = "1"
        native = block_footprint_contacts(
            blocks,
            definitions,
            records,
            analysis.segment_grid,
            analysis.segment_values,
            analysis.segment_cell_size,
            1e-3,
            analysis.component_root,
        )

        self.assertEqual(native, reference)
        contacts = [contact for values in native[0].values() for contact in values]
        self.assertEqual([contact["targetEntityId"] for contact in contacts], ["pipe-a", "pipe-b"])
        self.assertEqual(native[1]["sameLayerContactCandidateCount"], 1)
        self.assertEqual(native[1]["crossLayerContactCandidateCount"], 1)


if __name__ == "__main__":
    unittest.main()
