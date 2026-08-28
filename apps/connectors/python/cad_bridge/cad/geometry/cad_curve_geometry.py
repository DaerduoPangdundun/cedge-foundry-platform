from __future__ import annotations

import math
from typing import Any


Point2D = tuple[float, float]


def bulge_arc_curve(start: Point2D, end: Point2D, bulge: float) -> dict[str, Any] | None:
    """Convert an AutoCAD bulge segment to the undirected CCW arc used by topology."""
    chord_x, chord_y = end[0] - start[0], end[1] - start[1]
    chord_length = math.hypot(chord_x, chord_y)
    if chord_length <= 1e-12 or abs(bulge) <= 1e-12:
        return None
    radius = chord_length * (1.0 + bulge * bulge) / (4.0 * abs(bulge))
    midpoint = ((start[0] + end[0]) / 2.0, (start[1] + end[1]) / 2.0)
    center_offset = chord_length * (1.0 - bulge * bulge) / (4.0 * bulge)
    left_normal = (-chord_y / chord_length, chord_x / chord_length)
    center = (
        midpoint[0] + left_normal[0] * center_offset,
        midpoint[1] + left_normal[1] * center_offset,
    )
    start_angle = math.degrees(math.atan2(start[1] - center[1], start[0] - center[0])) % 360.0
    end_angle = math.degrees(math.atan2(end[1] - center[1], end[0] - center[0])) % 360.0
    if bulge < 0.0:
        start_angle, end_angle = end_angle, start_angle
    sweep = (end_angle - start_angle) % 360.0
    if sweep <= 1e-12:
        return None
    return {
        "kind": "arc",
        "sourceKind": "polyline_bulge",
        "center": center,
        "radius": radius,
        "startAngle": start_angle,
        "endAngle": end_angle,
        "sweepAngle": sweep,
    }


def segment_curve_intersections(
    start: Point2D,
    end: Point2D,
    curve: dict[str, Any],
    tolerance: float,
) -> list[Point2D]:
    center = curve.get("center")
    radius = curve.get("radius")
    if not isinstance(center, tuple) or len(center) != 2 or not isinstance(radius, (int, float)) or radius <= 0:
        return []
    delta_x, delta_y = end[0] - start[0], end[1] - start[1]
    segment_length = math.hypot(delta_x, delta_y)
    if segment_length <= 1e-12:
        return []
    relative_x, relative_y = start[0] - center[0], start[1] - center[1]
    coefficient_a = delta_x * delta_x + delta_y * delta_y
    coefficient_b = 2.0 * (relative_x * delta_x + relative_y * delta_y)
    coefficient_c = relative_x * relative_x + relative_y * relative_y - float(radius) ** 2
    discriminant = coefficient_b * coefficient_b - 4.0 * coefficient_a * coefficient_c
    numeric_epsilon = max(coefficient_a * float(radius) ** 2, 1.0) * 1e-12
    if discriminant < -numeric_epsilon:
        return []
    root = math.sqrt(max(0.0, discriminant))
    parameters = [(-coefficient_b - root) / (2.0 * coefficient_a)]
    if root > 1e-12:
        parameters.append((-coefficient_b + root) / (2.0 * coefficient_a))
    segment_margin = min(0.25, tolerance / segment_length)
    points: list[Point2D] = []
    for parameter in parameters:
        if not (segment_margin < parameter < 1.0 - segment_margin):
            continue
        point = (start[0] + parameter * delta_x, start[1] + parameter * delta_y)
        if curve.get("kind") == "arc" and not point_on_arc_interior(point, curve, tolerance):
            continue
        if not any(math.dist(point, existing) <= max(tolerance, 1e-9) for existing in points):
            points.append(point)
    return points


