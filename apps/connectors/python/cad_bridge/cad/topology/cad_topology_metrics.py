from __future__ import annotations

from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

from cad.topology.cad_endpoint_topology import EndpointTopology
from cad.topology.cad_topology_coverage import TopologyCoverageMetrics


@dataclass
class ConnectionMetrics:
    endpoint_nodes: int = 0
    open_endpoints: int = 0
    junction_nodes: int = 0
    endpoint_to_segment_contacts: int = 0
    excluded_cross_layer_endpoint_to_segment: int = 0
    same_layer_connections: int = 0
    cross_layer_connections: int = 0


@dataclass
class AnchorMetrics:
    connected_block_entity_ids: set[str] = field(default_factory=set)
    contacts: int = 0
    same_layer_contacts: int = 0
    cross_layer_contacts: int = 0
    instances_truncated: int = 0


@dataclass
class FootprintMetrics:
    connected_block_entity_ids: set[str] = field(default_factory=set)
    contact_candidates: int = 0
    same_layer_contact_candidates: int = 0
    cross_layer_contact_candidates: int = 0
    instances_evaluated: int = 0
    instances_missing_definition: int = 0
    instances_degenerate: int = 0
    instances_truncated: int = 0
    full_scan_instances: int = 0
    segment_pairs_evaluated: int = 0
    pair_budget_exhausted_containers: int = 0


@dataclass
class SegmentMetrics:
    intersection_candidates: int = 0
    same_layer_intersection_candidates: int = 0
    cross_layer_intersection_candidates: int = 0
    cross_component_intersection_candidates: int = 0
    overlap_candidates: int = 0
    same_layer_overlap_candidates: int = 0
    cross_layer_overlap_candidates: int = 0
    cross_component_overlap_candidates: int = 0
    pairs_evaluated: int = 0
    pair_budget_exhausted_containers: int = 0


@dataclass
class CurveMetrics:
    candidates: int = 0
    straight_curve_candidates: int = 0
    curve_curve_candidates: int = 0
    same_layer_candidates: int = 0
    cross_layer_candidates: int = 0
    cross_component_candidates: int = 0
    curves: int = 0
    bulge_arcs: int = 0
    bulge_path_entities: int = 0
    samples_truncated: int = 0
    segment_pairs_evaluated: int = 0
    curve_pairs_evaluated: int = 0
    pair_budget_exhausted_containers: int = 0
    segment_pair_budget_exhausted_containers: int = 0
    curve_pair_budget_exhausted_containers: int = 0


