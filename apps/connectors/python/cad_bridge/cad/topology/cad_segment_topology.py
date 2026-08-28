from __future__ import annotations

from collections.abc import Callable
from typing import Any

from cad.geometry.cad_segment_geometry import collinear_segment_overlap, proper_segment_intersection
from cad.native.cad_native_segment_topology import native_segment_topology


TOPOLOGY_INTERSECTION_MAX_SEGMENT_PAIRS_PER_CONTAINER = 2_000_000

Point2d = tuple[float, float]
SegmentValue = tuple[int, Point2d, Point2d, float]
ComponentForEntity = Callable[[int], int]


def segment_intersection_candidates(
    records: list[dict[str, Any]],
    segment_grid: dict[tuple[int, int], list[int]],
    segment_values: list[SegmentValue],
    tolerance: float,
    component_for_entity: ComponentForEntity,
    cell_size: float | None = None,
) -> tuple[
    dict[int, list[dict[str, Any]]],
    dict[int, list[dict[str, Any]]],
    dict[str, int | bool],
]:
    """Find governed straight-segment crossings and overlaps without merging components."""
    native_result = native_segment_topology(
        records,
        segment_values,
        tolerance,
        cell_size,
        TOPOLOGY_INTERSECTION_MAX_SEGMENT_PAIRS_PER_CONTAINER,
        component_for_entity,
    )
    if native_result is not None:
        return native_result
    intersections_by_component: dict[int, list[dict[str, Any]]] = {}
    overlaps_by_component: dict[int, list[dict[str, Any]]] = {}
    processed_segment_pairs: set[tuple[int, int]] = set()
    intersection_keys: set[tuple[int, int, int, int]] = set()
    overlap_keys: set[tuple[int, int, int, int, int, int]] = set()
    pair_budget_exhausted = False
    point_quantization = max(tolerance, 1e-9)

    intersection_count = 0
    same_layer_intersection_count = 0
    cross_layer_intersection_count = 0
    cross_component_intersection_count = 0
    overlap_count = 0
    same_layer_overlap_count = 0
    cross_layer_overlap_count = 0
    cross_component_overlap_count = 0

    for _cell, cell_segment_indexes in sorted(segment_grid.items()):
        unique_segment_indexes = sorted(set(cell_segment_indexes))
        for left_offset, left_segment_index in enumerate(unique_segment_indexes):
            for right_segment_index in unique_segment_indexes[left_offset + 1 :]:
                left_entity, left_start, left_end, _left_length = segment_values[left_segment_index]
                right_entity, right_start, right_end, _right_length = segment_values[right_segment_index]
                if left_entity == right_entity:
                    continue
                segment_pair = (
                    min(left_segment_index, right_segment_index),
                    max(left_segment_index, right_segment_index),
                )
                if segment_pair in processed_segment_pairs:
                    continue
                if len(processed_segment_pairs) >= TOPOLOGY_INTERSECTION_MAX_SEGMENT_PAIRS_PER_CONTAINER:
                    pair_budget_exhausted = True
                    break
                processed_segment_pairs.add(segment_pair)

                intersection = proper_segment_intersection(
                    left_start,
                    left_end,
                    right_start,
                    right_end,
                    tolerance,
                )
                if intersection is None:
                    overlap = collinear_segment_overlap(
                        left_start,
                        left_end,
                        right_start,
                        right_end,
                        tolerance,
                    )
                    if overlap is None:
                        continue
                    overlap_start, overlap_end, _overlap_length = overlap
                    entity_left, entity_right = sorted((left_entity, right_entity))
                    overlap_key = (
                        entity_left,
                        entity_right,
                        round(overlap_start[0] / point_quantization),
                        round(overlap_start[1] / point_quantization),
                        round(overlap_end[0] / point_quantization),
                        round(overlap_end[1] / point_quantization),
                    )
                    if overlap_key in overlap_keys:
                        continue
                    overlap_keys.add(overlap_key)
                    same_layer, component_roots = _candidate_context(
                        records,
                        entity_left,
                        entity_right,
                        component_for_entity,
                    )
                    cross_component = len(component_roots) > 1
                    candidate = {"sameLayer": same_layer, "crossComponent": cross_component}
                    for component_root in component_roots:
                        overlaps_by_component.setdefault(component_root, []).append(candidate)
                    overlap_count += 1
                    same_layer_overlap_count += int(same_layer)
                    cross_layer_overlap_count += int(not same_layer)
                    cross_component_overlap_count += int(cross_component)
                    continue

                intersection_x, intersection_y, _left_parameter, _right_parameter = intersection
                entity_left, entity_right = sorted((left_entity, right_entity))
                intersection_key = (
                    entity_left,
                    entity_right,
                    round(intersection_x / point_quantization),
                    round(intersection_y / point_quantization),
                )
                if intersection_key in intersection_keys:
                    continue
                intersection_keys.add(intersection_key)
                same_layer, component_roots = _candidate_context(
                    records,
                    entity_left,
                    entity_right,
                    component_for_entity,
                )
                cross_component = len(component_roots) > 1
                candidate = {"sameLayer": same_layer, "crossComponent": cross_component}
                for component_root in component_roots:
                    intersections_by_component.setdefault(component_root, []).append(candidate)
                intersection_count += 1
                same_layer_intersection_count += int(same_layer)
                cross_layer_intersection_count += int(not same_layer)
                cross_component_intersection_count += int(cross_component)
            if pair_budget_exhausted:
                break
        if pair_budget_exhausted:
            break

    return intersections_by_component, overlaps_by_component, {
        "intersectionCandidateCount": intersection_count,
        "sameLayerIntersectionCandidateCount": same_layer_intersection_count,
        "crossLayerIntersectionCandidateCount": cross_layer_intersection_count,
        "crossComponentIntersectionCandidateCount": cross_component_intersection_count,
        "overlapCandidateCount": overlap_count,
        "sameLayerOverlapCandidateCount": same_layer_overlap_count,
        "crossLayerOverlapCandidateCount": cross_layer_overlap_count,
        "crossComponentOverlapCandidateCount": cross_component_overlap_count,
        "segmentPairsEvaluated": len(processed_segment_pairs),
        "pairBudgetExhausted": pair_budget_exhausted,
    }


def _candidate_context(
    records: list[dict[str, Any]],
    entity_left: int,
    entity_right: int,
    component_for_entity: ComponentForEntity,
) -> tuple[bool, set[int]]:
    left_layer = str(records[entity_left]["row"].get("layer") or "0")
    right_layer = str(records[entity_right]["row"].get("layer") or "0")
    return left_layer == right_layer, {
        component_for_entity(entity_left),
        component_for_entity(entity_right),
    }
