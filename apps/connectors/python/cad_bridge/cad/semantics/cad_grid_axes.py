from __future__ import annotations

import hashlib
import math
from typing import Any

from cad.core.cad_common import canonical_json, finite_number, normalize_string, row_geometry

GRID_AXIS_METHOD_VERSION = "axis-role-lines-and-bubbles-v1"
GRID_MIN_LENGTH_FACTOR = 3.0
GRID_PARALLEL_SIN_THRESHOLD = 0.02
MAX_GRID_ROWS = 200


def _segments(row: dict[str, Any]) -> list[tuple[tuple[float, float], tuple[float, float]]]:
    try:
        geometry = row_geometry(row)
    except Exception:
        return []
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
    pairs = list(zip(converted, converted[1:]))
    if bool(geometry.get("closed")) and len(converted) > 2:
        pairs.append((converted[-1], converted[0]))
    return [(start, end) for start, end in pairs]


def _orientation(angle_deg: float) -> str | None:
    if abs(math.sin(math.radians(angle_deg))) <= GRID_PARALLEL_SIN_THRESHOLD:
        return "horizontal"
    if abs(math.cos(math.radians(angle_deg))) <= GRID_PARALLEL_SIN_THRESHOLD:
        return "vertical"
    return None


def detect_grid_axes(
    entity_rows: list[dict[str, Any]],
    axis_label_texts: list[dict[str, Any]],
    tolerance: float,
    source_sha256: str,
    drawing_id: str,
) -> list[dict[str, Any]]:
    """Detect structural grid axes: parallel axis-layer lines plus their bubbles.

    Horizontal/vertical lines on axis-grid layers are clustered by perpendicular
    position; each cluster becomes one axis. Axis-label texts (single letters,
    digits, or circled numbers produced by the text-role classifier) are then
    assigned to the nearest unclaimed cluster endpoint.
    """
    if tolerance is None or tolerance <= 0.0:
        return []
    min_length = tolerance * GRID_MIN_LENGTH_FACTOR
    clusters: dict[str, list[dict[str, Any]]] = {"horizontal": [], "vertical": []}
    for row in entity_rows:
        for start, end in _segments(row):
            length = math.hypot(end[0] - start[0], end[1] - start[1])
            if length < min_length:
                continue
            angle = math.degrees(math.atan2(end[1] - start[1], end[0] - start[0])) % 180.0
            orientation = _orientation(angle)
            if orientation is None:
                continue
            position = (start[1] + end[1]) / 2.0 if orientation == "horizontal" else (start[0] + end[0]) / 2.0
            along_low = min(start[0], end[0]) if orientation == "horizontal" else min(start[1], end[1])
            along_high = max(start[0], end[0]) if orientation == "horizontal" else max(start[1], end[1])
            clusters[orientation].append({
                "row": row,
                "position": position,
                "alongLow": along_low,
                "alongHigh": along_high,
                "length": length,
            })

    grouped_axes: list[dict[str, Any]] = []
    for orientation in ("horizontal", "vertical"):
        members = sorted(clusters[orientation], key=lambda item: item["position"])
        bucket: list[dict[str, Any]] = []
        bucket_position: float | None = None
        for member in members:
            if bucket_position is None or abs(member["position"] - bucket_position) <= tolerance:
                bucket.append(member)
                bucket_position = (
                    sum(item["position"] for item in bucket) / len(bucket)
                    if bucket_position is None
                    else bucket_position
                )
                continue
            grouped_axes.append(_merge_bucket(orientation, bucket))
            bucket = [member]
            bucket_position = member["position"]
        if bucket:
            grouped_axes.append(_merge_bucket(orientation, bucket))

    labels: list[dict[str, Any]] = []
    for text_row in axis_label_texts:
        x = finite_number(text_row.get("insertX"))
        y = finite_number(text_row.get("insertY"))
        label = normalize_string(str(text_row.get("plainText") or ""))
        height = finite_number(text_row.get("height")) or 0.0
        if x is None or y is None or not label:
            continue
        labels.append({"x": x, "y": y, "label": label, "height": height})

    bubble_radius = tolerance * 4.0
    claimed_labels: set[int] = set()
    axes_out: list[dict[str, Any]] = []
    for axis in sorted(grouped_axes, key=lambda item: (item["orientation"], -item["length"])):
        endpoints: list[tuple[float, float]] = axis["endpoints"]
        best_label: dict[str, Any] | None = None
        best_distance = bubble_radius
        best_endpoint_index = -1
        for label_index, label_item in enumerate(labels):
            if label_index in claimed_labels:
                continue
            for endpoint_index, (ex, ey) in enumerate(endpoints):
                distance = math.hypot(label_item["x"] - ex, label_item["y"] - ey)
                if distance < best_distance:
                    best_distance = distance
                    best_label = label_item
                    best_endpoint_index = label_index
        if best_label is not None and best_endpoint_index >= 0:
            claimed_labels.add(best_endpoint_index)
        representative: dict[str, Any] = axis["representative"]
        axis_id = "cad-axis:" + hashlib.sha256(
            f"{source_sha256}:{axis['orientation']}:{round(axis['position'], 3)}:{round(axis['alongMin'], 3)}:{round(axis['alongMax'], 3)}".encode("utf-8")
        ).hexdigest()[:32]
        evidence = {
            "sourceDrawingSha256": source_sha256,
            "memberCount": axis["memberCount"],
            "memberEntityIds": axis["memberEntityIds"],
            "endpoints": [[point[0], point[1]] for point in endpoints],
            "bubbleRadius": round(bubble_radius, 6),
            "labelEntityId": best_label.get("entityId") if best_label else None,
            "methodVersion": GRID_AXIS_METHOD_VERSION,
        }
        axes_out.append({
            "axisId": axis_id,
            "drawingId": drawing_id,
            "orientation": axis["orientation"],
            "label": best_label["label"] if best_label else "",
            "positionRaw": round(axis["position"], 6),
            "minAlongRaw": round(axis["alongMin"], 6),
            "maxAlongRaw": round(axis["alongMax"], 6),
            "spanRaw": round(axis["alongMax"] - axis["alongMin"], 6),
            "memberCount": axis["memberCount"],
            "entityId": str(representative.get("entityId") or ""),
            "handle": str(representative.get("handle") or ""),
            "layer": normalize_string(str(representative.get("layer") or "0")),
            "labelText": best_label["label"] if best_label else "",
            "methodVersion": GRID_AXIS_METHOD_VERSION,
            "evidenceJson": canonical_json(evidence),
        })
        if len(axes_out) >= MAX_GRID_ROWS:
            break
    axes_out.sort(key=lambda row: (row["orientation"], row["positionRaw"]))
    return axes_out


def _merge_bucket(orientation: str, bucket: list[dict[str, Any]]) -> dict[str, Any]:
    representative = max(bucket, key=lambda item: item["length"])
    along_min = min(item["alongLow"] for item in bucket)
    along_max = max(item["alongHigh"] for item in bucket)
    position = sum(item["position"] for item in bucket) / len(bucket)
    if orientation == "horizontal":
        endpoints = [(along_min, position), (along_max, position)]
    else:
        endpoints = [(position, along_min), (position, along_max)]
    return {
        "orientation": orientation,
        "position": position,
        "alongMin": along_min,
        "alongMax": along_max,
        "length": representative["length"],
        "memberCount": len(bucket),
        "representative": representative["row"],
        "endpoints": endpoints,
        "memberEntityIds": [str(item["row"].get("entityId") or "") for item in bucket][:20],
    }
