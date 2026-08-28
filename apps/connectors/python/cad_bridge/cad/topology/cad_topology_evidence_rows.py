from __future__ import annotations

import hashlib
from collections.abc import Iterable, Iterator
from typing import Any

from cad.core.cad_common import canonical_json
from cad.document.cad_document_contract import DocumentContext
from cad.semantics.cad_scale_inference import DXF_UNIT_TO_METERS
from cad.topology.cad_topology_contract import TOPOLOGY_EVIDENCE_METHOD_VERSION
from cad.document.cad_units import document_unit_code


def project_topology_evidence_rows(
    context: DocumentContext,
    component_rows: Iterable[dict[str, Any]],
) -> Iterator[dict[str, Any]]:
    unit_code = document_unit_code(context)
    factor = DXF_UNIT_TO_METERS.get(unit_code)
    for row in component_rows:
        topology_id = "cad-topology:" + hashlib.sha256(
            f"{context.source_sha256}:{TOPOLOGY_EVIDENCE_METHOD_VERSION}:{'|'.join(row['entityIds'])}".encode("utf-8")
        ).hexdigest()[:32]
        evidence = {
            "sourceDrawingSha256": context.source_sha256,
            "methodVersion": TOPOLOGY_EVIDENCE_METHOD_VERSION,
            "connectionTolerance": row["connectionTolerance"],
            "containerName": row["containerName"],
            "entityIds": row["entityIds"],
            "layerCounts": row["layerCounts"],
            "entityTypeCounts": row["entityTypeCounts"],
            "endpointToSegmentContactCount": row["endpointToSegmentContactCount"],
            "blockEntityIds": row["_blockEntityIds"],
            "blockNameCounts": row["blockNameCounts"],
            "blockFamilyCounts": row["blockFamilyCounts"],
            "blockAnchorContactCount": row["blockAnchorContactCount"],
            "footprintBlockEntityIds": row["_footprintBlockEntityIds"],
            "blockFootprintNameCounts": row["blockFootprintNameCounts"],
            "blockFootprintContactCandidateCount": row["blockFootprintContactCandidateCount"],
            "interiorIntersectionCandidateCount": row["interiorIntersectionCandidateCount"],
            "curveIntersectionCandidateCount": row["curveIntersectionCandidateCount"],
            "straightCurveIntersectionCandidateCount": row["straightCurveIntersectionCandidateCount"],
            "curveCurveIntersectionCandidateCount": row["curveCurveIntersectionCandidateCount"],
            "collinearOverlapCandidateCount": row["collinearOverlapCandidateCount"],
            "boundary": "path_endpoint_segment_block_anchor_transformed_definition_envelope_and_visual_path_intersection_candidates_only_not_nested_block_expansion_or_professional_system_classification",
        }
        yield {
            "topologyId": topology_id,
            "drawingId": context.drawing_id,
            "containerName": row["containerName"],
            "componentRank": row["componentRank"],
            "entityCount": row["entityCount"],
            "endpointNodeCount": row["endpointNodeCount"],
            "openEndpointCount": row["openEndpointCount"],
            "junctionNodeCount": row["junctionNodeCount"],
            "endpointToSegmentContactCount": row["endpointToSegmentContactCount"],
            "connectedBlockInstanceCount": row["connectedBlockInstanceCount"],
            "blockAnchorContactCount": row["blockAnchorContactCount"],
            "sameLayerBlockAnchorContactCount": row["sameLayerBlockAnchorContactCount"],
            "crossLayerBlockAnchorContactCount": row["crossLayerBlockAnchorContactCount"],
            "footprintConnectedBlockInstanceCount": row["footprintConnectedBlockInstanceCount"],
            "blockFootprintContactCandidateCount": row["blockFootprintContactCandidateCount"],
            "sameLayerBlockFootprintContactCandidateCount": row["sameLayerBlockFootprintContactCandidateCount"],
            "crossLayerBlockFootprintContactCandidateCount": row["crossLayerBlockFootprintContactCandidateCount"],
            "blockFootprintNameCountsJson": canonical_json(row["blockFootprintNameCounts"]),
            "blockNameCountsJson": canonical_json(row["blockNameCounts"]),
            "blockFamilyCountsJson": canonical_json(row["blockFamilyCounts"]),
            "interiorIntersectionCandidateCount": row["interiorIntersectionCandidateCount"],
            "sameLayerInteriorIntersectionCandidateCount": row["sameLayerInteriorIntersectionCandidateCount"],
            "crossLayerInteriorIntersectionCandidateCount": row["crossLayerInteriorIntersectionCandidateCount"],
            "crossComponentInteriorIntersectionCandidateCount": row["crossComponentInteriorIntersectionCandidateCount"],
            "curveIntersectionCandidateCount": row["curveIntersectionCandidateCount"],
            "straightCurveIntersectionCandidateCount": row["straightCurveIntersectionCandidateCount"],
            "curveCurveIntersectionCandidateCount": row["curveCurveIntersectionCandidateCount"],
            "sameLayerCurveIntersectionCandidateCount": row["sameLayerCurveIntersectionCandidateCount"],
            "crossLayerCurveIntersectionCandidateCount": row["crossLayerCurveIntersectionCandidateCount"],
            "crossComponentCurveIntersectionCandidateCount": row["crossComponentCurveIntersectionCandidateCount"],
            "collinearOverlapCandidateCount": row["collinearOverlapCandidateCount"],
            "sameLayerCollinearOverlapCandidateCount": row["sameLayerCollinearOverlapCandidateCount"],
            "crossLayerCollinearOverlapCandidateCount": row["crossLayerCollinearOverlapCandidateCount"],
            "crossComponentCollinearOverlapCandidateCount": row["crossComponentCollinearOverlapCandidateCount"],
            "sameLayerConnectionCount": row["sameLayerConnectionCount"],
            "crossLayerConnectionCount": row["crossLayerConnectionCount"],
            "closedEntityCount": row["closedEntityCount"],
            "isIsolated": row["isIsolated"],
            "totalLength": row["totalLength"],
            "sourceUnitCode": unit_code,
            "normalizedLength": row["totalLength"] * factor if factor is not None else None,
            "normalizedUnit": "m" if factor is not None else "",
            "primaryLayer": row["primaryLayer"],
            "layerCountsJson": canonical_json(row["layerCounts"]),
            "entityTypeCountsJson": canonical_json(row["entityTypeCounts"]),
            "sampleEntityIdsJson": canonical_json(row["entityIds"][:20]),
            "connectionTolerance": row["connectionTolerance"],
            "methodVersion": TOPOLOGY_EVIDENCE_METHOD_VERSION,
            "evidenceJson": canonical_json(evidence),
        }
