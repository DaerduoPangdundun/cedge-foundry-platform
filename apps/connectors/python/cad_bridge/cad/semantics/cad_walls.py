from __future__ import annotations

import hashlib
import math
from typing import Any

from cad.core.cad_common import canonical_json, finite_number, normalize_string, row_geometry

WALL_METHOD_VERSION = "parallel-pair-role-layers-v1"
WALL_THICKNESS_MIN_M = 0.08
WALL_THICKNESS_MAX_M = 0.8
WALL_PARALLEL_SIN_THRESHOLD = 0.02  # ~1.15 degrees
WALL_MAX_PAIRS = 4_000_000
MAX_WALL_ROWS = 600


def _segments_from_row(row: dict[str, Any]) -> list[tuple[tuple[float, float], tuple[float, float]]]:
    geometry = row_geometry(row)
    entity_type = str(row.get("entityType") or "")
    segments: list[tuple[tuple[float, float], tuple[float, float]]] = []
    if entity_type == "LINE":
        start, end = geometry.get("start"), geometry.get("end")
        if isinstance(start, (list, tuple)) and isinstance(end, (list, tuple)):
            sx, sy = finite_number(start[0]), finite_number(start[1])
            ex, ey = finite_number(end[0]), finite_number(end[1])
            if None not in (sx, sy, ex, ey):
                segments.append(((float(sx), float(sy)), (float(ex), float(ey))))
        return segments
    raw_points = geometry.get("points") if entity_type == "LWPOLYLINE" else geometry.get("vertices")
    converted: list[tuple[float, float]] = []
    for value in raw_points if isinstance(raw_points, list) else []:
        location = value.get("location") if isinstance(value, dict) and "location" in value else value
        if not isinstance(location, (list, tuple)) or len(location) < 2:
            continue
        px, py = finite_number(location[0]), finite_number(location[1])
        if px is None or py is None:
            continue
        converted.append((float(px), float(py)))
    closed = bool(geometry.get("closed"))
    pairs = list(zip(converted, converted[1:]))
    if closed and len(converted) > 2:
        pairs.append((converted[-1], converted[0]))
    return [(start, end) for start, end in pairs]


def detect_wall_rows(
    entity_rows: list[dict[str, Any]],
    scale_to_meters: float,
    source_sha256: str,
    drawing_id: str,
) -> list[dict[str, Any]]:
    """Detect wall segments as parallel line pairs on wall-role layers.

    Two collinear-offset parallel segments within the thickness band and with a
    substantial overlap along their direction form one wall of that thickness.
    """
    if scale_to_meters is None or scale_to_meters <= 0.0:
        return []
    thickness_min_raw = WALL_THICKNESS_MIN_M / scale_to_meters
    thickness_max_raw = WALL_THICKNESS_MAX_M / scale_to_meters
    segments: list[tuple[dict[str, Any], tuple[float, float], tuple[float, float]]] = []
    for row in entity_rows:
        try:
            pieces = _segments_from_row(row)
        except Exception:
            continue
        for start, end in pieces:
            length = math.hypot(end[0] - start[0], end[1] - start[1])
            if length < max(thickness_min_raw * 3.0, 1e-9):
                continue
            segments.append((row, start, end))
            if len(segments) >= 4000:
                break
        if len(segments) >= 4000:
            break
    walls: list[dict[str, Any]] = []
    pair_budget = WALL_MAX_PAIRS
    count = len(segments)
    for i in range(count):
        _row_i, start_i, end_i = segments[i]
        ux, uy = end_i[0] - start_i[0], end_i[1] - start_i[1]
        len_i = math.hypot(ux, uy)
        if len_i <= 0.0:
            continue
        uxn, uyn = ux / len_i, uy / len_i
        for j in range(i + 1, count):
            if pair_budget <= 0:
                break
            pair_budget -= 1
            _row_j, start_j, end_j = segments[j]
            vx, vy = end_j[0] - start_j[0], end_j[1] - start_j[1]
            len_j = math.hypot(vx, vy)
            if len_j <= 0.0:
                continue
            vxn, vyn = vx / len_j, vy / len_j
            if abs(uxn * vyn - uyn * vxn) > WALL_PARALLEL_SIN_THRESHOLD:
                continue
            offset_x, offset_y = start_j[0] - start_i[0], start_j[1] - start_i[1]
            distance = abs(offset_x * uyn - offset_y * uxn)
            if distance < thickness_min_raw or distance > thickness_max_raw:
                continue
            s_i = start_i[0] * uxn + start_i[1] * uyn
            e_i = end_i[0] * uxn + end_i[1] * uyn
            s_j = start_j[0] * uxn + start_j[1] * uyn
            e_j = end_j[0] * uxn + end_j[1] * uyn
            overlap_start = max(min(s_i, e_i), min(s_j, e_j))
            overlap_end = min(max(s_i, e_i), max(s_j, e_j))
            overlap = overlap_end - overlap_start
            min_length = min(len_i, len_j)
            if overlap < max(min_length * 0.5, distance * 2.0):
                continue
            angle = math.degrees(math.atan2(uyn, uxn)) % 180.0
            mid_along = (overlap_start + overlap_end) / 2.0
            center_x = start_i[0] + offset_x * 0.5 + uxn * (mid_along - s_i)
            center_y = start_i[1] + offset_y * 0.5 + uyn * (mid_along - s_i)
            row_i, row_j = segments[i][0], segments[j][0]
            primary_id = str(row_i.get("entityId") or "")
            secondary_id = str(row_j.get("entityId") or "")
            wall_id = "cad-wall:" + hashlib.sha256(
                f"{source_sha256}:{'|'.join(sorted([primary_id, secondary_id]))}:{round(angle, 3)}:{round(center_x, 3)}:{round(center_y, 3)}".encode("utf-8")
            ).hexdigest()[:32]
            confidence = 0.6 + 0.4 * (overlap / max(min_length, 1e-9))
            evidence = {
                "sourceDrawingSha256": source_sha256,
                "primaryEntityId": primary_id,
                "secondaryEntityId": secondary_id,
                "segmentI": [list(start_i), list(end_i)],
                "segmentJ": [list(start_j), list(end_j)],
                "overlapRaw": round(overlap, 6),
                "distanceRaw": round(distance, 6),
                "methodVersion": WALL_METHOD_VERSION,
            }
            walls.append({
                "wallId": wall_id,
                "drawingId": drawing_id,
                "layer": normalize_string(str(row_i.get("layer") or "0")),
                "primaryEntityId": primary_id,
                "primaryHandle": str(row_i.get("handle") or ""),
                "secondaryEntityId": secondary_id,
                "secondaryHandle": str(row_j.get("handle") or ""),
                "centerX": round(center_x, 6),
                "centerY": round(center_y, 6),
                "angleDeg": round(angle, 4),
                "lengthRaw": round(overlap, 6),
                "thicknessRaw": round(distance, 6),
                "lengthNormalizedM": round(overlap * scale_to_meters, 6),
                "thicknessNormalizedM": round(distance * scale_to_meters, 6),
                "confidence": round(confidence, 4),
                "methodVersion": WALL_METHOD_VERSION,
                "evidenceJson": canonical_json(evidence),
            })
            if len(walls) >= MAX_WALL_ROWS:
                return walls
    walls.sort(key=lambda row: (-row["lengthNormalizedM"], row["wallId"]))
    return walls[:MAX_WALL_ROWS]
