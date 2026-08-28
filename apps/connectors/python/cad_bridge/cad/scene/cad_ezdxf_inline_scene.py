from __future__ import annotations

import math
from typing import Any

from cad.scene.cad_inline_scene_protocol import encoded_scene_result
from cad.scene.cad_scene_contract import SCENE_PROTOCOL_VERSION
from cad.scene.cad_scene_backend_records import ezdxf_scene_geometry
from cad.scene.cad_scene_projection import scene_record
from cad.scene.cad_scene_backend_geometry import (
    flatten_polyline,
    scene_xy,
)


def build_ezdxf_inline_scene(context: Any) -> dict[str, Any]:
    layer_names = sorted({str(layer.dxf.name) for layer in context.doc.layers} | {"0"})
    layer_index = {name: index for index, name in enumerate(layer_names)}
    blocks_by_name = {
        str(block.name): block
        for block in context.doc.blocks
        if not bool(getattr(block, "is_any_layout", False))
    }
    unsupported: dict[str, int] = {}
    unsupported_samples: dict[str, list[str]] = {}

    def note_unsupported(entity_type: str, entity: Any) -> None:
        unsupported[entity_type] = unsupported.get(entity_type, 0) + 1
        handle = str(getattr(entity.dxf, "handle", "") or "")
        samples = unsupported_samples.setdefault(entity_type, [])
        if handle and len(samples) < 8:
            samples.append(handle)

    def compact(entity: Any) -> list[Any] | None:
        entity_type = str(entity.dxftype())
        geometry = ezdxf_scene_geometry(entity)
        flattened = (
            geometry["flattenedPoints"]
            if isinstance(geometry.get("flattenedPoints"), list)
            else None
        )
        record = scene_record(
            entity_type,
            geometry,
            flattened_points=flattened,
            flatten_tolerance_used=geometry.get("flattenTolerance"),
        )
        if record is None:
            if entity_type in {"ATTRIB", "ATTDEF"} and not str(geometry.get("text") or ""):
                return None
            note_unsupported(entity_type, entity)
            return None
        record_kind, payload = record
        primitive = inline_primitive(record_kind, payload)
        if primitive is None:
            note_unsupported(entity_type, entity)
            return None
        layer = str(getattr(entity.dxf, "layer", "0") or "0")
        return [
            str(getattr(entity.dxf, "handle", "") or ""),
            entity_type,
            layer_index.get(layer, 0),
            int(getattr(entity.dxf, "color", 256) or 256),
            primitive,
        ]

    model_raw = list(context.doc.modelspace())
    reachable: set[str] = set()
    pending = [
        str(getattr(entity.dxf, "name", "") or "")
        for entity in model_raw
        if entity.dxftype() == "INSERT"
    ]
    while pending:
        name = pending.pop()
        if not name or name in reachable:
            continue
        reachable.add(name)
        block = blocks_by_name.get(name)
        if block is not None:
            pending.extend(
                str(getattr(entity.dxf, "name", "") or "")
                for entity in block
                if entity.dxftype() == "INSERT"
            )

    model = [row for entity in model_raw if (row := compact(entity)) is not None]
    blocks: list[list[Any]] = []
    for name in sorted(reachable):
        block = blocks_by_name.get(name)
        if block is None:
            unsupported["MISSING_BLOCK"] = unsupported.get("MISSING_BLOCK", 0) + 1
            continue
        base_value = getattr(getattr(block, "block", None), "dxf", None)
        base = scene_xy(getattr(base_value, "base_point", None)) or [0, 0]
        rows = [row for entity in block if (row := compact(entity)) is not None]
        blocks.append([name, name, base, rows])
    if unsupported:
        detail = ", ".join(
            f"{kind}={count} handles={unsupported_samples.get(kind, [])}"
            for kind, count in sorted(unsupported.items())
        )
        raise ValueError(
            f"canonical scene integrity gate rejected unsupported reachable geometry: {detail}"
        )
    scene = {
        "version": SCENE_PROTOCOL_VERSION,
        "drawingId": context.drawing_id,
        "sha256": context.source_sha256,
        "fileName": context.source_path.name,
        "relativePath": context.relative_path,
        "layers": layer_names,
        "model": model,
        "blocks": blocks,
    }
    return encoded_scene_result(
        scene,
        len(model),
        len(model) + sum(len(block[3]) for block in blocks),
    )


def inline_primitive(record_kind: str, payload: dict[str, Any]) -> list[Any] | None:
    if record_kind == "segments":
        points = payload["points"]
        if len(points) == 2:
            return ["L", *points[0], *points[1]]
        if len(points) >= 2 and len(points) % 2 == 0:
            return [
                "S",
                [
                    coordinate
                    for point_value in points
                    for coordinate in point_value
                ],
            ]
        return None
    if record_kind == "polyline":
        return [
            "P",
            flatten_polyline(
                payload["points"],
                payload.get("bulges"),
                bool(payload.get("closed")),
            ),
            bool(payload.get("closed")),
        ]
    if record_kind == "circle":
        return ["C", payload["cx"], payload["cy"], payload["r"]]
    if record_kind == "arc":
        return [
            "A",
            payload["cx"],
            payload["cy"],
            payload["r"],
            math.radians(payload["startDeg"]),
            math.radians(payload["endDeg"]),
        ]
    if record_kind == "point":
        return ["D", payload["x"], payload["y"]]
    if record_kind == "text":
        return [
            "T",
            payload["x"],
            payload["y"],
            payload["text"],
            payload["height"] or 1,
            math.radians(payload["rotationDeg"]),
            int(payload.get("halign") or 0),
            int(payload.get("valign") or 0),
        ]
    if record_kind == "insert":
        return [
            "I",
            payload["blockName"],
            payload["x"],
            payload["y"],
            payload["scaleX"],
            payload["scaleY"],
            math.radians(payload["rotationDeg"]),
            payload["rowCount"],
            payload["columnCount"],
            payload["rowSpacing"],
            payload["columnSpacing"],
        ]
    if record_kind == "hatch":
        paths = [
            [
                coordinate
                for point_value in path.get("points", [])
                for coordinate in point_value
            ]
            for path in payload.get("paths", [])
        ]
        non_empty = [path for path in paths if len(path) >= 4]
        return ["H", non_empty] if non_empty else None
    return None
