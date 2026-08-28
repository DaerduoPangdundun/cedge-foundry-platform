from __future__ import annotations

import math
from typing import Any

from cad.core.cad_common import finite_number
from cad.geometry.cad_planar_geometry import normalized_ellipse_sweep


MAX_ELLIPSE_SEGMENTS = 512
MIN_FULL_ELLIPSE_SEGMENTS = 16


def _xyz(value: Any) -> tuple[float, float, float] | None:
    if not isinstance(value, (list, tuple)) or len(value) < 2:
        return None
    x = finite_number(value[0])
    y = finite_number(value[1])
    z = finite_number(value[2]) if len(value) > 2 else 0.0
    if x is None or y is None or z is None:
        return None
    return float(x), float(y), float(z)


def _cross(
    left: tuple[float, float, float],
    right: tuple[float, float, float],
) -> tuple[float, float, float]:
    return (
        left[1] * right[2] - left[2] * right[1],
        left[2] * right[0] - left[0] * right[2],
        left[0] * right[1] - left[1] * right[0],
    )


def _unit(value: tuple[float, float, float]) -> tuple[float, float, float] | None:
    length = math.sqrt(sum(component * component for component in value))
    if length <= 1e-12:
        return None
    return tuple(component / length for component in value)  # type: ignore[return-value]


def _segment_count(radius: float, sweep: float, tolerance: float) -> int:
    bounded_tolerance = max(float(tolerance), 1e-9)
    cosine = max(-1.0, min(1.0, 1.0 - bounded_tolerance / radius))
    angle_step = 2.0 * math.acos(cosine)
    if angle_step <= 1e-9:
        return MAX_ELLIPSE_SEGMENTS
    minimum = MIN_FULL_ELLIPSE_SEGMENTS if sweep >= math.tau - 1e-9 else 2
    return max(minimum, min(MAX_ELLIPSE_SEGMENTS, math.ceil(sweep / angle_step)))


def ellipse_scene_points(
    geometry: dict[str, Any],
    tolerance: float,
) -> tuple[list[list[float]], bool]:
    """Project a canonical 3D DXF ellipse into deterministic XY scene points."""
    center = _xyz(geometry.get("center"))
    major = _xyz(geometry.get("majorAxis"))
    normal = _unit(_xyz(geometry.get("extrusion")) or (0.0, 0.0, 1.0))
    ratio = finite_number(geometry.get("ratio"))
    if center is None or major is None or normal is None or ratio is None or ratio <= 0.0:
        return [], False
    major_length = math.sqrt(sum(component * component for component in major))
    minor_direction = _unit(_cross(normal, major))
    if major_length <= 1e-12 or minor_direction is None:
        return [], False
    minor = tuple(component * major_length * float(ratio) for component in minor_direction)
    start = finite_number(geometry.get("startParam")) or 0.0
    sweep = normalized_ellipse_sweep(geometry)
    closed = sweep >= math.tau - 1e-9
    segments = _segment_count(max(major_length, major_length * float(ratio)), sweep, tolerance)
    sample_count = segments if closed else segments + 1
    points = []
    for index in range(sample_count):
        parameter = float(start) + sweep * index / segments
        points.append([
            center[0] + major[0] * math.cos(parameter) + minor[0] * math.sin(parameter),
            center[1] + major[1] * math.cos(parameter) + minor[1] * math.sin(parameter),
        ])
    return points, closed
