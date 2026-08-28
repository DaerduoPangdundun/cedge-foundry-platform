from __future__ import annotations

from typing import Any

from cad.scene.cad_scene_normalization import xy


def scene_record_bounds(
    record_kind: str,
    scene_geometry: dict[str, Any],
) -> tuple[float | None, float | None, float | None, float | None]:
    xs: list[float] = []
    ys: list[float] = []
    if record_kind in {"segments", "polyline"}:
        for point_item in scene_geometry.get("points") or []:
            resolved = xy(point_item)
            if resolved is not None:
                xs.append(resolved[0])
                ys.append(resolved[1])
    elif record_kind == "hatch":
        for path in scene_geometry.get("paths") or []:
            if not isinstance(path, dict):
                continue
            for point_item in path.get("points") or []:
                resolved = xy(point_item)
                if resolved is not None:
                    xs.append(resolved[0])
                    ys.append(resolved[1])
    elif record_kind in {"circle", "arc"}:
        center_x = scene_geometry.get("cx")
        center_y = scene_geometry.get("cy")
        radius = scene_geometry.get("r")
        if all(isinstance(value, (int, float)) for value in (center_x, center_y, radius)):
            cx, cy, radius_value = float(center_x), float(center_y), abs(float(radius))
            xs.extend([cx - radius_value, cx + radius_value])
            ys.extend([cy - radius_value, cy + radius_value])
    elif record_kind in {"point", "text"}:
        xs.append(float(scene_geometry.get("x") or 0.0))
        ys.append(float(scene_geometry.get("y") or 0.0))
    elif record_kind == "insert":
        base_x = float(scene_geometry.get("x") or 0.0)
        base_y = float(scene_geometry.get("y") or 0.0)
        xs.append(base_x)
        ys.append(base_y)
        row_count = max(int(scene_geometry.get("rowCount") or 1), 1)
        column_count = max(int(scene_geometry.get("columnCount") or 1), 1)
        row_spacing = float(scene_geometry.get("rowSpacing") or 0.0)
        column_spacing = float(scene_geometry.get("columnSpacing") or 0.0)
        if row_count > 1 and row_spacing:
            ys.append(base_y + row_spacing * (row_count - 1))
        if column_count > 1 and column_spacing:
            xs.append(base_x + column_spacing * (column_count - 1))
    if not xs or not ys:
        return None, None, None, None
    return min(xs), min(ys), max(xs), max(ys)
