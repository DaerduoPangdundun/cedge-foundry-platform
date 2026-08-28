from __future__ import annotations

import math
from typing import Any

from cad.core.cad_common import finite_number, scalar


def point(value: Any) -> list[float] | None:
    if value is None:
        return None
    converted = scalar(value)
    if isinstance(converted, list) and len(converted) >= 2:
        return [
            float(converted[0]),
            float(converted[1]),
            float(converted[2] if len(converted) > 2 else 0.0),
        ]
    return None


def bulge_segment_length(start: list[float], end: list[float], bulge: float) -> float:
    chord = math.hypot(end[0] - start[0], end[1] - start[1])
    if chord == 0.0 or abs(bulge) < 1e-12:
        return chord
    theta = 4.0 * math.atan(abs(bulge))
    denominator = 2.0 * math.sin(theta / 2.0)
    return chord if abs(denominator) < 1e-12 else chord * theta / denominator


def polygon_signed_area(points: list[tuple[float, float]]) -> float:
    if len(points) < 3:
        return 0.0
    return sum(
        points[index][0] * points[(index + 1) % len(points)][1]
        - points[(index + 1) % len(points)][0] * points[index][1]
        for index in range(len(points))
    ) / 2.0


def bulge_segment_signed_area(
    start_xy: tuple[float, float],
    end_xy: tuple[float, float],
    bulge: float,
) -> float:
    chord = math.hypot(end_xy[0] - start_xy[0], end_xy[1] - start_xy[1])
    if chord == 0.0 or abs(bulge) < 1e-12:
        return 0.0
    theta = abs(4.0 * math.atan(bulge))
    sin_half = math.sin(theta / 2.0)
    if abs(sin_half) < 1e-12:
        return 0.0
    radius = chord / (2.0 * sin_half)
    segment = 0.5 * radius * radius * (theta - math.sin(theta))
    return math.copysign(segment, bulge)


def polyline_triplets(
    geometry: dict[str, Any],
    *,
    from_vertices: bool,
) -> list[tuple[float, float, float]]:
    triplets: list[tuple[float, float, float]] = []
    raw = geometry.get("vertices" if from_vertices else "points")
    for value in raw if isinstance(raw, list) else []:
        if from_vertices:
            location = value.get("location") if isinstance(value, dict) else None
            if not isinstance(location, (list, tuple)) or len(location) < 2:
                continue
            x, y = finite_number(location[0]), finite_number(location[1])
        elif isinstance(value, dict):
            x, y = finite_number(value.get("x")), finite_number(value.get("y"))
        else:
            continue
        bulge = finite_number(value.get("bulge", 0.0)) if isinstance(value, dict) else None
        if x is None or y is None:
            continue
        triplets.append((x, y, bulge or 0.0))
    return triplets


def segment_chain_length(
    triplets: list[tuple[float, float, float]],
    closed: bool,
) -> float | None:
    if len(triplets) < 2:
        return None
    pairs = list(zip(triplets, triplets[1:]))
    if closed and len(triplets) > 2:
        pairs.append((triplets[-1], triplets[0]))
    return sum(
        bulge_segment_length(
            [start[0], start[1]],
            [end[0], end[1]],
            start[2],
        )
        for start, end in pairs
    )


def closed_outline_area(triplets: list[tuple[float, float, float]]) -> float | None:
    points = [(x, y) for x, y, _bulge in triplets]
    if len(points) < 3:
        return None
    signed = polygon_signed_area(points)
    pairs = list(zip(triplets, triplets[1:]))
    if len(triplets) > 2:
        pairs.append((triplets[-1], triplets[0]))
    for start, end in pairs:
        signed += bulge_segment_signed_area(
            (start[0], start[1]),
            (end[0], end[1]),
            start[2],
        )
    return abs(signed)


def ellipse_axis_lengths(geometry: dict[str, Any]) -> tuple[float, float] | None:
    major = point(geometry.get("majorAxis"))
    ratio = finite_number(geometry.get("ratio"))
    if major is None or ratio is None or ratio <= 0.0:
        return None
    major_length = math.hypot(major[0], major[1])
    if major_length <= 0.0:
        return None
    return major_length, major_length * ratio


def normalized_ellipse_sweep(geometry: dict[str, Any]) -> float:
    start_param = finite_number(geometry.get("startParam")) or 0.0
    end_param = finite_number(geometry.get("endParam"))
    if end_param is None:
        return math.tau
    sweep = math.fmod(end_param - start_param, math.tau)
    if sweep <= 1e-9:
        sweep += math.tau
    return min(sweep, math.tau)


def ellipse_perimeter(a: float, b: float, sweep: float) -> float:
    if sweep >= math.tau - 1e-9:
        return math.pi * (
            3.0 * (a + b)
            - math.sqrt((3.0 * a + b) * (a + 3.0 * b))
        )
    steps = 128

    def speed(parameter: float) -> float:
        return math.sqrt(
            (a * math.sin(parameter)) ** 2
            + (b * math.cos(parameter)) ** 2
        )

    interval = sweep / steps
    total = speed(0.0) + speed(sweep)
    for index in range(1, steps):
        total += (4.0 if index % 2 else 2.0) * speed(index * interval)
    return total * interval / 3.0
