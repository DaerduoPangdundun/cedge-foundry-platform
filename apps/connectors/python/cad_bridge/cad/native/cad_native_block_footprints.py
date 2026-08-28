from __future__ import annotations

import math
import os
from pathlib import Path
import struct
import subprocess
from typing import Any, Callable


REQUEST_MAGIC = b"CADBFP01"
RESPONSE_MAGIC = b"CADBFR01"
PROTOCOL_VERSION = 1
REQUEST_HEADER = struct.Struct("<8sIIIQddII")
REQUEST_SEGMENT = struct.Struct("<qqIIdddd")
REQUEST_FOOTPRINT = struct.Struct("<II10d")
RESPONSE_HEADER = struct.Struct("<8sIB7xQQQQQQQ")
RESPONSE_CONTACT = struct.Struct("<IqqdB7x")
MAX_SEGMENTS = 5_000_000
MAX_FOOTPRINTS = 1_000_000
MAX_RESPONSE_CONTACTS = 2_000_000

SegmentValue = tuple[int, tuple[float, float], tuple[float, float], float]
Footprint = tuple[
    tuple[float, float],
    tuple[float, float],
    tuple[float, float],
    tuple[float, float],
]
PreparedFootprint = tuple[dict[str, Any], Footprint]
ComponentForEntity = Callable[[int], int]


