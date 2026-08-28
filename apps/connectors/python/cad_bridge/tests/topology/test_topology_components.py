from __future__ import annotations

import math
import unittest

from cad.topology.cad_topology import (
    TOPOLOGY_EVIDENCE_METHOD_VERSION,
    point_to_segment_projection,
    topology_component_rows,
    topology_connection_tolerance,
    topology_path_record,
    topology_point,
)


def line_row(
    entity_id: str,
    start: tuple[float, float],
    end: tuple[float, float],
    *,
    layer: str = "PIPE",
    container: str = "Model",
) -> dict:
    return {
        "entityId": entity_id,
        "entityType": "LINE",
        "layer": layer,
        "containerType": "layout",
        "containerName": container,
        "length": math.dist(start, end),
        "geometryJson": (
            '{"type":"LINE","start":['
            + f"{start[0]},{start[1]},0"
            + '],"end":['
            + f"{end[0]},{end[1]},0"
            + "]}"
        ),
    }


def insert_row(entity_id: str, block_name: str, location: tuple[float, float], *, layer: str = "DEVICE") -> dict:
    return {
        "entityId": entity_id,
        "entityType": "INSERT",
        "layer": layer,
        "containerType": "layout",
        "containerName": "Model",
        "geometryJson": (
            '{"type":"INSERT","name":"' + block_name + '","insert":['
            + f"{location[0]},{location[1]},0"
            + '],"scale":[1,1,1],"rotation":0,"rowCount":1,"columnCount":1}'
        ),
    }


class TopologyPointTest(unittest.TestCase):
    def test_accepts_lists_dicts_and_location_wrappers(self) -> None:
        self.assertEqual(topology_point([3, 4]), (3.0, 4.0))
        self.assertEqual(topology_point({"x": 1, "y": 2}), (1.0, 2.0))
        self.assertEqual(topology_point({"location": [5, 6, 7]}), (5.0, 6.0))
        self.assertIsNone(topology_point([1]))
        self.assertIsNone(topology_point({"x": "bad", "y": 2}))
        self.assertIsNone(topology_point(None))


class TopologyPathRecordTest(unittest.TestCase):
    def test_line_record_exposes_endpoints_and_segments(self) -> None:
        record = topology_path_record(line_row("e1", (0, 0), (10, 0)))
        self.assertIsNotNone(record)
        self.assertEqual(record["endpoints"], [(0.0, 0.0), (10.0, 0.0)])
        self.assertEqual(len(record["segments"]), 1)
        self.assertFalse(record["closed"])
        self.assertAlmostEqual(record["length"], 10.0)

    def test_degenerate_line_is_unsupported(self) -> None:
        self.assertIsNone(topology_path_record(line_row("e2", (5, 5), (5, 5))))

    def test_unknown_entity_type_is_rejected(self) -> None:
        self.assertIsNone(topology_path_record({
            "entityId": "e3",
            "entityType": "TEXT",
            "layer": "NOTES",
            "containerName": "Model",
            "geometryJson": "{}",
        }))

    def test_circle_record_marks_closed_curve(self) -> None:
        row = {
            "entityId": "c1",
            "entityType": "CIRCLE",
            "layer": "MARK",
            "containerName": "Model",
            "geometryJson": '{"type":"CIRCLE","center":[0,0,0],"radius":5}',
            "length": 2 * math.pi * 5,
        }
        record = topology_path_record(row)
        self.assertIsNotNone(record)
        self.assertTrue(record["closed"])
        self.assertEqual(record["curves"][0]["kind"], "circle")
        self.assertEqual(record["endpoints"], [])


class TopologyConnectionToleranceTest(unittest.TestCase):
    def test_scales_with_drawing_span_and_median_length(self) -> None:
        records = [
            topology_path_record(line_row(f"l{index}", (0, 0), (100 + index, 0)))
            for index in range(3)
        ]
        tolerance = topology_connection_tolerance(records)
        self.assertGreater(tolerance, 0.0)
        self.assertLessEqual(tolerance, max(100.0 * 0.01, 1e-6))

    def test_empty_records_fall_back_to_unit_tolerance(self) -> None:
        self.assertGreater(topology_connection_tolerance([]), 0.0)


class PointToSegmentProjectionTest(unittest.TestCase):
    def test_returns_distance_and_raw_parameter(self) -> None:
        distance, parameter = point_to_segment_projection((5, 2), (0, 0), (10, 0))
        self.assertAlmostEqual(distance, 2.0)
        self.assertAlmostEqual(parameter, 0.5)

    def test_degenerate_segments_return_none(self) -> None:
        self.assertIsNone(point_to_segment_projection((0, 0), (1, 1), (1, 1)))


