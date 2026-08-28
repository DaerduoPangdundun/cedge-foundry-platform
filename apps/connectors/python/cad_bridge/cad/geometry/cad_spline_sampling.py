from __future__ import annotations

import bisect
import math
from typing import Any


SPLINE_SAMPLES_PER_SPAN = 12
SPLINE_MIN_SAMPLES = 16
SPLINE_MAX_SAMPLES = 512


def _xy(value: Any) -> tuple[float, float] | None:
    if isinstance(value, dict):
        value = [value.get("x"), value.get("y")]
    if not isinstance(value, (list, tuple)) or len(value) < 2:
        return None
    try:
        point = float(value[0]), float(value[1])
    except (TypeError, ValueError):
        return None
    return point if all(math.isfinite(coordinate) for coordinate in point) else None


def _de_boor_point(
    control_points: list[tuple[float, float]],
    knots: list[float],
    degree: int,
    parameter: float,
    weights: list[float],
) -> list[float] | None:
    last_control_index = len(control_points) - 1
    if parameter >= knots[last_control_index + 1]:
        span = last_control_index
    else:
        span = max(degree, min(last_control_index, bisect.bisect_right(knots, parameter) - 1))
    values = [
        [
            control_points[span - degree + offset][0] * weights[span - degree + offset],
            control_points[span - degree + offset][1] * weights[span - degree + offset],
            weights[span - degree + offset],
        ]
        for offset in range(degree + 1)
    ]
    for level in range(1, degree + 1):
        for offset in range(degree, level - 1, -1):
            knot_index = span - degree + offset
            denominator = knots[knot_index + degree - level + 1] - knots[knot_index]
            alpha = (parameter - knots[knot_index]) / denominator if abs(denominator) > 1e-15 else 0.0
            values[offset] = [
                (1.0 - alpha) * values[offset - 1][axis] + alpha * values[offset][axis]
                for axis in range(3)
            ]
    x_weighted, y_weighted, weight = values[degree]
    if not math.isfinite(weight) or abs(weight) <= 1e-15:
        return None
    point = [x_weighted / weight, y_weighted / weight]
    return point if all(math.isfinite(coordinate) for coordinate in point) else None


def sample_bspline(
    control_points: list[Any],
    knots: list[Any],
    degree: int,
    weights: list[Any] | None = None,
) -> list[list[float]]:
    points = [point for value in control_points if (point := _xy(value)) is not None]
    try:
        knot_values = [float(value) for value in knots]
    except (TypeError, ValueError):
        return []
    if degree < 1 or len(points) < degree + 1 or len(knot_values) != len(points) + degree + 1:
        return []
    if any(not math.isfinite(value) for value in knot_values) or any(
        left > right for left, right in zip(knot_values, knot_values[1:])
    ):
        return []
    if weights and len(weights) == len(points):
        try:
            weight_values = [float(value) for value in weights]
        except (TypeError, ValueError):
            return []
        if any(not math.isfinite(value) or value <= 0 for value in weight_values):
            return []
    else:
        weight_values = [1.0] * len(points)
    start = knot_values[degree]
    end = knot_values[-degree - 1]
    if not math.isfinite(start) or not math.isfinite(end) or end <= start:
        return []
    non_empty_spans = sum(
        1
        for index in range(degree, len(points))
        if knot_values[index + 1] > knot_values[index]
    )
    sample_count = min(
        SPLINE_MAX_SAMPLES,
        max(SPLINE_MIN_SAMPLES, non_empty_spans * SPLINE_SAMPLES_PER_SPAN),
    )
    result = []
    for index in range(sample_count + 1):
        parameter = end if index == sample_count else start + (end - start) * index / sample_count
        point = _de_boor_point(points, knot_values, degree, parameter, weight_values)
        if point is not None and (not result or point != result[-1]):
            result.append(point)
    return result


def sample_fit_spline(fit_points: list[Any], *, closed: bool = False) -> list[list[float]]:
    points = [point for value in fit_points if (point := _xy(value)) is not None]
    if len(points) < 2:
        return []
    if closed:
        segment_indexes = range(len(points))
    else:
        segment_indexes = range(len(points) - 1)
    result: list[list[float]] = []
    for index in segment_indexes:
        p0 = points[index - 1] if index > 0 else (points[-1] if closed else points[index])
        p1 = points[index]
        p2 = points[(index + 1) % len(points)]
        p3 = points[(index + 2) % len(points)] if closed or index + 2 < len(points) else p2
        for step in range(SPLINE_SAMPLES_PER_SPAN + 1):
            if result and step == 0:
                continue
            t = step / SPLINE_SAMPLES_PER_SPAN
            t2, t3 = t * t, t * t * t
            point = [
                0.5 * (
                    2.0 * p1[axis]
                    + (-p0[axis] + p2[axis]) * t
                    + (2.0 * p0[axis] - 5.0 * p1[axis] + 4.0 * p2[axis] - p3[axis]) * t2
                    + (-p0[axis] + 3.0 * p1[axis] - 3.0 * p2[axis] + p3[axis]) * t3
                )
                for axis in range(2)
            ]
            if all(math.isfinite(coordinate) for coordinate in point):
                result.append(point)
    return result
