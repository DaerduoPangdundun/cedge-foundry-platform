from __future__ import annotations

import math


Point2D = tuple[float, float]


def proper_segment_intersection(
    left_start: Point2D,
    left_end: Point2D,
    right_start: Point2D,
    right_end: Point2D,
    tolerance: float,
) -> tuple[float, float, float, float] | None:
    left_x, left_y = left_end[0] - left_start[0], left_end[1] - left_start[1]
    right_x, right_y = right_end[0] - right_start[0], right_end[1] - right_start[1]
    left_length = math.hypot(left_x, left_y)
    right_length = math.hypot(right_x, right_y)
    if left_length <= 1e-12 or right_length <= 1e-12:
        return None
    denominator = left_x * right_y - left_y * right_x
    if abs(denominator) <= max(left_length * right_length, 1.0) * 1e-12:
        return None
    offset_x, offset_y = right_start[0] - left_start[0], right_start[1] - left_start[1]
    left_parameter = (offset_x * right_y - offset_y * right_x) / denominator
    right_parameter = (offset_x * left_y - offset_y * left_x) / denominator
    left_margin = min(0.25, tolerance / left_length)
    right_margin = min(0.25, tolerance / right_length)
    if not (left_margin < left_parameter < 1.0 - left_margin):
        return None
    if not (right_margin < right_parameter < 1.0 - right_margin):
        return None
    return (
        left_start[0] + left_parameter * left_x,
        left_start[1] + left_parameter * left_y,
        left_parameter,
        right_parameter,
    )


def collinear_segment_overlap(
    left_start: Point2D,
    left_end: Point2D,
    right_start: Point2D,
    right_end: Point2D,
    tolerance: float,
) -> tuple[Point2D, Point2D, float] | None:
    left_x, left_y = left_end[0] - left_start[0], left_end[1] - left_start[1]
    right_x, right_y = right_end[0] - right_start[0], right_end[1] - right_start[1]
    left_length = math.hypot(left_x, left_y)
    right_length = math.hypot(right_x, right_y)
    if left_length <= 1e-12 or right_length <= 1e-12:
        return None
    cross = left_x * right_y - left_y * right_x
    if abs(cross) > max(left_length * right_length, 1.0) * 1e-12:
        return None
    offset_start = (right_start[0] - left_start[0], right_start[1] - left_start[1])
    offset_end = (right_end[0] - left_start[0], right_end[1] - left_start[1])
    if abs(offset_start[0] * left_y - offset_start[1] * left_x) / left_length > tolerance:
        return None
    if abs(offset_end[0] * left_y - offset_end[1] * left_x) / left_length > tolerance:
        return None
    length_squared = left_x * left_x + left_y * left_y
    right_parameters = sorted((
        (offset_start[0] * left_x + offset_start[1] * left_y) / length_squared,
        (offset_end[0] * left_x + offset_end[1] * left_y) / length_squared,
    ))
    overlap_start = max(0.0, right_parameters[0])
    overlap_end = min(1.0, right_parameters[1])
    overlap_length = (overlap_end - overlap_start) * left_length
    if overlap_length <= tolerance:
        return None
    start = (left_start[0] + overlap_start * left_x, left_start[1] + overlap_start * left_y)
    end = (left_start[0] + overlap_end * left_x, left_start[1] + overlap_end * left_y)
    return start, end, overlap_length