def native_block_footprint_contacts(
    records: list[dict[str, Any]],
    segment_values: list[SegmentValue],
    footprints: list[PreparedFootprint],
    tolerance: float,
    cell_size: float,
    pair_budget: int,
    maximum_contacts: int,
    maximum_index_cells: int,
    component_for_entity: ComponentForEntity,
) -> tuple[list[dict[str, Any]], dict[str, int | bool]] | None:
    """Run the C++ block-footprint kernel with a fail-closed configured path."""
    configured_path = os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH", "").strip()
    required = os.environ.get("CAD_NATIVE_GEOMETRY_REQUIRED", "").strip().casefold() in {
        "1", "true", "yes", "on",
    }
    if not configured_path:
        if required:
            raise RuntimeError(
                "CAD native block-footprint analysis is required but the kernel path is unset."
            )
        return None
    executable = Path(configured_path).expanduser().resolve(strict=True)
    if not executable.is_file():
        raise RuntimeError(f"CAD native geometry kernel is not a file: {executable}")
    payload = _request_payload(
        records,
        segment_values,
        footprints,
        tolerance,
        cell_size,
        pair_budget,
        maximum_contacts,
        maximum_index_cells,
        component_for_entity,
    )
    completed = subprocess.run(
        [str(executable), "--block-footprint-contacts"],
        input=payload,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
        timeout=_bounded_timeout(os.environ.get("CAD_NATIVE_GEOMETRY_TIMEOUT_SECONDS")),
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    if completed.returncode != 0:
        diagnostics = completed.stderr.decode("utf-8", errors="replace").strip()[:1000]
        raise RuntimeError(
            f"CAD native block-footprint kernel failed with exit {completed.returncode}: {diagnostics}"
        )
    return _decode_response(
        completed.stdout,
        records,
        footprints,
        maximum_contacts,
        pair_budget,
        component_for_entity,
    )


def _request_payload(
    records: list[dict[str, Any]],
    segment_values: list[SegmentValue],
    footprints: list[PreparedFootprint],
    tolerance: float,
    cell_size: float,
    pair_budget: int,
    maximum_contacts: int,
    maximum_index_cells: int,
    component_for_entity: ComponentForEntity,
) -> bytes:
    if len(segment_values) > MAX_SEGMENTS or len(footprints) > MAX_FOOTPRINTS:
        raise RuntimeError("CAD native block-footprint request exceeds its bounded input limit.")
    if pair_budget <= 0 or maximum_contacts <= 0 or maximum_index_cells <= 0:
        raise RuntimeError("CAD native block-footprint request limits must be positive.")
    if not math.isfinite(tolerance) or tolerance <= 0 or not math.isfinite(cell_size) or cell_size <= 0:
        raise RuntimeError("CAD native block-footprint geometry parameters must be finite and positive.")

    layers = sorted({
        str(records[entity_index]["row"].get("layer") or "0")
        for entity_index, _start, _end, _length in segment_values
    } | {
        str(block["row"].get("layer") or "0")
        for block, _footprint in footprints
    })
    layer_ids = {layer: index for index, layer in enumerate(layers)}
    entity_indexes = {value[0] for value in segment_values}
    entity_ranks = {
        entity_index: rank
        for rank, entity_index in enumerate(sorted(
            entity_indexes,
            key=lambda index: (str(records[index]["row"].get("entityId") or ""), index),
        ))
    }
    chunks = [REQUEST_HEADER.pack(
        REQUEST_MAGIC,
        PROTOCOL_VERSION,
        len(segment_values),
        len(footprints),
        pair_budget,
        tolerance,
        cell_size,
        maximum_contacts,
        maximum_index_cells,
    )]
    for entity_index, start, end, _length in segment_values:
        component = component_for_entity(entity_index)
        if not isinstance(component, int):
            raise TypeError("CAD topology component roots must be integers for native execution.")
        layer = str(records[entity_index]["row"].get("layer") or "0")
        chunks.append(REQUEST_SEGMENT.pack(
            entity_index,
            component,
            layer_ids[layer],
            entity_ranks[entity_index],
            float(start[0]),
            float(start[1]),
            float(end[0]),
            float(end[1]),
        ))
    for footprint_index, (block, corners) in enumerate(footprints):
        layer = str(block["row"].get("layer") or "0")
        anchor = block["anchor"]
        coordinates = [coordinate for point in corners for coordinate in point]
        chunks.append(REQUEST_FOOTPRINT.pack(
            footprint_index,
            layer_ids[layer],
            float(anchor[0]),
            float(anchor[1]),
            *coordinates,
        ))
    return b"".join(chunks)


def _decode_response(
    payload: bytes,
    records: list[dict[str, Any]],
    footprints: list[PreparedFootprint],
    maximum_contacts: int,
    pair_budget: int,
    component_for_entity: ComponentForEntity,
) -> tuple[list[dict[str, Any]], dict[str, int | bool]]:
    if len(payload) < RESPONSE_HEADER.size:
        raise RuntimeError("CAD native block-footprint response is truncated.")
    (
        magic, version, exhausted, pairs, full_scans, truncated,
        contact_count, same_layer_count, cross_layer_count, candidate_count,
    ) = RESPONSE_HEADER.unpack_from(payload)
    if magic != RESPONSE_MAGIC or version != PROTOCOL_VERSION or exhausted not in (0, 1):
        raise RuntimeError("CAD native block-footprint response protocol does not match the bridge.")
    safety_limit = min(MAX_RESPONSE_CONTACTS, len(footprints) * maximum_contacts)
    if candidate_count > safety_limit:
        raise RuntimeError("CAD native block-footprint response exceeds the contact safety limit.")
    expected_size = RESPONSE_HEADER.size + candidate_count * RESPONSE_CONTACT.size
    if len(payload) != expected_size:
        raise RuntimeError(
            f"CAD native block-footprint response size mismatch: expected {expected_size}, got {len(payload)}."
        )
    if contact_count != candidate_count or same_layer_count + cross_layer_count != contact_count:
        raise RuntimeError("CAD native block-footprint response metrics are inconsistent.")
    if full_scans > len(footprints) or truncated > len(footprints) or pairs > pair_budget:
        raise RuntimeError("CAD native block-footprint response exceeds the request budgets.")

    contacts: list[dict[str, Any]] = []
    seen: set[tuple[int, int]] = set()
    offset = RESPONSE_HEADER.size
    for _index in range(candidate_count):
        footprint_index, target_entity, component, distance, same_layer = RESPONSE_CONTACT.unpack_from(
            payload, offset,
        )
        offset += RESPONSE_CONTACT.size
        if footprint_index >= len(footprints) or not 0 <= target_entity < len(records):
            raise RuntimeError("CAD native block-footprint response contains an invalid entity index.")
        if same_layer not in (0, 1) or not math.isfinite(distance) or distance < 0:
            raise RuntimeError("CAD native block-footprint response contains an invalid contact.")
        block_layer = str(footprints[footprint_index][0]["row"].get("layer") or "0")
        target_layer = str(records[target_entity]["row"].get("layer") or "0")
        if component != component_for_entity(target_entity) or bool(same_layer) != (block_layer == target_layer):
            raise RuntimeError("CAD native block-footprint response violates topology parity.")
        key = (footprint_index, target_entity)
        if key in seen:
            raise RuntimeError("CAD native block-footprint response contains duplicate contacts.")
        seen.add(key)
        contacts.append({
            "footprintIndex": footprint_index,
            "targetEntity": target_entity,
            "component": component,
            "distance": distance,
            "sameLayer": bool(same_layer),
        })
    contacts_per_footprint: dict[int, int] = {}
    for contact in contacts:
        footprint_index = contact["footprintIndex"]
        contacts_per_footprint[footprint_index] = contacts_per_footprint.get(footprint_index, 0) + 1
    if any(count > maximum_contacts for count in contacts_per_footprint.values()):
        raise RuntimeError("CAD native block-footprint response exceeds the per-instance contact budget.")
    return contacts, {
        "contactCandidateCount": contact_count,
        "sameLayerContactCandidateCount": same_layer_count,
        "crossLayerContactCandidateCount": cross_layer_count,
        "instancesTruncated": truncated,
        "fullScanInstances": full_scans,
        "segmentPairsEvaluated": pairs,
        "pairBudgetExhausted": bool(exhausted),
    }


def _bounded_timeout(value: str | None) -> int:
    try:
        parsed = int(value or "120")
    except ValueError:
        parsed = 120
    return max(1, min(900, parsed))
