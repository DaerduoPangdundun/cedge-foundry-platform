from __future__ import annotations

import hashlib
from collections import Counter
from collections.abc import Iterator
from typing import Any

from cad.backend.cad_ezdxf_entity_rows import ezdxf_entity_identity
from cad.core.cad_common import canonical_json
from cad.document.cad_document_contract import DocumentContext
from cad.document.cad_ezdxf_document import entity_containers


MAX_PROXY_GRAPHICS_BYTES = 16 * 1024 * 1024
MAX_PROXY_VIRTUAL_ENTITIES = 10_000


def ezdxf_proxy_entity_rows(context: DocumentContext) -> Iterator[dict[str, Any]]:
    classes = list(context.doc.classes)
    for container_type, container_name, entity in entity_containers(context.doc):
        proxy_graphic = getattr(entity, "proxy_graphic", None)
        if entity.dxftype() != "ACAD_PROXY_ENTITY" and not proxy_graphic:
            continue
        tags = list(getattr(entity, "acdb_proxy_entity", None) or [])
        evidence = _proxy_tag_evidence(tags)
        class_id = evidence["applicationClassId"]
        class_record = _class_record(classes, class_id)
        graphics = bytes(proxy_graphic or b"")
        virtualization_status, virtual_count, virtual_types = _virtual_entities(
            entity, len(graphics)
        )
        class_resolved = class_record is not None
        evidence_complete = bool(
            evidence["baseClassId"] == 498
            and isinstance(class_id, int)
            and class_id >= 500
            and evidence["graphicsDeclaredBytes"] == evidence["graphicsBytes"]
            and evidence["entityDataDeclaredBytes"] == evidence["entityDataBytes"]
            and evidence["originalDataFormat"] in {0, 1}
            and class_resolved
        )
        yield {
            "drawingId": context.drawing_id,
            "entityId": ezdxf_entity_identity(
                context, container_type, container_name, entity
            ),
            "handle": str(getattr(entity.dxf, "handle", "") or ""),
            "ownerHandle": str(getattr(entity.dxf, "owner", "") or ""),
            "containerType": container_type,
            "containerName": container_name,
            "layer": str(getattr(entity.dxf, "layer", "0") or "0"),
            "proxyKind": (
                "acad_proxy_entity"
                if entity.dxftype() == "ACAD_PROXY_ENTITY"
                else "embedded_proxy_graphic"
            ),
            "proxyBaseClassId": evidence["baseClassId"],
            "proxyApplicationClassId": class_id,
            "classResolved": class_resolved,
            "proxyClassName": _class_value(class_record, "name"),
            "proxyCppClassName": _class_value(class_record, "cpp_class_name"),
            "proxyApplicationName": _class_value(class_record, "app_name"),
            "proxyCapabilities": _class_integer(class_record, "flags"),
            "graphicsDeclaredBytes": evidence["graphicsDeclaredBytes"],
            "graphicsBytes": evidence["graphicsBytes"],
            "entityDataDeclaredBytes": evidence["entityDataDeclaredBytes"],
            "entityDataBytes": evidence["entityDataBytes"],
            "objectIdCount": evidence["objectIdCount"],
            "originalDwgFormat": evidence["originalDwgFormat"],
            "originalDataFormat": evidence["originalDataFormat"],
            "virtualizationStatus": virtualization_status,
            "virtualEntityCount": virtual_count,
            "virtualEntityTypesJson": canonical_json(dict(virtual_types)),
            "rawTagCount": len(tags),
            "rawTagsSha256": evidence["rawTagsSha256"],
            "evidenceComplete": evidence_complete,
        }


def _proxy_tag_evidence(tags: list[Any]) -> dict[str, Any]:
    raw: list[list[Any]] = []
    values: dict[int, list[Any]] = {}
    graphics_bytes = 0
    entity_data_bytes = 0
    object_ids = 0
    phase = "none"
    in_proxy_subclass = False
    for tag in tags:
        code = int(tag.code)
        value = tag.value
        encoded = value.hex() if isinstance(value, bytes) else value
        raw.append([code, encoded])
        values.setdefault(code, []).append(value)
        if code == 100:
            in_proxy_subclass = str(value) == "AcDbProxyEntity"
            continue
        if not in_proxy_subclass:
            continue
        if code in {92, 160}:
            phase = "graphics"
        elif code in {93, 96, 161, 162}:
            phase = "entity_data"
        elif code in {310, 311} and isinstance(value, bytes):
            if code == 311 or phase == "entity_data":
                entity_data_bytes += len(value)
            else:
                graphics_bytes += len(value)
        elif code in {330, 340, 350, 360}:
            object_ids += 1
        elif code == 94:
            phase = "none"
    return {
        "baseClassId": _first_integer(values, 90),
        "applicationClassId": _first_integer(values, 91),
        "graphicsDeclaredBytes": _first_integer(values, 92, 160, default=0),
        "graphicsBytes": graphics_bytes,
        "entityDataDeclaredBytes": _first_integer(
            values, 93, 96, 161, 162, default=0
        ),
        "entityDataBytes": entity_data_bytes,
        "objectIdCount": object_ids,
        "originalDwgFormat": _first_integer(values, 95),
        "originalDataFormat": _first_integer(values, 70),
        "rawTagsSha256": hashlib.sha256(
            canonical_json(raw).encode("utf-8")
        ).hexdigest(),
    }


def _first_integer(
    values: dict[int, list[Any]],
    *codes: int,
    default: int | None = None,
) -> int | None:
    for code in codes:
        if values.get(code):
            try:
                return int(values[code][0])
            except (TypeError, ValueError):
                return default
    return default


def _class_record(classes: list[Any], class_id: Any) -> Any | None:
    index = class_id - 500 if isinstance(class_id, int) else -1
    return classes[index] if 0 <= index < len(classes) else None


def _class_value(record: Any | None, name: str) -> str:
    return str(getattr(getattr(record, "dxf", None), name, "") or "")


def _class_integer(record: Any | None, name: str) -> int | None:
    value = getattr(getattr(record, "dxf", None), name, None)
    return int(value) if isinstance(value, int) and not isinstance(value, bool) else None


def _virtual_entities(entity: Any, graphics_bytes: int) -> tuple[str, int, Counter[str]]:
    if graphics_bytes == 0:
        return "absent", 0, Counter()
    if graphics_bytes > MAX_PROXY_GRAPHICS_BYTES:
        return "graphics_too_large", 0, Counter()
    types: Counter[str] = Counter()
    try:
        for index, virtual in enumerate(entity.virtual_entities()):
            if index >= MAX_PROXY_VIRTUAL_ENTITIES:
                return "truncated", index, types
            types[str(virtual.dxftype())] += 1
    except Exception:
        return "decode_error", sum(types.values()), types
    return "decoded", sum(types.values()), types
