from __future__ import annotations

import hashlib
import re
from typing import Any

from cad.core.cad_common import canonical_json, finite_number, normalize_string

TEXT_GRID_METHOD_VERSION = "aligned-row-clustering-v1"
MIN_GRID_ROWS = 3
MIN_GRID_COLUMNS = 2
MAX_GRIDS_PER_DRAWING = 40
MAX_SAMPLE_ROWS = 6

_SCHEDULE_KIND_RULES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("door_window_schedule", ("门窗表", "门表", "窗表", "门窗编号", "洞口表")),
    ("equipment_schedule", ("设备表", "材料表", "设备材料表", "主要设备")),
    ("legend", ("图例", "图例说明")),
    ("room_schedule", ("房间表", "房间面积", "面积表")),
    ("riser_schedule", ("立管", "管径表")),
)


def _classify_grid_kind(header_text: str) -> str:
    for kind, keywords in _SCHEDULE_KIND_RULES:
        if any(keyword in header_text for keyword in keywords):
            return kind
    return "generic"


def aligned_text_grid_rows(
    text_rows: list[dict[str, Any]],
    source_sha256: str,
    drawing_id: str,
) -> list[dict[str, Any]]:
    """Cluster annotation texts into aligned row grids (schedules, legends).

    Texts whose vertical centers align within a fraction of the median height
    form rows; consecutive multi-cell rows merge into one grid block.  The
    topmost row is treated as the header and used to classify the schedule.
    """
    prepared: list[dict[str, Any]] = []
    heights: list[float] = []
    for row in text_rows:
        plain = normalize_string(str(row.get("plainText") or ""))
        x = finite_number(row.get("insertX"))
        y = finite_number(row.get("insertY"))
        height = finite_number(row.get("height"))
        if not plain or x is None or y is None:
            continue
        item = {
            "entityId": str(row.get("entityId") or ""),
            "text": plain[:120],
            "x": x,
            "yCenter": y + (height or 0.0) / 2.0,
            "height": height or 0.0,
            "containerName": str(row.get("containerName") or ""),
        }
        prepared.append(item)
        if height and height > 0.0:
            heights.append(height)
    if len(prepared) < MIN_GRID_ROWS * MIN_GRID_COLUMNS:
        return []
    heights.sort()
    median_height = heights[len(heights) // 2]
    row_tolerance = max(median_height * 0.6, 1e-9)

    ordered = sorted(prepared, key=lambda item: (-item["yCenter"], item["x"]))
    lines: list[list[dict[str, Any]]] = []
    current: list[dict[str, Any]] = []
    current_center: float | None = None
    for item in ordered:
        if current_center is None or abs(item["yCenter"] - current_center) <= row_tolerance:
            current.append(item)
            centers = [entry["yCenter"] for entry in current]
            current_center = sum(centers) / len(centers)
        else:
            lines.append(current)
            current = [item]
            current_center = item["yCenter"]
    if current:
        lines.append(current)

    block_gap = max(median_height * 3.0, row_tolerance * 4.0)
    blocks: list[dict[str, Any]] = []
    pending_titles: list[dict[str, Any]] = []
    block: list[list[dict[str, Any]]] = []
    previous_center: float | None = None
    for line in lines:
        center = sum(entry["yCenter"] for entry in line) / len(line)
        if previous_center is not None and (previous_center - center) > block_gap:
            if len(block) >= MIN_GRID_ROWS:
                blocks.append({"title": pending_titles[-1] if pending_titles else None, "lines": block})
            pending_titles = []
            block = []
        if len(line) >= MIN_GRID_COLUMNS:
            block.append(line)
        elif not block:
            pending_titles.append(line[0])
        else:
            pending_titles.append(line[0])
        previous_center = center
    if len(block) >= MIN_GRID_ROWS:
        blocks.append({"title": pending_titles[-1] if pending_titles else None, "lines": block})

    grids: list[dict[str, Any]] = []
    for entry in blocks[:MAX_GRIDS_PER_DRAWING]:
        block_lines: list[list[dict[str, Any]]] = entry["lines"]
        title_cell: dict[str, Any] | None = entry.get("title")
        cells = [cell for line in block_lines for cell in line]
        if title_cell is not None:
            cells = [title_cell] + cells
        min_x = min(cell["x"] for cell in cells)
        max_x = max(
            cell["x"] + max(len(cell["text"]) * cell["height"] * 0.8, cell["height"])
            for cell in cells
        )
        min_y = min(cell["yCenter"] - cell["height"] / 2.0 for cell in cells)
        max_y = max(cell["yCenter"] + cell["height"] / 2.0 for cell in cells)
        header_cells = block_lines[0]
        title_text = normalize_string(title_cell["text"])[:120] if title_cell is not None else ""
        header_text = "".join(cell["text"] for cell in header_cells)[:200]
        combined_header = f"{title_text} {header_text}".strip()
        grid_id = "cad-text-grid:" + hashlib.sha256(
            f"{source_sha256}:{round(min_x, 3)}:{round(min_y, 3)}:{len(block_lines)}:{combined_header[:60]}".encode("utf-8")
        ).hexdigest()[:32]
        sample_rows = [
            [cell["text"] for cell in line]
            for line in block_lines[1:1 + MAX_SAMPLE_ROWS]
        ]
        evidence = {
            "sourceDrawingSha256": source_sha256,
            "rowCount": len(block_lines),
            "columnCounts": [len(line) for line in block_lines][:MAX_SAMPLE_ROWS],
            "memberEntityIds": [cell["entityId"] for cell in cells][:MAX_EVIDENCE_ENTITY_IDS],
            "titleCellEntityId": title_cell.get("entityId") if title_cell is not None else None,
            "methodVersion": TEXT_GRID_METHOD_VERSION,
        }
        grids.append({
            "gridId": grid_id,
            "drawingId": drawing_id,
            "gridKind": _classify_grid_kind(combined_header),
            "containerName": header_cells[0]["containerName"],
            "rowCount": len(block_lines),
            "columnCountMax": max(len(line) for line in block_lines),
            "minX": round(min_x, 6),
            "minY": round(min_y, 6),
            "maxX": round(max_x, 6),
            "maxY": round(max_y, 6),
            "headerText": combined_header,
            "sampleRowsJson": canonical_json(sample_rows),
            "memberCount": len(cells),
            "methodVersion": TEXT_GRID_METHOD_VERSION,
            "evidenceJson": canonical_json(evidence),
        })
    grids.sort(key=lambda row: (-row["rowCount"], row["gridId"]))
    return grids


MAX_EVIDENCE_ENTITY_IDS = 80