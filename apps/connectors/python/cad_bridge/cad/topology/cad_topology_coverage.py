from __future__ import annotations

from collections import Counter
from dataclasses import dataclass

from cad.topology.cad_block_footprint_topology import (
    TOPOLOGY_BLOCK_FOOTPRINT_MAX_CONTACTS_PER_INSTANCE,
    TOPOLOGY_BLOCK_FOOTPRINT_MAX_INDEX_CELLS_PER_INSTANCE,
    TOPOLOGY_BLOCK_FOOTPRINT_MAX_SEGMENT_PAIRS_PER_CONTAINER,
)
from cad.core.cad_common import ranked_counts
from cad.topology.cad_curve_topology import (
    TOPOLOGY_CURVE_MAX_CURVE_PAIRS_PER_CONTAINER,
    TOPOLOGY_CURVE_MAX_SAMPLES,
    TOPOLOGY_CURVE_MAX_SEGMENT_PAIRS_PER_CONTAINER,
)
from cad.topology.cad_segment_topology import TOPOLOGY_INTERSECTION_MAX_SEGMENT_PAIRS_PER_CONTAINER
from cad.topology.cad_topology_contract import (
    TOPOLOGY_BLOCK_MAX_CONTACTS_PER_INSTANCE,
    TOPOLOGY_EVIDENCE_METHOD_VERSION,
)
from cad.topology.cad_topology_paths import TOPOLOGY_SEGMENT_GRID_MAX_SAMPLES


@dataclass(frozen=True)
class TopologyCoverageMetrics:
    containers_analyzed: int
    tolerances: list[float]
    topology_curve_count: int
    polyline_bulge_arc_count: int
    polyline_bulge_path_entity_count: int
    curve_segment_pairs_evaluated: int
    curve_curve_pairs_evaluated: int
    curve_pair_budget_exhausted_containers: int
    curve_segment_pair_budget_exhausted_containers: int
    curve_curve_pair_budget_exhausted_containers: int
    curve_sample_truncated_count: int
    intersection_segment_pairs_evaluated: int
    intersection_pair_budget_exhausted_containers: int
    excluded_cross_layer_endpoint_to_segment_count: int
    block_anchor_instances_truncated: int
    block_footprint_segment_pairs_evaluated: int
    block_footprint_pair_budget_exhausted_containers: int
    block_footprint_full_scan_instances: int
    block_footprint_instances_evaluated: int
    block_footprint_instances_missing_definition: int
    block_footprint_instances_degenerate: int
    block_footprint_instances_truncated: int
    unsupported_entity_types: Counter[str]


