from __future__ import annotations

import math
from typing import Any, Callable

from cad.geometry.cad_curve_geometry import curve_curve_intersections, curve_sample_points, segment_curve_intersections
from cad.native.cad_native_curve_topology import native_curve_topology


TOPOLOGY_CURVE_MAX_SAMPLES = 2048
TOPOLOGY_CURVE_MAX_SEGMENT_PAIRS_PER_CONTAINER = 1_000_000
TOPOLOGY_CURVE_MAX_CURVE_PAIRS_PER_CONTAINER = 500_000


def curve_intersection_candidates(
    records: list[dict[str, Any]],
    segment_grid: dict[tuple[int, int], list[int]],
    segment_values: list[tuple[int, tuple[float, float], tuple[float, float], float]],
    cell_size: float,
    tolerance: float,
    component_root_for_entity: Callable[[int], int],
) -> tuple[dict[int, list[dict[str, Any]]], dict[str, Any]]:
    curve_values = [
        (entity_index, curve_index, curve)
        for entity_index, record in enumerate(records)
        for curve_index, curve in enumerate(record["curves"])
    ]
    native_result = native_curve_topology(
        records,
        segment_values,
        curve_values,
        tolerance,
        cell_size,
        TOPOLOGY_CURVE_MAX_SEGMENT_PAIRS_PER_CONTAINER,
        TOPOLOGY_CURVE_MAX_CURVE_PAIRS_PER_CONTAINER,
        TOPOLOGY_CURVE_MAX_SAMPLES,
        component_root_for_entity,
    )
    if native_result is not None:
        return native_result

    curves: list[tuple[int, int, dict[str, Any], list[tuple[float, float]]]] = []
    curve_grid: dict[tuple[int, int], list[int]] = {}
    sample_truncated_count = 0
    bulge_arc_count = 0
    bulge_entity_indexes: set[int] = set()
    for entity_index, curve_index, curve in curve_values:
        sample_points, sample_truncated = curve_sample_points(curve, cell_size, TOPOLOGY_CURVE_MAX_SAMPLES)
        sample_truncated_count += int(sample_truncated)
        if curve.get("sourceKind") == "polyline_bulge":
            bulge_arc_count += 1
            bulge_entity_indexes.add(entity_index)
        flat_index = len(curves)
        curves.append((entity_index, curve_index, curve, sample_points))
        occupied_cells: set[tuple[int, int]] = set()
        for sample_x, sample_y in sample_points:
            cell_x, cell_y = math.floor(sample_x / cell_size), math.floor(sample_y / cell_size)
            for delta_x in (-1, 0, 1):
                for delta_y in (-1, 0, 1):
                    occupied_cells.add((cell_x + delta_x, cell_y + delta_y))
        for cell in occupied_cells:
            curve_grid.setdefault(cell, []).append(flat_index)

    candidates_by_component: dict[int, list[dict[str, Any]]] = {}
    candidate_keys: set[tuple[int, int, int, int]] = set()
    segment_pairs_processed: set[tuple[int, int, int]] = set()
    curve_pairs_processed: set[tuple[int, int]] = set()
    segment_pair_budget_exhausted = False
    curve_pair_budget_exhausted = False
    total_count = 0
    straight_curve_count = 0
    curve_curve_count = 0
    same_layer_count = 0
    cross_layer_count = 0
    cross_component_count = 0
    point_quantization = max(tolerance, 1e-9)

    def record_candidate(left_entity: int, right_entity: int, point: tuple[float, float], pair_kind: str) -> None:
        nonlocal total_count, straight_curve_count, curve_curve_count
        nonlocal same_layer_count, cross_layer_count, cross_component_count
        entity_left, entity_right = sorted((left_entity, right_entity))
        candidate_key = (
            entity_left,
            entity_right,
            round(point[0] / point_quantization),
            round(point[1] / point_quantization),
        )
        if candidate_key in candidate_keys:
            return
        candidate_keys.add(candidate_key)
        left_layer = str(records[entity_left]["row"].get("layer") or "0")
        right_layer = str(records[entity_right]["row"].get("layer") or "0")
        same_layer = left_layer == right_layer
        component_roots = {
            component_root_for_entity(entity_left),
            component_root_for_entity(entity_right),
        }
        cross_component = len(component_roots) > 1
        candidate = {
            "sameLayer": same_layer,
            "crossComponent": cross_component,
            "pairKind": pair_kind,
        }
        for component_root in component_roots:
            candidates_by_component.setdefault(component_root, []).append(candidate)
        total_count += 1
        straight_curve_count += int(pair_kind == "straight_curve")
        curve_curve_count += int(pair_kind == "curve_curve")
        same_layer_count += int(same_layer)
        cross_layer_count += int(not same_layer)
        cross_component_count += int(cross_component)

    for flat_curve_index, (curve_entity, curve_index, curve, sample_points) in enumerate(curves):
        candidate_segment_indexes: set[int] = set()
        for sample_x, sample_y in sample_points:
            sample_cell = (math.floor(sample_x / cell_size), math.floor(sample_y / cell_size))
            candidate_segment_indexes.update(segment_grid.get(sample_cell, []))
        for segment_index in sorted(candidate_segment_indexes):
            target_entity, segment_start, segment_end, _segment_length = segment_values[segment_index]
            if target_entity == curve_entity:
                continue
            pair = (segment_index, curve_entity, curve_index)
            if pair in segment_pairs_processed:
                continue
            if len(segment_pairs_processed) >= TOPOLOGY_CURVE_MAX_SEGMENT_PAIRS_PER_CONTAINER:
                segment_pair_budget_exhausted = True
                break
            segment_pairs_processed.add(pair)
            for intersection in segment_curve_intersections(segment_start, segment_end, curve, tolerance):
                record_candidate(target_entity, curve_entity, intersection, "straight_curve")
        if segment_pair_budget_exhausted:
            break

    for _cell, flat_curve_indexes in sorted(curve_grid.items()):
        unique_indexes = sorted(set(flat_curve_indexes))
        for left_offset, left_index in enumerate(unique_indexes):
            left_entity, _left_curve_index, left_curve, _left_samples = curves[left_index]
            for right_index in unique_indexes[left_offset + 1:]:
                right_entity, _right_curve_index, right_curve, _right_samples = curves[right_index]
                if left_entity == right_entity:
                    continue
                pair = (left_index, right_index)
                if pair in curve_pairs_processed:
                    continue
                if len(curve_pairs_processed) >= TOPOLOGY_CURVE_MAX_CURVE_PAIRS_PER_CONTAINER:
                    curve_pair_budget_exhausted = True
                    break
                curve_pairs_processed.add(pair)
                for intersection in curve_curve_intersections(left_curve, right_curve, tolerance):
                    record_candidate(left_entity, right_entity, intersection, "curve_curve")
            if curve_pair_budget_exhausted:
                break
        if curve_pair_budget_exhausted:
            break

    return candidates_by_component, {
        "candidateCount": total_count,
        "straightCurveCandidateCount": straight_curve_count,
        "curveCurveCandidateCount": curve_curve_count,
        "sameLayerCandidateCount": same_layer_count,
        "crossLayerCandidateCount": cross_layer_count,
        "crossComponentCandidateCount": cross_component_count,
        "curveCount": len(curves),
        "bulgeArcCount": bulge_arc_count,
        "bulgePathEntityCount": len(bulge_entity_indexes),
        "sampleTruncatedCount": sample_truncated_count,
        "segmentPairsEvaluated": len(segment_pairs_processed),
        "curvePairsEvaluated": len(curve_pairs_processed),
        "segmentPairBudgetExhausted": segment_pair_budget_exhausted,
        "curvePairBudgetExhausted": curve_pair_budget_exhausted,
    }
