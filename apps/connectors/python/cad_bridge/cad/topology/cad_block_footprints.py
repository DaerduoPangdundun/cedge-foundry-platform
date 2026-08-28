from __future__ import annotations

import math
from typing import Any, Iterable

from cad.core.cad_common import finite_number


Point2D = tuple[float, float]
Bounds2D = tuple[float, float, float, float]


def path_definition_bounds(records: Iterable[dict[str, Any]]) -> Bounds2D | None:
    """Return exact XY bounds for the supported straight/circular path geometry."""
    points: list[Point2D] = []
    for record in records:
        for start, end in record.get("segments", []):
            points.extend((start, end))
        for curve in record.get("curves", []):
            center = curve.get("center")
            radius = finite_number(curve.get("radius"))
            if not isinstance(center, tuple) or len(center) != 2 or radius is None or radius <= 0:
                continue
            if curve.get("kind") == "circle":
                points.extend((
                    (center[0] - radius, center[1] - radius),
                    (center[0] + radius, center[1] + radius),
                ))
                continue
            start_angle = finite_number(curve.get("startAngle"))
            end_angle = finite_number(curve.get("endAngle"))
            if start_angle is None or end_angle is None:
                continue
            sweep = (end_angle - start_angle) % 360.0
            if sweep <= 1e-12:
                continue
            candidate_angles = [start_angle, end_angle]
            for cardinal_angle in (0.0, 90.0, 180.0, 270.0):
                if (cardinal_angle - start_angle) % 360.0 <= sweep + 1e-12:
                    candidate_angles.append(cardinal_angle)
            points.extend(
                (
                    center[0] + radius * math.cos(math.radians(angle)),
                    center[1] + radius * math.sin(math.radians(angle)),
                )
                for angle in candidate_angles
            )
    if not points:
        return None
    return (
        min(point[0] for point in points),
        min(point[1] for point in points),
        max(point[0] for point in points),
        max(point[1] for point in points),
    )


def transformed_definition_footprint(
    bounds: Bounds2D,
    base_point: Point2D,
    insert_point: Point2D,
    scale: Point2D,
    rotation_degrees: float,
    minimum_span: float,
) -> tuple[Point2D, Point2D, Point2D, Point2D] | None:
    min_x, min_y, max_x, max_y = bounds
    if max_x - min_x <= minimum_span or max_y - min_y <= minimum_span:
        return None
    scale_x, scale_y = scale
    if abs(scale_x) <= 1e-12 or abs(scale_y) <= 1e-12:
        return None
    angle = math.radians(rotation_degrees)
    cosine, sine = math.cos(angle), math.sin(angle)

    def transform(point: Point2D) -> Point2D:
        local_x = (point[0] - base_point[0]) * scale_x
        local_y = (point[1] - base_point[1]) * scale_y
        return (
            insert_point[0] + local_x * cosine - local_y * sine,
            insert_point[1] + local_x * sine + local_y * cosine,
        )

    return tuple(transform(point) for point in (
        (min_x, min_y),
        (max_x, min_y),
        (max_x, max_y),
        (min_x, max_y),
    ))  # type: ignore[return-value]


def footprint_bounds(footprint: tuple[Point2D, ...]) -> Bounds2D:
    return (
        min(point[0] for point in footprint),
        min(point[1] for point in footprint),
        max(point[0] for point in footprint),
        max(point[1] for point in footprint),
    )


def segment_contacts_footprint(
    start: Point2D,
    end: Point2D,
    footprint: tuple[Point2D, Point2D, Point2D, Point2D],
    tolerance: float,
) -> bool:
    if _point_in_convex_polygon(start, footprint, tolerance) or _point_in_convex_polygon(end, footprint, tolerance):
        return True
    return any(
        _segments_intersect_inclusive(start, end, edge_start, edge_end, tolerance)
        for edge_start, edge_end in zip(footprint, footprint[1:] + footprint[:1])
    )


def _point_in_convex_polygon(point: Point2D, polygon: tuple[Point2D, ...], tolerance: float) -> bool:
    signs: set[int] = set()
    for start, end in zip(polygon, polygon[1:] + polygon[:1]):
        edge_x, edge_y = end[0] - start[0], end[1] - start[1]
        cross = edge_x * (point[1] - start[1]) - edge_y * (point[0] - start[0])
        threshold = tolerance * max(math.hypot(edge_x, edge_y), 1.0)
        if cross > threshold:
            signs.add(1)
        elif cross < -threshold:
            signs.add(-1)
        if len(signs) > 1:
            return False
    return True


def _segments_intersect_inclusive(
    left_start: Point2D,
    left_end: Point2D,
    right_start: Point2D,
    right_end: Point2D,
    tolerance: float,
) -> bool:
    def orientation(start: Point2D, end: Point2D, point: Point2D) -> float:
        return (end[0] - start[0]) * (point[1] - start[1]) - (end[1] - start[1]) * (point[0] - start[0])

    def on_segment(start: Point2D, end: Point2D, point: Point2D) -> bool:
        length = math.dist(start, end)
        if length <= 1e-12:
            return math.dist(start, point) <= tolerance
        if abs(orientation(start, end, point)) > tolerance * max(length, 1.0):
            return False
        return (
            min(start[0], end[0]) - tolerance <= point[0] <= max(start[0], end[0]) + tolerance
            and min(start[1], end[1]) - tolerance <= point[1] <= max(start[1], end[1]) + tolerance
        )

    left_a = orientation(left_start, left_end, right_start)
    left_b = orientation(left_start, left_end, right_end)
    right_a = orientation(right_start, right_end, left_start)
    right_b = orientation(right_start, right_end, left_end)
    if (left_a > 0 > left_b or left_b > 0 > left_a) and (right_a > 0 > right_b or right_b > 0 > right_a):
        return True
    return (
        on_segment(left_start, left_end, right_start)
        or on_segment(left_start, left_end, right_end)
        or on_segment(right_start, right_end, left_start)
        or on_segment(right_start, right_end, left_end)
    )
