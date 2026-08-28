from __future__ import annotations

import math
import os
from pathlib import Path
import struct
import subprocess
from typing import Any, Callable


REQUEST_MAGIC = b"CADSEG01"
RESPONSE_MAGIC = b"CADRSL01"
PROTOCOL_VERSION = 1
REQUEST_HEADER = struct.Struct("<8sIIQdd")
REQUEST_SEGMENT = struct.Struct("<qqIdddd")
RESPONSE_HEADER = struct.Struct("<8sIB7xQQQQQQQQQQ")
RESPONSE_CANDIDATE = struct.Struct("<BBB5xqq")
MAX_RESPONSE_CANDIDATES = 2_000_000

SegmentValue = tuple[int, tuple[float, float], tuple[float, float], float]
ComponentForEntity = Callable[[int], int]


def native_segment_topology(
    records: list[dict[str, Any]],
    segment_values: list[SegmentValue],
    tolerance: float,
    cell_size: float | None,
    pair_budget: int,
    component_for_entity: ComponentForEntity,
) -> tuple[
    dict[int, list[dict[str, Any]]],
    dict[int, list[dict[str, Any]]],
    dict[str, int | bool],
] | None:
    """Run the configured C++ topology kernel, or return None when not configured.

    A configured kernel is fail-closed: execution, protocol, or parity errors are
    surfaced and never silently routed to the Python implementation.
    """
    configured_path = os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH", "").strip()
    required = os.environ.get("CAD_NATIVE_GEOMETRY_REQUIRED", "").strip().casefold() in {
        "1",
        "true",
        "yes",
        "on",
    }
    if not configured_path:
        if required:
            raise RuntimeError(
                "CAD native geometry is required but CAD_NATIVE_GEOMETRY_KERNEL_PATH is unset."
            )
        return None

    executable = Path(configured_path).expanduser().resolve(strict=True)
    if not executable.is_file():
        raise RuntimeError(f"CAD native geometry kernel is not a file: {executable}")
    resolved_cell_size = cell_size if cell_size is not None else _segment_cell_size(
        segment_values,
        tolerance,
    )
    payload = _request_payload(
        records,
        segment_values,
        tolerance,
        resolved_cell_size,
        pair_budget,
        component_for_entity,
    )
    timeout_seconds = _bounded_timeout(os.environ.get("CAD_NATIVE_GEOMETRY_TIMEOUT_SECONDS"))
    completed = subprocess.run(
        [str(executable)],
        input=payload,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
        timeout=timeout_seconds,
    )
    if completed.returncode != 0:
        diagnostics = completed.stderr.decode("utf-8", errors="replace").strip()[:1000]
        raise RuntimeError(
            f"CAD native geometry kernel failed with exit {completed.returncode}: {diagnostics}"
        )
    return _decode_response(completed.stdout)


def _request_payload(
    records: list[dict[str, Any]],
    segment_values: list[SegmentValue],
    tolerance: float,
    cell_size: float,
    pair_budget: int,
    component_for_entity: ComponentForEntity,
) -> bytes:
    if len(segment_values) > 5_000_000:
        raise RuntimeError("CAD native geometry request exceeds the 5,000,000 segment limit.")
    layer_ids: dict[str, int] = {}
    chunks = [
        REQUEST_HEADER.pack(
            REQUEST_MAGIC,
            PROTOCOL_VERSION,
            len(segment_values),
            pair_budget,
            tolerance,
            cell_size,
        )
    ]
    for entity_index, start, end, _length in segment_values:
        layer = str(records[entity_index]["row"].get("layer") or "0")
        layer_id = layer_ids.setdefault(layer, len(layer_ids))
        component = component_for_entity(entity_index)
        if not isinstance(component, int):
            raise TypeError("CAD topology component roots must be integers for native execution.")
        chunks.append(
            REQUEST_SEGMENT.pack(
                entity_index,
                component,
                layer_id,
                float(start[0]),
                float(start[1]),
                float(end[0]),
                float(end[1]),
            )
        )
    return b"".join(chunks)