@dataclass
class TopologyMetrics:
    containers_analyzed: int
    unsupported_entity_types: Counter[str]
    tolerances: list[float] = field(default_factory=list)
    connections: ConnectionMetrics = field(default_factory=ConnectionMetrics)
    anchors: AnchorMetrics = field(default_factory=AnchorMetrics)
    footprints: FootprintMetrics = field(default_factory=FootprintMetrics)
    segments: SegmentMetrics = field(default_factory=SegmentMetrics)
    curves: CurveMetrics = field(default_factory=CurveMetrics)

    def absorb_endpoint(self, analysis: EndpointTopology, tolerance: float) -> None:
        self.tolerances.append(tolerance)
        self.connections.excluded_cross_layer_endpoint_to_segment += (
            analysis.excluded_cross_layer_contact_count
        )

    def absorb_component(self, row: Mapping[str, Any]) -> None:
        self.connections.endpoint_nodes += int(row["endpointNodeCount"])
        self.connections.open_endpoints += int(row["openEndpointCount"])
        self.connections.junction_nodes += int(row["junctionNodeCount"])
        self.connections.endpoint_to_segment_contacts += int(row["endpointToSegmentContactCount"])
        self.connections.same_layer_connections += int(row["sameLayerConnectionCount"])
        self.connections.cross_layer_connections += int(row["crossLayerConnectionCount"])

    def absorb_anchor(self, values: Mapping[str, Any]) -> None:
        self.anchors.connected_block_entity_ids.update(values["connectedBlockEntityIds"])
        self.anchors.contacts += int(values["contactCount"])
        self.anchors.same_layer_contacts += int(values["sameLayerContactCount"])
        self.anchors.cross_layer_contacts += int(values["crossLayerContactCount"])
        self.anchors.instances_truncated += int(values["instancesTruncated"])

    def absorb_footprint(self, values: Mapping[str, Any]) -> None:
        self.footprints.connected_block_entity_ids.update(values["connectedBlockEntityIds"])
        self.footprints.contact_candidates += int(values["contactCandidateCount"])
        self.footprints.same_layer_contact_candidates += int(values["sameLayerContactCandidateCount"])
        self.footprints.cross_layer_contact_candidates += int(values["crossLayerContactCandidateCount"])
        self.footprints.instances_evaluated += int(values["instancesEvaluated"])
        self.footprints.instances_missing_definition += int(values["instancesMissingDefinition"])
        self.footprints.instances_degenerate += int(values["instancesDegenerate"])
        self.footprints.instances_truncated += int(values["instancesTruncated"])
        self.footprints.full_scan_instances += int(values["fullScanInstances"])
        self.footprints.segment_pairs_evaluated += int(values["segmentPairsEvaluated"])
        self.footprints.pair_budget_exhausted_containers += int(bool(values["pairBudgetExhausted"]))

    def absorb_segment(self, values: Mapping[str, Any]) -> None:
        self.segments.intersection_candidates += int(values["intersectionCandidateCount"])
        self.segments.same_layer_intersection_candidates += int(values["sameLayerIntersectionCandidateCount"])
        self.segments.cross_layer_intersection_candidates += int(values["crossLayerIntersectionCandidateCount"])
        self.segments.cross_component_intersection_candidates += int(
            values["crossComponentIntersectionCandidateCount"]
        )
        self.segments.overlap_candidates += int(values["overlapCandidateCount"])
        self.segments.same_layer_overlap_candidates += int(values["sameLayerOverlapCandidateCount"])
        self.segments.cross_layer_overlap_candidates += int(values["crossLayerOverlapCandidateCount"])
        self.segments.cross_component_overlap_candidates += int(values["crossComponentOverlapCandidateCount"])
        self.segments.pairs_evaluated += int(values["segmentPairsEvaluated"])
        self.segments.pair_budget_exhausted_containers += int(bool(values["pairBudgetExhausted"]))

    def absorb_curve(self, values: Mapping[str, Any]) -> None:
        self.curves.candidates += int(values["candidateCount"])
        self.curves.straight_curve_candidates += int(values["straightCurveCandidateCount"])
        self.curves.curve_curve_candidates += int(values["curveCurveCandidateCount"])
        self.curves.same_layer_candidates += int(values["sameLayerCandidateCount"])
        self.curves.cross_layer_candidates += int(values["crossLayerCandidateCount"])
        self.curves.cross_component_candidates += int(values["crossComponentCandidateCount"])
        self.curves.curves += int(values["curveCount"])
        self.curves.bulge_arcs += int(values["bulgeArcCount"])
        self.curves.bulge_path_entities += int(values["bulgePathEntityCount"])
        self.curves.samples_truncated += int(values["sampleTruncatedCount"])
        self.curves.segment_pairs_evaluated += int(values["segmentPairsEvaluated"])
        self.curves.curve_pairs_evaluated += int(values["curvePairsEvaluated"])
        segment_exhausted = bool(values["segmentPairBudgetExhausted"])
        curve_exhausted = bool(values["curvePairBudgetExhausted"])
        self.curves.segment_pair_budget_exhausted_containers += int(segment_exhausted)
        self.curves.curve_pair_budget_exhausted_containers += int(curve_exhausted)
        self.curves.pair_budget_exhausted_containers += int(segment_exhausted or curve_exhausted)

    def coverage_metrics(self) -> TopologyCoverageMetrics:
        return TopologyCoverageMetrics(
            containers_analyzed=self.containers_analyzed,
            tolerances=self.tolerances,
            topology_curve_count=self.curves.curves,
            polyline_bulge_arc_count=self.curves.bulge_arcs,
            polyline_bulge_path_entity_count=self.curves.bulge_path_entities,
            curve_segment_pairs_evaluated=self.curves.segment_pairs_evaluated,
            curve_curve_pairs_evaluated=self.curves.curve_pairs_evaluated,
            curve_pair_budget_exhausted_containers=self.curves.pair_budget_exhausted_containers,
            curve_segment_pair_budget_exhausted_containers=(
                self.curves.segment_pair_budget_exhausted_containers
            ),
            curve_curve_pair_budget_exhausted_containers=(
                self.curves.curve_pair_budget_exhausted_containers
            ),
            curve_sample_truncated_count=self.curves.samples_truncated,
            intersection_segment_pairs_evaluated=self.segments.pairs_evaluated,
            intersection_pair_budget_exhausted_containers=(
                self.segments.pair_budget_exhausted_containers
            ),
            excluded_cross_layer_endpoint_to_segment_count=(
                self.connections.excluded_cross_layer_endpoint_to_segment
            ),
            block_anchor_instances_truncated=self.anchors.instances_truncated,
            block_footprint_segment_pairs_evaluated=self.footprints.segment_pairs_evaluated,
            block_footprint_pair_budget_exhausted_containers=(
                self.footprints.pair_budget_exhausted_containers
            ),
            block_footprint_full_scan_instances=self.footprints.full_scan_instances,
            block_footprint_instances_evaluated=self.footprints.instances_evaluated,
            block_footprint_instances_missing_definition=self.footprints.instances_missing_definition,
            block_footprint_instances_degenerate=self.footprints.instances_degenerate,
            block_footprint_instances_truncated=self.footprints.instances_truncated,
            unsupported_entity_types=self.unsupported_entity_types,
        )

    def totals(self) -> dict[str, int]:
        return {
            "endpointNodeCount": self.connections.endpoint_nodes,
            "openEndpointCount": self.connections.open_endpoints,
            "junctionNodeCount": self.connections.junction_nodes,
            "endpointToSegmentContactCount": self.connections.endpoint_to_segment_contacts,
            "connectedBlockInstanceCount": len(self.anchors.connected_block_entity_ids),
            "blockAnchorContactCount": self.anchors.contacts,
            "sameLayerBlockAnchorContactCount": self.anchors.same_layer_contacts,
            "crossLayerBlockAnchorContactCount": self.anchors.cross_layer_contacts,
            "footprintConnectedBlockInstanceCount": len(self.footprints.connected_block_entity_ids),
            "blockFootprintContactCandidateCount": self.footprints.contact_candidates,
            "sameLayerBlockFootprintContactCandidateCount": self.footprints.same_layer_contact_candidates,
            "crossLayerBlockFootprintContactCandidateCount": self.footprints.cross_layer_contact_candidates,
            "interiorIntersectionCandidateCount": self.segments.intersection_candidates,
            "sameLayerInteriorIntersectionCandidateCount": self.segments.same_layer_intersection_candidates,
            "crossLayerInteriorIntersectionCandidateCount": self.segments.cross_layer_intersection_candidates,
            "crossComponentInteriorIntersectionCandidateCount": (
                self.segments.cross_component_intersection_candidates
            ),
            "curveIntersectionCandidateCount": self.curves.candidates,
            "straightCurveIntersectionCandidateCount": self.curves.straight_curve_candidates,
            "curveCurveIntersectionCandidateCount": self.curves.curve_curve_candidates,
            "sameLayerCurveIntersectionCandidateCount": self.curves.same_layer_candidates,
            "crossLayerCurveIntersectionCandidateCount": self.curves.cross_layer_candidates,
            "crossComponentCurveIntersectionCandidateCount": self.curves.cross_component_candidates,
            "collinearOverlapCandidateCount": self.segments.overlap_candidates,
            "sameLayerCollinearOverlapCandidateCount": self.segments.same_layer_overlap_candidates,
            "crossLayerCollinearOverlapCandidateCount": self.segments.cross_layer_overlap_candidates,
            "crossComponentCollinearOverlapCandidateCount": self.segments.cross_component_overlap_candidates,
            "sameLayerConnectionCount": self.connections.same_layer_connections,
            "crossLayerConnectionCount": self.connections.cross_layer_connections,
        }
