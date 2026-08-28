from __future__ import annotations

import json
import unittest

from cad.topology.cad_endpoint_topology import endpoint_topology
from cad.topology.cad_topology_paths import topology_path_record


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
        "length": ((end[0] - start[0]) ** 2 + (end[1] - start[1]) ** 2) ** 0.5,
        "geometryJson": json.dumps({"type": "LINE", "start": [*start, 0], "end": [*end, 0]}),
    }
    record = topology_path_record(row)
    if record is None:
        raise AssertionError("test line must produce a topology record")
    return record


class EndpointTopologyTest(unittest.TestCase):
    def test_coincident_endpoints_connect_across_layers(self) -> None:
        analysis = endpoint_topology([
            line_record("a", (0, 0), (10, 0), "A"),
            line_record("b", (10, 0), (20, 0), "B"),
        ], 1e-3)
        self.assertEqual(len(analysis.components), 1)
        self.assertEqual(sum(len(nodes) for nodes in analysis.nodes_by_component.values()), 3)
        self.assertEqual(
            sum(node["crossLayerConnections"] for nodes in analysis.nodes_by_component.values() for node in nodes),
            1,
        )

    def test_same_layer_endpoint_to_segment_contact_connects_components(self) -> None:
        analysis = endpoint_topology([
            line_record("horizontal", (0, 0), (10, 0), "PIPE"),
            line_record("branch", (5, 5), (5, 0), "PIPE"),
        ], 1e-3)
        self.assertEqual(len(analysis.components), 1)
        self.assertEqual(
            sum(node["endpointToSegmentContacts"] for nodes in analysis.nodes_by_component.values() for node in nodes),
            1,
        )

    def test_cross_layer_endpoint_to_segment_contact_is_excluded(self) -> None:
        analysis = endpoint_topology([
            line_record("horizontal", (0, 0), (10, 0), "PIPE"),
            line_record("branch", (5, 5), (5, 0), "DEVICE"),
        ], 1e-3)
        self.assertEqual(len(analysis.components), 2)
        self.assertEqual(analysis.excluded_cross_layer_contact_count, 1)


if __name__ == "__main__":
    unittest.main()