def topology_coverage(metrics: TopologyCoverageMetrics) -> dict[str, object]:
    """Build the governed capability and search-budget declaration."""
    return {
        "scope": "supported_path_entity_endpoint_segment_block_anchor_footprint_curve_and_overlap_candidates",
        "methodVersion": TOPOLOGY_EVIDENCE_METHOD_VERSION,
        "supportedEntityTypes": ["LINE", "LWPOLYLINE", "POLYLINE", "ARC", "CIRCLE"],
        "containersAnalyzed": metrics.containers_analyzed,
        "connectionToleranceMinimum": min(metrics.tolerances) if metrics.tolerances else None,
        "connectionToleranceMaximum": max(metrics.tolerances) if metrics.tolerances else None,
        "toleranceCalibration": "max(container_span*1e-7, median_path_length*1e-4, 1e-6), capped_at_median_path_length*0.01",
        "endpointCoincidenceOnly": False,
        "endpointCoincidenceLayerPolicy": "cross_layer_allowed",
        "interiorIntersectionsDetected": True,
        "interiorIntersectionSemantics": "visual_candidate_only",
        "interiorIntersectionTargetTypes": ["LINE", "LWPOLYLINE", "POLYLINE"],
        "interiorIntersectionLayerPolicy": "all_layers_reported_separately",
        "interiorIntersectionsMergePathComponents": False,
        "crossComponentInteriorIntersectionCandidatesReported": True,
        "curveIntersectionsDetected": True,
        "curveIntersectionSemantics": "visual_candidate_only",
        "curveIntersectionTargetPairs": [
            "straight_segment-ARC", "straight_segment-CIRCLE", "straight_segment-polyline_bulge_arc",
            "ARC-ARC", "ARC-CIRCLE", "CIRCLE-CIRCLE", "ARC-polyline_bulge_arc",
            "CIRCLE-polyline_bulge_arc", "polyline_bulge_arc-polyline_bulge_arc",
        ],
        "curveCurveIntersectionsDetected": True,
        "curveCoincidentOverlapsDetected": False,
        "curveIntersectionsMergePathComponents": False,
        "curveIntersectionSearchPolicy": "adaptive_sampled_curve_spatial_grid_with_exact_pair_intersection",
        "curveMaximumSamplesPerCurve": TOPOLOGY_CURVE_MAX_SAMPLES,
        "curveMaximumSegmentPairsPerContainer": TOPOLOGY_CURVE_MAX_SEGMENT_PAIRS_PER_CONTAINER,
        "curveMaximumCurvePairsPerContainer": TOPOLOGY_CURVE_MAX_CURVE_PAIRS_PER_CONTAINER,
        "topologyCurveCount": metrics.topology_curve_count,
        "polylineBulgeArcsDetected": True,
        "polylineBulgeArcCount": metrics.polyline_bulge_arc_count,
        "polylineBulgePathEntityCount": metrics.polyline_bulge_path_entity_count,
        "curveSegmentPairsEvaluated": metrics.curve_segment_pairs_evaluated,
        "curveCurvePairsEvaluated": metrics.curve_curve_pairs_evaluated,
        "curvePairBudgetExhaustedContainers": metrics.curve_pair_budget_exhausted_containers,
        "curveSegmentPairBudgetExhaustedContainers": metrics.curve_segment_pair_budget_exhausted_containers,
        "curveCurvePairBudgetExhaustedContainers": metrics.curve_curve_pair_budget_exhausted_containers,
        "curveSampleTruncatedCount": metrics.curve_sample_truncated_count,
        "curveIntersectionCandidateSearchExhaustive": False,
        "collinearOverlapsDetected": True,
        "collinearOverlapSemantics": "visual_candidate_only",
        "collinearOverlapTargetTypes": ["LINE", "LWPOLYLINE", "POLYLINE"],
        "collinearOverlapsMergePathComponents": False,
        "selfIntersectionsDetected": False,
        "interiorIntersectionSearchPolicy": "adaptive_sampled_segment_grid",
        "interiorIntersectionMaximumSegmentPairsPerContainer": TOPOLOGY_INTERSECTION_MAX_SEGMENT_PAIRS_PER_CONTAINER,
        "interiorIntersectionSegmentPairsEvaluated": metrics.intersection_segment_pairs_evaluated,
        "interiorIntersectionPairBudgetExhaustedContainers": metrics.intersection_pair_budget_exhausted_containers,
        "interiorIntersectionCandidateSearchExhaustive": False,
        "endpointToSegmentContactsDetected": True,
        "endpointToSegmentTargetTypes": ["LINE", "LWPOLYLINE", "POLYLINE"],
        "endpointToCurvedPathContactsDetected": False,
        "endpointToSegmentLayerPolicy": "same_layer_only",
        "crossLayerEndpointToSegmentCandidateCountExcluded": metrics.excluded_cross_layer_endpoint_to_segment_count,
        "endpointToSegmentSearchPolicy": "adaptive_sampled_segment_grid",
        "segmentGridMaximumSamplesPerSegment": TOPOLOGY_SEGMENT_GRID_MAX_SAMPLES,
        "endpointToSegmentCandidateSearchExhaustive": False,
        "polylineSegmentGeometry": "straight_segments_and_exact_circular_bulge_arcs",
        "blockContactsDetected": True,
        "blockContactGeometry": "insert_anchor_only",
        "blockAnchorLayerPolicy": "cross_layer_allowed",
        "blockAnchorMaximumContactsPerInstance": TOPOLOGY_BLOCK_MAX_CONTACTS_PER_INSTANCE,
        "blockAnchorInstancesWithTruncatedContacts": metrics.block_anchor_instances_truncated,
        "blockContactsMergePathComponents": False,
        "blockFootprintIntersectionsDetected": True,
        "blockFootprintContactSemantics": "transformed_definition_envelope_visual_candidate_only",
        "blockFootprintDefinitionGeometry": "axis_aligned_envelope_of_supported_path_entities_in_block_definition_coordinates",
        "blockFootprintTransform": "definition_base_point_then_insert_xy_scale_and_rotation",
        "blockFootprintTargetTypes": ["LINE", "LWPOLYLINE", "POLYLINE"],
        "blockFootprintCurvedPathContactsDetected": False,
        "blockFootprintNestedInsertExpansion": False,
        "blockFootprintMInsertArrayExpansion": False,
        "blockFootprintContactsMergePathComponents": False,
        "blockFootprintMaximumContactsPerInstance": TOPOLOGY_BLOCK_FOOTPRINT_MAX_CONTACTS_PER_INSTANCE,
        "blockFootprintMaximumSegmentPairsPerContainer": TOPOLOGY_BLOCK_FOOTPRINT_MAX_SEGMENT_PAIRS_PER_CONTAINER,
        "blockFootprintMaximumIndexCellsPerInstance": TOPOLOGY_BLOCK_FOOTPRINT_MAX_INDEX_CELLS_PER_INSTANCE,
        "blockFootprintSegmentPairsEvaluated": metrics.block_footprint_segment_pairs_evaluated,
        "blockFootprintPairBudgetExhaustedContainers": metrics.block_footprint_pair_budget_exhausted_containers,
        "blockFootprintFullScanInstances": metrics.block_footprint_full_scan_instances,
        "blockFootprintInstancesEvaluated": metrics.block_footprint_instances_evaluated,
        "blockFootprintInstancesMissingSupportedDefinition": metrics.block_footprint_instances_missing_definition,
        "blockFootprintInstancesWithDegenerateEnvelope": metrics.block_footprint_instances_degenerate,
        "blockFootprintInstancesWithTruncatedContacts": metrics.block_footprint_instances_truncated,
        "blockFootprintCandidateSearchExhaustive": False,
        "crossContainerConnectionsDetected": False,
        "professionalClassificationApplied": False,
        "unsupportedEntityTypeCounts": ranked_counts(metrics.unsupported_entity_types, 30, "entityType"),
    }