def curve_curve_intersections(
    left: dict[str, Any],
    right: dict[str, Any],
    tolerance: float,
) -> list[Point2D]:
    left_center, right_center = left.get("center"), right.get("center")
    left_radius, right_radius = left.get("radius"), right.get("radius")
    if (
        not isinstance(left_center, tuple)
        or not isinstance(right_center, tuple)
        or len(left_center) != 2
        or len(right_center) != 2
        or not isinstance(left_radius, (int, float))
        or not isinstance(right_radius, (int, float))
        or left_radius <= 0
        or right_radius <= 0
    ):
        return []
    delta_x, delta_y = right_center[0] - left_center[0], right_center[1] - left_center[1]
    center_distance = math.hypot(delta_x, delta_y)
    if center_distance <= tolerance:
        # Coincident curves have an interval overlap, not a bounded point candidate.
        return []
    if center_distance > float(left_radius) + float(right_radius) + tolerance:
        return []
    if center_distance < abs(float(left_radius) - float(right_radius)) - tolerance:
        return []
    along = (
        float(left_radius) ** 2 - float(right_radius) ** 2 + center_distance ** 2
    ) / (2.0 * center_distance)
    height_squared = float(left_radius) ** 2 - along ** 2
    numeric_epsilon = max(float(left_radius) ** 2, float(right_radius) ** 2, 1.0) * 1e-12
    if height_squared < -numeric_epsilon:
        return []
    height = math.sqrt(max(0.0, height_squared))
    base = (
        left_center[0] + along * delta_x / center_distance,
        left_center[1] + along * delta_y / center_distance,
    )
    perpendicular = (-delta_y / center_distance, delta_x / center_distance)
    points = [(base[0] + height * perpendicular[0], base[1] + height * perpendicular[1])]
    if height > 1e-12:
        points.append((base[0] - height * perpendicular[0], base[1] - height * perpendicular[1]))
    result: list[Point2D] = []
    for point in points:
        if left.get("kind") == "arc" and not point_on_arc_interior(point, left, tolerance):
            continue
        if right.get("kind") == "arc" and not point_on_arc_interior(point, right, tolerance):
            continue
        if not any(math.dist(point, existing) <= max(tolerance, 1e-9) for existing in result):
            result.append(point)
    return result


def point_on_arc_interior(point: Point2D, curve: dict[str, Any], tolerance: float) -> bool:
    center = curve.get("center")
    radius = curve.get("radius")
    start_angle = curve.get("startAngle")
    end_angle = curve.get("endAngle")
    if (
        not isinstance(center, tuple)
        or not isinstance(radius, (int, float))
        or not isinstance(start_angle, (int, float))
        or not isinstance(end_angle, (int, float))
    ):
        return False
    sweep = (float(end_angle) - float(start_angle)) % 360.0
    if sweep <= 1e-12:
        return False
    point_angle = math.degrees(math.atan2(point[1] - center[1], point[0] - center[0])) % 360.0
    delta = (point_angle - float(start_angle)) % 360.0
    arc_length = math.radians(sweep) * float(radius)
    margin = min(0.25, tolerance / max(arc_length, 1e-12))
    normalized = delta / sweep
    return margin < normalized < 1.0 - margin


def curve_sample_points(curve: dict[str, Any], cell_size: float, maximum_samples: int) -> tuple[list[Point2D], bool]:
    center = curve.get("center")
    radius = curve.get("radius")
    if not isinstance(center, tuple) or not isinstance(radius, (int, float)) or radius <= 0:
        return [], False
    if curve.get("kind") == "arc":
        start_angle = float(curve.get("startAngle") or 0.0)
        sweep = (float(curve.get("endAngle") or 0.0) - start_angle) % 360.0
        if sweep <= 1e-12:
            return [], False
    else:
        start_angle = 0.0
        sweep = 360.0
    arc_length = math.radians(sweep) * float(radius)
    desired_steps = max(8, math.ceil(arc_length / max(cell_size * 0.5, 1e-9)))
    steps = min(maximum_samples, desired_steps)
    points = [
        (
            center[0] + float(radius) * math.cos(math.radians(start_angle + sweep * index / steps)),
            center[1] + float(radius) * math.sin(math.radians(start_angle + sweep * index / steps)),
        )
        for index in range(steps + 1)
    ]
    return points, desired_steps > maximum_samples
