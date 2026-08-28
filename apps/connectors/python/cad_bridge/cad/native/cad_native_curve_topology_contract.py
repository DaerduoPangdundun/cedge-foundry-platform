from __future__ import annotations

import struct
from typing import Any, Callable


RESPONSE_MAGIC = b"CADCVR01"
PROTOCOL_VERSION = 1
RESPONSE_HEADER = struct.Struct("<8sIBB6x12Q")
RESPONSE_CANDIDATE = struct.Struct("<BBB5xqqqqqq")
MAX_RESPONSE_CANDIDATES = 3_000_000

ComponentForEntity = Callable[[int], int]
CurveValue = tuple[int, int, dict[str, Any]]


def decoded_curve_topology_response(
    payload: bytes,
    records: list[dict[str, Any]],
    segment_entities: set[int],
    curves: list[CurveValue],
    segment_pair_budget: int,
    curve_pair_budget: int,
    component_for_entity: ComponentForEntity,
) -> tuple[dict[int, list[dict[str, Any]]], dict[str, int | bool]]:
    if len(payload) < RESPONSE_HEADER.size:
        raise RuntimeError("CAD native curve topology response is truncated.")
    (
        magic,
        version,
        segment_exhausted,
        curve_exhausted,
        candidate_count,
        straight_count,
        curve_curve_count,
        same_layer_count,
        cross_layer_count,
        cross_component_count,
        curve_count,
        bulge_arc_count,
        bulge_entity_count,
        sample_truncated_count,
        segment_pairs,
        curve_pairs,
    ) = RESPONSE_HEADER.unpack_from(payload)
    if magic != RESPONSE_MAGIC or version != PROTOCOL_VERSION:
        raise RuntimeError("CAD native curve topology response protocol does not match the bridge.")
    if segment_exhausted not in (0, 1) or curve_exhausted not in (0, 1):
        raise RuntimeError("CAD native curve topology response contains an invalid budget flag.")
    if candidate_count > MAX_RESPONSE_CANDIDATES:
        raise RuntimeError("CAD native curve topology response exceeds the candidate safety limit.")
    expected_size = RESPONSE_HEADER.size + candidate_count * RESPONSE_CANDIDATE.size
    if len(payload) != expected_size:
        raise RuntimeError(
            f"CAD native curve topology response size mismatch: expected {expected_size}, got {len(payload)}."
        )
    if straight_count + curve_curve_count != candidate_count:
        raise RuntimeError("CAD native curve topology response candidate metrics are inconsistent.")
    if same_layer_count + cross_layer_count != candidate_count:
        raise RuntimeError("CAD native curve topology response layer metrics are inconsistent.")
    if curve_count != len(curves) or segment_pairs > segment_pair_budget or curve_pairs > curve_pair_budget:
        raise RuntimeError("CAD native curve topology response exceeds its request contract.")
    if sample_truncated_count > curve_count:
        raise RuntimeError("CAD native curve topology response has an invalid truncation count.")
    expected_bulge_arcs = sum(
        curve.get("sourceKind") == "polyline_bulge"
        for _entity, _curve_index, curve in curves
    )
    expected_bulge_entities = len({
        entity
        for entity, _curve_index, curve in curves
        if curve.get("sourceKind") == "polyline_bulge"
    })
    if bulge_arc_count != expected_bulge_arcs or bulge_entity_count != expected_bulge_entities:
        raise RuntimeError("CAD native curve topology response bulge metrics are inconsistent.")

    curve_entities = {entity for entity, _curve_index, _curve in curves}
    candidates_by_component: dict[int, list[dict[str, Any]]] = {}
    seen: set[tuple[int, int, int, int]] = set()
    observed_straight = 0
    observed_curve_curve = 0
    observed_same_layer = 0
    observed_cross_component = 0
    offset = RESPONSE_HEADER.size
    for _index in range(candidate_count):
        (
            kind,
            same_layer,
            cross_component,
            left_entity,
            right_entity,
            first_component,
            second_component,
            quantized_x,
            quantized_y,
        ) = RESPONSE_CANDIDATE.unpack_from(payload, offset)
        offset += RESPONSE_CANDIDATE.size
        if kind not in (1, 2) or same_layer not in (0, 1) or cross_component not in (0, 1):
            raise RuntimeError("CAD native curve topology response contains an invalid candidate.")
        if not (0 <= left_entity < right_entity < len(records)):
            raise RuntimeError("CAD native curve topology response contains an invalid entity pair.")
        if kind == 1 and not (
            (left_entity in segment_entities and right_entity in curve_entities)
            or (right_entity in segment_entities and left_entity in curve_entities)
        ):
            raise RuntimeError("CAD native curve topology response violates straight/curve provenance.")
        if kind == 2 and not (left_entity in curve_entities and right_entity in curve_entities):
            raise RuntimeError("CAD native curve topology response violates curve/curve provenance.")
        left_layer = str(records[left_entity]["row"].get("layer") or "0")
        right_layer = str(records[right_entity]["row"].get("layer") or "0")
        expected_components = sorted((
            component_for_entity(left_entity),
            component_for_entity(right_entity),
        ))
        if [first_component, second_component] != expected_components:
            raise RuntimeError("CAD native curve topology response component roots are inconsistent.")
        if bool(same_layer) != (left_layer == right_layer):
            raise RuntimeError("CAD native curve topology response layer parity is inconsistent.")
        if bool(cross_component) != (first_component != second_component):
            raise RuntimeError("CAD native curve topology response component parity is inconsistent.")
        key = (left_entity, right_entity, quantized_x, quantized_y)
        if key in seen:
            raise RuntimeError("CAD native curve topology response contains a duplicate point candidate.")
        seen.add(key)
        pair_kind = "straight_curve" if kind == 1 else "curve_curve"
        candidate = {
            "sameLayer": bool(same_layer),
            "crossComponent": bool(cross_component),
            "pairKind": pair_kind,
        }
        candidates_by_component.setdefault(first_component, []).append(candidate)
        if second_component != first_component:
            candidates_by_component.setdefault(second_component, []).append(candidate)
        observed_straight += kind == 1
        observed_curve_curve += kind == 2
        observed_same_layer += same_layer
        observed_cross_component += cross_component
    if (
        observed_straight != straight_count
        or observed_curve_curve != curve_curve_count
        or observed_same_layer != same_layer_count
        or observed_cross_component != cross_component_count
    ):
        raise RuntimeError("CAD native curve topology response candidate evidence is inconsistent.")
    return candidates_by_component, {
        "candidateCount": candidate_count,
        "straightCurveCandidateCount": straight_count,
        "curveCurveCandidateCount": curve_curve_count,
        "sameLayerCandidateCount": same_layer_count,
        "crossLayerCandidateCount": cross_layer_count,
        "crossComponentCandidateCount": cross_component_count,
        "curveCount": curve_count,
        "bulgeArcCount": bulge_arc_count,
        "bulgePathEntityCount": bulge_entity_count,
        "sampleTruncatedCount": sample_truncated_count,
        "segmentPairsEvaluated": segment_pairs,
        "curvePairsEvaluated": curve_pairs,
        "segmentPairBudgetExhausted": bool(segment_exhausted),
        "curvePairBudgetExhausted": bool(curve_exhausted),
    }