class TopologyComponentRowsTest(unittest.TestCase):
    def test_endpoint_coincidence_merges_components_across_layers(self) -> None:
        rows = [
            line_row("a", (0, 0), (10, 0), layer="A"),
            line_row("b", (10, 0), (20, 0), layer="B"),
            line_row("isolated", (500, 500), (510, 500), layer="A"),
        ]
        components, metadata = topology_component_rows(rows)
        self.assertEqual(len(components), 2)
        largest = components[0]
        self.assertEqual(largest["entityCount"], 2)
        self.assertEqual(largest["endpointNodeCount"], 3)
        self.assertEqual(largest["openEndpointCount"], 2)
        self.assertEqual(largest["crossLayerConnectionCount"], 1)
        self.assertEqual(largest["sameLayerBlockAnchorContactCount"], 0)
        self.assertEqual(metadata["endpointNodeCount"], 5)
        self.assertEqual(metadata["openEndpointCount"], 4)
        self.assertEqual(
            metadata["coverage"]["methodVersion"],
            TOPOLOGY_EVIDENCE_METHOD_VERSION,
        )
        self.assertIn("unsupportedEntityTypeCounts", metadata["coverage"])

    def test_insert_anchors_attach_to_nearby_paths_without_merging_components(self) -> None:
        rows = [
            line_row("pipe", (0, 0), (10, 0), layer="PIPE"),
            insert_row("valve", "VALVE", (10, 0)),
        ]
        base_points = {"VALVE": (0.0, 0.0)}
        components, metadata = topology_component_rows(rows, base_points)
        self.assertEqual(len(components), 1)
        component = components[0]
        self.assertEqual(component["connectedBlockInstanceCount"], 1)
        self.assertEqual(component["blockAnchorContactCount"], 1)
        self.assertEqual(component["crossLayerBlockAnchorContactCount"], 1)
        self.assertEqual(metadata["blockAnchorContactCount"], 1)
        self.assertEqual(
            metadata["coverage"]["blockContactGeometry"],
            "insert_anchor_only",
        )

    def test_interior_intersections_are_counted_but_do_not_merge(self) -> None:
        rows = [
            line_row("h", (0, 0), (10, 0), layer="A"),
            line_row("v", (5, -5), (5, 5), layer="B"),
        ]
        components, _metadata = topology_component_rows(rows)
        self.assertEqual(len(components), 2)
        for component in components:
            self.assertEqual(component["interiorIntersectionCandidateCount"], 1)
            self.assertEqual(component["crossComponentInteriorIntersectionCandidateCount"], 1)
        self.assertEqual(_metadata["interiorIntersectionCandidateCount"], 1)
        self.assertFalse(_metadata["coverage"]["interiorIntersectionsMergePathComponents"])

    def test_collinear_overlap_candidates_reported_per_layer_pair(self) -> None:
        rows = [
            line_row("left", (0, 0), (10, 0), layer="A"),
            line_row("right", (5, 0), (15, 0), layer="B"),
        ]
        components, metadata = topology_component_rows(rows)
        total_overlaps = sum(component["collinearOverlapCandidateCount"] for component in components)
        self.assertEqual(total_overlaps, 2)
        self.assertEqual(metadata["collinearOverlapCandidateCount"], 1)
        self.assertEqual(metadata["crossLayerCollinearOverlapCandidateCount"], 1)

    def test_unsupported_entities_are_counted_in_coverage(self) -> None:
        rows = [
            line_row("kept", (0, 0), (1, 0), layer="A"),
            {
                "entityId": "text",
                "entityType": "TEXT",
                "layer": "NOTES",
                "containerName": "Model",
                "geometryJson": "{}",
            },
        ]
        _components, metadata = topology_component_rows(rows)
        unsupported = metadata["coverage"]["unsupportedEntityTypeCounts"]
        self.assertIn({"entityType": "TEXT", "count": 1}, unsupported)

    def test_block_insert_without_supported_definition_counts_missing(self) -> None:
        rows = [
            line_row("far-wall", (1000, 1000), (1010, 1000), layer="WALL"),
            insert_row("valve", "VALVE", (100, 100)),
        ]
        components, metadata = topology_component_rows(rows, {"VALVE": (0.0, 0.0)})
        self.assertEqual(len(components), 1)
        self.assertEqual(
            metadata["coverage"]["blockFootprintInstancesMissingSupportedDefinition"],
            1,
        )
        self.assertEqual(metadata["coverage"]["containersAnalyzed"], 1)


if __name__ == "__main__":
    unittest.main()
