from __future__ import annotations

import unittest
from collections import Counter
from types import SimpleNamespace

from cad.topology.cad_topology_metrics import TopologyMetrics


class TopologyMetricsTest(unittest.TestCase):
    def test_absorbs_algorithm_metrics_into_coverage_and_totals(self) -> None:
        metrics = TopologyMetrics(
            containers_analyzed=2,
            unsupported_entity_types=Counter({"TEXT": 3}),
        )
        metrics.absorb_endpoint(SimpleNamespace(excluded_cross_layer_contact_count=4), 0.25)
        metrics.absorb_component({
            "endpointNodeCount": 10,
            "openEndpointCount": 3,
            "junctionNodeCount": 2,
            "endpointToSegmentContactCount": 5,
            "sameLayerConnectionCount": 7,
            "crossLayerConnectionCount": 1,
        })
        metrics.absorb_anchor({
            "connectedBlockEntityIds": {"a", "b"},
            "contactCount": 6,
            "sameLayerContactCount": 4,
            "crossLayerContactCount": 2,
            "instancesTruncated": 1,
        })
        metrics.absorb_anchor({
            "connectedBlockEntityIds": {"b", "c"},
            "contactCount": 2,
            "sameLayerContactCount": 1,
            "crossLayerContactCount": 1,
            "instancesTruncated": 0,
        })
        metrics.absorb_footprint({
            "connectedBlockEntityIds": {"f1", "f2"},
            "contactCandidateCount": 9,
            "sameLayerContactCandidateCount": 6,
            "crossLayerContactCandidateCount": 3,
            "instancesEvaluated": 4,
            "instancesMissingDefinition": 2,
            "instancesDegenerate": 1,
            "instancesTruncated": 1,
            "fullScanInstances": 1,
            "segmentPairsEvaluated": 100,
            "pairBudgetExhausted": True,
        })
        metrics.absorb_segment({
            "intersectionCandidateCount": 8,
            "sameLayerIntersectionCandidateCount": 5,
            "crossLayerIntersectionCandidateCount": 3,
            "crossComponentIntersectionCandidateCount": 2,
            "overlapCandidateCount": 7,
            "sameLayerOverlapCandidateCount": 4,
            "crossLayerOverlapCandidateCount": 3,
            "crossComponentOverlapCandidateCount": 1,
            "segmentPairsEvaluated": 90,
            "pairBudgetExhausted": True,
        })
        metrics.absorb_curve({
            "candidateCount": 12,
            "straightCurveCandidateCount": 9,
            "curveCurveCandidateCount": 3,
            "sameLayerCandidateCount": 8,
            "crossLayerCandidateCount": 4,
            "crossComponentCandidateCount": 2,
            "curveCount": 20,
            "bulgeArcCount": 6,
            "bulgePathEntityCount": 4,
            "sampleTruncatedCount": 1,
            "segmentPairsEvaluated": 80,
            "curvePairsEvaluated": 30,
            "segmentPairBudgetExhausted": True,
            "curvePairBudgetExhausted": False,
        })

        totals = metrics.totals()
        self.assertEqual(totals["connectedBlockInstanceCount"], 3)
        self.assertEqual(totals["blockAnchorContactCount"], 8)
        self.assertEqual(totals["sameLayerBlockAnchorContactCount"], 5)
        self.assertEqual(totals["crossLayerBlockAnchorContactCount"], 3)
        self.assertEqual(totals["footprintConnectedBlockInstanceCount"], 2)
        self.assertEqual(totals["interiorIntersectionCandidateCount"], 8)
        self.assertEqual(totals["curveIntersectionCandidateCount"], 12)
        self.assertEqual(totals["collinearOverlapCandidateCount"], 7)
        self.assertEqual(totals["endpointNodeCount"], 10)

        coverage = metrics.coverage_metrics()
        self.assertEqual(coverage.containers_analyzed, 2)
        self.assertEqual(coverage.tolerances, [0.25])
        self.assertEqual(coverage.excluded_cross_layer_endpoint_to_segment_count, 4)
        self.assertEqual(coverage.block_anchor_instances_truncated, 1)
        self.assertEqual(coverage.block_footprint_segment_pairs_evaluated, 100)
        self.assertEqual(coverage.block_footprint_pair_budget_exhausted_containers, 1)
        self.assertEqual(coverage.intersection_pair_budget_exhausted_containers, 1)
        self.assertEqual(coverage.curve_pair_budget_exhausted_containers, 1)
        self.assertEqual(coverage.curve_segment_pair_budget_exhausted_containers, 1)
        self.assertEqual(coverage.curve_curve_pair_budget_exhausted_containers, 0)
        self.assertEqual(coverage.unsupported_entity_types, Counter({"TEXT": 3}))

    def test_combined_curve_budget_counts_each_exhausted_container_once(self) -> None:
        metrics = TopologyMetrics(1, Counter())
        base = {
            "candidateCount": 0,
            "straightCurveCandidateCount": 0,
            "curveCurveCandidateCount": 0,
            "sameLayerCandidateCount": 0,
            "crossLayerCandidateCount": 0,
            "crossComponentCandidateCount": 0,
            "curveCount": 0,
            "bulgeArcCount": 0,
            "bulgePathEntityCount": 0,
            "sampleTruncatedCount": 0,
            "segmentPairsEvaluated": 0,
            "curvePairsEvaluated": 0,
        }
        metrics.absorb_curve({
            **base,
            "segmentPairBudgetExhausted": True,
            "curvePairBudgetExhausted": True,
        })
        self.assertEqual(metrics.coverage_metrics().curve_pair_budget_exhausted_containers, 1)


if __name__ == "__main__":
    unittest.main()
