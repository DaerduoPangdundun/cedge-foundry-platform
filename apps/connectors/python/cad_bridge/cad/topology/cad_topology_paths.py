from __future__ import annotations

import math
from typing import Any

from cad.core.cad_common import finite_number, point_segment_projection, row_geometry
from cad.geometry.cad_planar_geometry import polyline_triplets
from cad.geometry.cad_curve_geometry import bulge_arc_curve


TOPOLOGY_SEGMENT_GRID_MAX_SAMPLES = 2048

Point2d = tuple[float, float]
SegmentValue = tuple[int, Point2d, Point2d, float]


def topology_point(value: Any) -> Point2d | None:
    if isinstance(value, dict) and "location" in value:
        value = value.get("location")
    if isinstance(value, dict) and "x" in value and "y" in value:
        value = [value.get("x"), value.get("y")]
    if not isinstance(value, (list, tuple)) or len(value) < 2:
        return None
    x, y = finite_number(value[0]), finite_number(value[1])
    return (x, y) if x is not None and y is not None else None


def topology_path_record(row: dict[str, Any]) -> dict[str, Any] | None:
    entity_type = str(row.get("entityType") or "")
    if entity_type not in {"LINE", "LWPOLYLINE", "POLYLINE", "ARC", "CIRCLE"}:
        return None
    geometry = row_geometry(row)
    endpoints: list[Point2d] = []
    segments: list[tuple[Point2d, Point2d]] = []
    curves: list[dict[str, Any]] = []
    closed = False
    if entity_type == "LINE":
        start, end = topology_point(geometry.get("start")), topology_point(geometry.get("end"))
        if start is None or end is None or math.dist(start, end) <= 1e-12:
            return None
        endpoints = [start, end]
        segments = [(start, end)]
    elif entity_type in {"LWPOLYLINE", "POLYLINE"}:
        triplets = polyline_triplets(geometry, from_vertices=entity_type == "POLYLINE")
        if len(triplets) < 2:
            return None
        closed = bool(geometry.get("closed"))
        points = [(x, y) for x, y, _bulge in triplets]
        endpoints = [] if closed else [points[0], points[-1]]
        pairs = list(zip(triplets, triplets[1:]))
        if closed and len(triplets) > 2:
            pairs.append((triplets[-1], triplets[0]))
        for start, end in pairs:
            start_point, end_point = (start[0], start[1]), (end[0], end[1])
            curve = bulge_arc_curve(start_point, end_point, start[2])
            if curve is None:
                if math.dist(start_point, end_point) > 1e-12:
                    segments.append((start_point, end_point))
            else:
                curves.append(curve)
    elif entity_type == "ARC":
        center = topology_point(geometry.get("center"))
        radius = finite_number(geometry.get("radius"))
        start_angle = finite_number(geometry.get("startAngle"))
        end_angle = finite_number(geometry.get("endAngle"))
        if center is None or radius is None or radius <= 0 or start_angle is None or end_angle is None:
            return None
        endpoints = [
            (
                center[0] + radius * math.cos(math.radians(start_angle)),
                center[1] + radius * math.sin(math.radians(start_angle)),
            ),
            (
                center[0] + radius * math.cos(math.radians(end_angle)),
                center[1] + radius * math.sin(math.radians(end_angle)),
            ),
        ]
        curves = [{
            "kind": "arc",
            "center": center,
            "radius": radius,
            "startAngle": start_angle,
            "endAngle": end_angle,
        }]
    else:
        center = topology_point(geometry.get("center"))
        radius = finite_number(geometry.get("radius"))
        if center is None or radius is None or radius <= 0:
            return None
        closed = True
        curves = [{"kind": "circle", "center": center, "radius": radius}]

    length = finite_number(row.get("length"))
    if length is None and entity_type in {"LWPOLYLINE", "POLYLINE"}:
        length = sum(math.dist(start, end) for start, end in segments)
    return {
        "row": row,
        "endpoints": endpoints,
        "segments": segments,
        "curves": curves,
        "closed": closed,
        "length": length,
    }


def topology_connection_tolerance(records: list[dict[str, Any]]) -> float:
    points = [point_value for record in records for point_value in record["endpoints"]]
    positive_lengths = sorted(
        value
        for value in (finite_number(record.get("length")) for record in records)
        if value is not None and value > 0
    )
    median_length = positive_lengths[len(positive_lengths) // 2] if positive_lengths else 1.0
    if points:
        min_x, max_x = min(point[0] for point in points), max(point[0] for point in points)
        min_y, max_y = min(point[1] for point in points), max(point[1] for point in points)
        drawing_span = max(max_x - min_x, max_y - min_y)
    else:
        drawing_span = median_length
    calibrated = max(drawing_span * 1e-7, median_length * 1e-4, 1e-6)
    return min(calibrated, max(median_length * 0.01, 1e-6))


def point_to_segment_projection(
    point_value: Point2d,
    start: Point2d,
    end: Point2d,
) -> Point2d | None:
    projection = point_segment_projection(
        point_value[0],
        point_value[1],
        start[0],
        start[1],
        end[0],
        end[1],
    )
    return (projection[0], projection[1]) if projection is not None else None


def topology_segment_spatial_index(
    records: list[dict[str, Any]],
    tolerance: float,
) -> tuple[dict[tuple[int, int], list[int]], list[SegmentValue], float]:
    segment_values: list[SegmentValue] = []
    for entity_index, record in enumerate(records):
        for start, end in record["segments"]:
            length = math.dist(start, end)
            if length > 1e-12:
                segment_values.append((entity_index, start, end, length))
    lengths = sorted(segment[3] for segment in segment_values)
    median_length = lengths[len(lengths) // 2] if lengths else 1.0
    cell_size = max(median_length, tolerance * 16.0, 1e-6)
    grid: dict[tuple[int, int], list[int]] = {}
    for segment_index, (_entity_index, start, end, length) in enumerate(segment_values):
        steps = max(
            1,
            min(
                TOPOLOGY_SEGMENT_GRID_MAX_SAMPLES,
                math.ceil(length / max(cell_size * 0.5, 1e-9)),
            ),
        )
        occupied_cells: set[tuple[int, int]] = set()
        for step in range(steps + 1):
            parameter = step / steps
            x = start[0] + (end[0] - start[0]) * parameter
            y = start[1] + (end[1] - start[1]) * parameter
            cell_x, cell_y = math.floor(x / cell_size), math.floor(y / cell_size)
            for delta_x in (-1, 0, 1):
                for delta_y in (-1, 0, 1):
                    occupied_cells.add((cell_x + delta_x, cell_y + delta_y))
        for cell in occupied_cells:
            grid.setdefault(cell, []).append(segment_index)
    return grid, segment_values, cell_size
