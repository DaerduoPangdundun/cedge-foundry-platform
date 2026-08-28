from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from cad.core.cad_common import canonical_json
from cad.scene.cad_scene_contract import SCENE_CHUNK_RECORD_BUDGET, SCENE_METHOD_VERSION


Bounds = tuple[float | None, float | None, float | None, float | None]


@dataclass(frozen=True)
class SceneChunkAssembly:
    rows: list[dict[str, Any]]
    chunk_index: list[dict[str, Any]]
    extent: Bounds
    ranked_block_usage: list[tuple[str, int]]


def chunk_id_for(scene_id: str, record_index: int) -> str:
    return f"{scene_id}:chunk-{record_index // SCENE_CHUNK_RECORD_BUDGET:05d}"


def merge_bounds(left: Bounds, right: Bounds) -> Bounds:
    xs: list[float] = []
    ys: list[float] = []
    for candidate in (left, right):
        for index, value in enumerate(candidate):
            if value is None:
                continue
            (xs if index % 2 == 0 else ys).append(float(value))
    if not xs or not ys:
        return left if right[0] is None else right
    return min(xs), min(ys), max(xs), max(ys)


def build_scene_chunks(
    *,
    scene_id: str,
    drawing_id: str,
    source_sha256: str,
    model_records: list[dict[str, Any]],
    block_records: list[dict[str, Any]],
) -> SceneChunkAssembly:
    ordered_records = sorted(model_records, key=lambda item: int(item.get("recordIndex") or 0))
    all_records = [*ordered_records, *block_records]
    chunk_rows: list[dict[str, Any]] = []
    chunk_counts: dict[str, int] = {}
    extent: Bounds = (None, None, None, None)
    block_usage: dict[str, int] = {}
    for record in all_records:
        record_index = int(record.get("recordIndex") or 0)
        chunk_id = chunk_id_for(scene_id, record_index)
        bounds = (
            record.get("bboxMinX"),
            record.get("bboxMinY"),
            record.get("bboxMaxX"),
            record.get("bboxMaxY"),
        )
        if record.get("containerType") == "layout":
            extent = merge_bounds(extent, bounds)
        if record.get("recordKind") == "insert":
            block_name = str((record.get("geometry") or {}).get("blockName") or "")
            if block_name:
                block_usage[block_name] = block_usage.get(block_name, 0) + 1
        chunk_counts[chunk_id] = chunk_counts.get(chunk_id, 0) + 1
        chunk_rows.append({
            "recordId": record["recordId"],
            "sceneId": scene_id,
            "chunkId": chunk_id,
            "recordIndex": record_index,
            "drawingId": drawing_id,
            "drawingSourceSha256": source_sha256,
            "containerType": record["containerType"],
            "containerName": record["containerName"],
            "entityId": record["entityId"],
            "handle": record["handle"],
            "entityType": record["entityType"],
            "recordKind": record["recordKind"],
            "geometryJson": canonical_json(record["geometry"]),
            "layerName": record["layerName"],
            "colorIndex": record["colorIndex"],
            "trueColorRaw": record["trueColorRaw"],
            "discretized": bool(record["discretized"]),
            "bboxMinX": bounds[0],
            "bboxMinY": bounds[1],
            "bboxMaxX": bounds[2],
            "bboxMaxY": bounds[3],
            "methodVersion": SCENE_METHOD_VERSION,
        })
    return SceneChunkAssembly(
        rows=chunk_rows,
        chunk_index=[
            {"chunkId": chunk_id, "recordCount": count}
            for chunk_id, count in sorted(chunk_counts.items())
        ],
        extent=extent,
        ranked_block_usage=sorted(block_usage.items(), key=lambda item: (-item[1], item[0])),
    )
