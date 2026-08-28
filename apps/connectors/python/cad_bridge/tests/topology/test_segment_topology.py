from __future__ import annotations

import unittest

from cad.topology.cad_segment_topology import segment_intersection_candidates


class SegmentTopologyTest(unittest.TestCase):
    def test_crossing_pair_is_deduplicated_across_spatial_cells(self) -> None:
        records = [
            {"row": {"layer": "PIPE-A"}},
            {"row": {"layer": "PIPE-B"}},
        ]
        segments = [
            (0, (0.0, 0.0), (10.0, 0.0), 10.0),
            (1, (5.0, -5.0), (5.0, 5.0), 10.0),
        ]
        intersections, overlaps, metrics = segment_intersection_candidates(
            records,
            {(0, 0): [0, 1], (1, 0): [0, 1]},
            segments,
            0.001,
            lambda entity_index: entity_index,
        )

        self.assertEqual(overlaps, {})
        self.assertEqual(metrics["segmentPairsEvaluated"], 1)
        self.assertEqual(metrics["intersectionCandidateCount"], 1)
        self.assertEqual(metrics["crossLayerIntersectionCandidateCount"], 1)
        self.assertEqual(metrics["crossComponentIntersectionCandidateCount"], 1)
        self.assertEqual(set(intersections), {0, 1})
        self.assertEqual(intersections[0], [{"sameLayer": False, "crossComponent": True}])

    def test_collinear_overlap_preserves_single_component_semantics(self) -> None:
        records = [
            {"row": {"layer": "PIPE"}},
            {"row": {"layer": "PIPE"}},
        ]
        segments = [
            (0, (0.0, 0.0), (10.0, 0.0), 10.0),
            (1, (5.0, 0.0), (15.0, 0.0), 10.0),
        ]
        intersections, overlaps, metrics = segment_intersection_candidates(
            records,
            {(0, 0): [0, 1]},
            segments,
            0.001,
            lambda _entity_index: 7,
        )

        self.assertEqual(intersections, {})
        self.assertEqual(metrics["overlapCandidateCount"], 1)
        self.assertEqual(metrics["sameLayerOverlapCandidateCount"], 1)
        self.assertEqual(metrics["crossComponentOverlapCandidateCount"], 0)
        self.assertEqual(overlaps, {7: [{"sameLayer": True, "crossComponent": False}]})

    def test_segments_from_the_same_entity_are_not_candidates(self) -> None:
        records = [{"row": {"layer": "PIPE"}}]
        segments = [
            (0, (0.0, 0.0), (10.0, 0.0), 10.0),
            (0, (5.0, -5.0), (5.0, 5.0), 10.0),
        ]
        intersections, overlaps, metrics = segment_intersection_candidates(
            records,
            {(0, 0): [0, 1]},
            segments,
            0.001,
            lambda _entity_index: 0,
        )

        self.assertEqual(intersections, {})
        self.assertEqual(overlaps, {})
        self.assertEqual(metrics["segmentPairsEvaluated"], 0)


if __name__ == "__main__":
    unittest.main()