def _decode_response(
    payload: bytes,
) -> tuple[
    dict[int, list[dict[str, Any]]],
    dict[int, list[dict[str, Any]]],
    dict[str, int | bool],
]:
    if len(payload) < RESPONSE_HEADER.size:
        raise RuntimeError("CAD native geometry response is truncated.")
    (
        magic,
        version,
        exhausted,
        pairs_evaluated,
        intersection_count,
        same_layer_intersection_count,
        cross_layer_intersection_count,
        cross_component_intersection_count,
        overlap_count,
        same_layer_overlap_count,
        cross_layer_overlap_count,
        cross_component_overlap_count,
        candidate_count,
    ) = RESPONSE_HEADER.unpack_from(payload)
    if magic != RESPONSE_MAGIC or version != PROTOCOL_VERSION:
        raise RuntimeError("CAD native geometry response protocol does not match the bridge.")
    if candidate_count > MAX_RESPONSE_CANDIDATES:
        raise RuntimeError("CAD native geometry response exceeds the candidate safety limit.")
    expected_size = RESPONSE_HEADER.size + candidate_count * RESPONSE_CANDIDATE.size
    if len(payload) != expected_size:
        raise RuntimeError(
            f"CAD native geometry response size mismatch: expected {expected_size}, got {len(payload)}."
        )

    intersections_by_component: dict[int, list[dict[str, Any]]] = {}
    overlaps_by_component: dict[int, list[dict[str, Any]]] = {}
    offset = RESPONSE_HEADER.size
    for _index in range(candidate_count):
        kind, same_layer, cross_component, first_component, second_component = (
            RESPONSE_CANDIDATE.unpack_from(payload, offset)
        )
        offset += RESPONSE_CANDIDATE.size
        if kind not in (1, 2) or same_layer not in (0, 1) or cross_component not in (0, 1):
            raise RuntimeError("CAD native geometry response contains an invalid candidate.")
        if bool(cross_component) != (first_component != second_component):
            raise RuntimeError("CAD native geometry response component contract is inconsistent.")
        destination = intersections_by_component if kind == 1 else overlaps_by_component
        candidate = {
            "sameLayer": bool(same_layer),
            "crossComponent": bool(cross_component),
        }
        destination.setdefault(first_component, []).append(candidate)
        if second_component != first_component:
            destination.setdefault(second_component, []).append(candidate)

    if intersection_count + overlap_count != candidate_count:
        raise RuntimeError("CAD native geometry response metric count is inconsistent.")
    metrics: dict[str, int | bool] = {
        "intersectionCandidateCount": intersection_count,
        "sameLayerIntersectionCandidateCount": same_layer_intersection_count,
        "crossLayerIntersectionCandidateCount": cross_layer_intersection_count,
        "crossComponentIntersectionCandidateCount": cross_component_intersection_count,
        "overlapCandidateCount": overlap_count,
        "sameLayerOverlapCandidateCount": same_layer_overlap_count,
        "crossLayerOverlapCandidateCount": cross_layer_overlap_count,
        "crossComponentOverlapCandidateCount": cross_component_overlap_count,
        "segmentPairsEvaluated": pairs_evaluated,
        "pairBudgetExhausted": bool(exhausted),
    }
    return intersections_by_component, overlaps_by_component, metrics


def _segment_cell_size(segment_values: list[SegmentValue], tolerance: float) -> float:
    lengths = sorted(segment[3] for segment in segment_values if math.isfinite(segment[3]))
    median_length = lengths[len(lengths) // 2] if lengths else 1.0
    return max(median_length, tolerance * 16.0, 1e-6)


def _bounded_timeout(value: str | None) -> int:
    try:
        parsed = int(value or "120")
    except ValueError:
        parsed = 120
    return max(1, min(900, parsed))
