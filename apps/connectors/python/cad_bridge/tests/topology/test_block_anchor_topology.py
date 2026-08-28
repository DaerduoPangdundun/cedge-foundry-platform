from __future__ import annotations

import json
import math
import unittest

from cad.topology.cad_block_anchor_topology import block_anchor_contacts, block_anchor_record
from cad.topology.cad_endpoint_topology import endpoint_topology
from cad.topology.cad_topology_contract import TOPOLOGY_BLOCK_MAX_CONTACTS_PER_INSTANCE
from cad.topology.cad_topology_paths import topology_path_record


def line_record(entity_id: str, start: tuple[float, float], end: tuple[float, float], layer: str) -> dict:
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


def insert_record(
    entity_id: str,
    location: tuple[float, float],
    layer: str,
    *,
    rotation_radians: float | None = None,
) -> dict:
    geometry = {
        "type": "INSERT",
        "name": "VALVE",
        "insert": [*location, 0],
        "scale": [1, 1, 1],
    }
    if rotation_radians is not None:
        geometry["rotationRadians"] = rotation_radians
    row = {
        "entityId": entity_id,
        "entityType": "INSERT",
        "layer": layer,
        "containerType": "layout",
        "containerName": "Model",
        "geometryJson": json.dumps(geometry),
    }
    result = block_anchor_record(row)
    if result is None:
        raise AssertionError("test insert must produce a block anchor")
    return result


class BlockAnchorTopologyTest(unittest.TestCase):
    def test_insert_normalization_converts_radians_and_preserves_transform(self) -> None:
        block = insert_record("valve", (5, 6), "DEVICE", rotation_radians=math.pi / 2)
        self.assertEqual(block["anchor"], (5.0, 6.0))
        self.assertEqual(block["scale"], (1.0, 1.0))
        self.assertAlmostEqual(block["rotationDegrees"], 90.0)
        self.assertEqual(block["blockName"], "VALVE")

    def test_anchor_contacts_report_same_and_cross_layer_without_merging_components(self) -> None:
        records = [
            line_record("pipe", (0, 0), (10, 0), "PIPE"),
            line_record("other", (100, 0), (110, 0), "OTHER"),
        ]
        analysis = endpoint_topology(records, 1e-3)
        contacts, metrics = block_anchor_contacts([
            insert_record("cross", (5, 0), "DEVICE"),
            insert_record("same", (100, 0), "OTHER"),
        ], records, analysis, 1e-3)
        self.assertEqual(len(analysis.components), 2)
        self.assertEqual(sum(len(items) for items in contacts.values()), 2)
        self.assertEqual(metrics["contactCount"], 2)
        self.assertEqual(metrics["sameLayerContactCount"], 1)
        self.assertEqual(metrics["crossLayerContactCount"], 1)
        self.assertEqual(metrics["connectedBlockEntityIds"], {"cross", "same"})

    def test_contact_limit_uses_entity_id_as_deterministic_tiebreaker(self) -> None:
        records = [
            line_record(f"line-{index:02d}", (-1, 0), (1, 0), "PIPE")
            for index in reversed(range(TOPOLOGY_BLOCK_MAX_CONTACTS_PER_INSTANCE + 2))
        ]
        analysis = endpoint_topology(records, 1e-3)
        contacts, metrics = block_anchor_contacts(
            [insert_record("valve", (0, 0), "PIPE")],
            records,
            analysis,
            1e-3,
        )
        targets = sorted(
            contact["targetEntityId"]
            for component_contacts in contacts.values()
            for contact in component_contacts
        )
        self.assertEqual(len(targets), TOPOLOGY_BLOCK_MAX_CONTACTS_PER_INSTANCE)
        self.assertEqual(targets, [f"line-{index:02d}" for index in range(16)])
        self.assertEqual(metrics["instancesTruncated"], 1)


if __name__ == "__main__":
    unittest.main()
