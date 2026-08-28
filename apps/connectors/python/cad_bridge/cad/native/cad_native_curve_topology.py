from __future__ import annotations

import math
import os
from pathlib import Path
import struct
import subprocess
from typing import Any, Callable

from cad.native.cad_native_curve_topology_contract import decoded_curve_topology_response


REQUEST_MAGIC = b"CADCVP01"
PROTOCOL_VERSION = 1
REQUEST_HEADER = struct.Struct("<8sIIIQQddI")
REQUEST_SEGMENT = struct.Struct("<qqIdddd")
REQUEST_CURVE = struct.Struct("<qqIIBB6x5d")
MAX_SEGMENTS = 5_000_000
MAX_CURVES = 5_000_000

SegmentValue = tuple[int, tuple[float, float], tuple[float, float], float]
CurveValue = tuple[int, int, dict[str, Any]]
ComponentForEntity = Callable[[int], int]


def native_curve_topology(
    records: list[dict[str, Any]],
    segment_values: list[SegmentValue],
    curves: list[CurveValue],
    tolerance: float,
    cell_size: float,
    segment_pair_budget: int,
    curve_pair_budget: int,
    maximum_samples: int,
    component_for_entity: ComponentForEntity,
) -> tuple[dict[int, list[dict[str, Any]]], dict[str, int | bool]] | None:
    """Run the configured C++ curve kernel; configured failures never downgrade."""
    configured_path = os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH", "").strip()
    required = os.environ.get("CAD_NATIVE_GEOMETRY_REQUIRED", "").strip().casefold() in {
        "1", "true", "yes", "on",
    }
    if not configured_path:
        if required:
            raise RuntimeError("CAD native curve topology is required but the kernel path is unset.")
        return None
    executable = Path(configured_path).expanduser().resolve(strict=True)
    if not executable.is_file():
        raise RuntimeError(f"CAD native geometry kernel is not a file: {executable}")
    payload = _request_payload(
        records,
        segment_values,
        curves,
        tolerance,
        cell_size,
        segment_pair_budget,
        curve_pair_budget,
        maximum_samples,
        component_for_entity,
    )
    completed = subprocess.run(
        [str(executable), "--curve-topology"],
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
            f"CAD native curve topology failed with exit {completed.returncode}: {diagnostics}"
        )
    return decoded_curve_topology_response(
        completed.stdout,
        records,
        {entity for entity, _start, _end, _length in segment_values},
        curves,
        segment_pair_budget,
        curve_pair_budget,
        component_for_entity,
    )


def _request_payload(
    records: list[dict[str, Any]],
    segment_values: list[SegmentValue],
    curves: list[CurveValue],
    tolerance: float,
    cell_size: float,
    segment_pair_budget: int,
    curve_pair_budget: int,
    maximum_samples: int,
    component_for_entity: ComponentForEntity,
) -> bytes:
    if len(segment_values) > MAX_SEGMENTS or len(curves) > MAX_CURVES:
        raise RuntimeError("CAD native curve topology request exceeds its bounded input limit.")
    if segment_pair_budget <= 0 or curve_pair_budget <= 0 or maximum_samples < 8:
        raise RuntimeError("CAD native curve topology request limits are invalid.")
    if not math.isfinite(tolerance) or tolerance <= 0 or not math.isfinite(cell_size) or cell_size <= 0:
        raise RuntimeError("CAD native curve topology geometry parameters must be finite and positive.")
    entities = {
        entity for entity, _start, _end, _length in segment_values
    } | {
        entity for entity, _curve_index, _curve in curves
    }
    layers = sorted({str(records[entity]["row"].get("layer") or "0") for entity in entities})
    layer_ids = {layer: index for index, layer in enumerate(layers)}
    chunks = [REQUEST_HEADER.pack(
        REQUEST_MAGIC,
        PROTOCOL_VERSION,
        len(segment_values),
        len(curves),
        segment_pair_budget,
        curve_pair_budget,
        tolerance,
        cell_size,
        maximum_samples,
    )]
    for entity, start, end, _length in segment_values:
        layer = str(records[entity]["row"].get("layer") or "0")
        chunks.append(REQUEST_SEGMENT.pack(
            entity,
            _component(component_for_entity, entity),
            layer_ids[layer],
            float(start[0]),
            float(start[1]),
            float(end[0]),
            float(end[1]),
        ))
    for entity, curve_index, curve in curves:
        layer = str(records[entity]["row"].get("layer") or "0")
        center = curve.get("center")
        if not isinstance(center, tuple) or len(center) != 2:
            raise RuntimeError("CAD native curve topology received an invalid center.")
        kind = 2 if curve.get("kind") == "arc" else 1
        radius = float(curve.get("radius") or 0.0)
        start_angle = float(curve.get("startAngle") or 0.0)
        end_angle = float(curve.get("endAngle") or 0.0)
        values = (float(center[0]), float(center[1]), radius, start_angle, end_angle)
        if not all(math.isfinite(value) for value in values) or radius <= 0:
            raise RuntimeError("CAD native curve topology received invalid curve geometry.")
        chunks.append(REQUEST_CURVE.pack(
            entity,
            _component(component_for_entity, entity),
            layer_ids[layer],
            curve_index,
            kind,
            int(curve.get("sourceKind") == "polyline_bulge"),
            *values,
        ))
    return b"".join(chunks)


def _component(component_for_entity: ComponentForEntity, entity: int) -> int:
    component = component_for_entity(entity)
    if not isinstance(component, int):
        raise TypeError("CAD topology component roots must be integers for native execution.")
    return component


def _bounded_timeout(value: str | None) -> int:
    try:
        parsed = int(value or "120")
    except ValueError:
        parsed = 120
    return max(1, min(900, parsed))
