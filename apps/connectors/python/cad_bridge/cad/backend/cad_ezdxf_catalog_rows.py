from __future__ import annotations

from collections import Counter
from typing import Any, Callable, Iterator

from cad.core.cad_common import canonical_json, scalar
from cad.document.cad_document_contract import DocumentContext
from cad.document.cad_document_paths import resolve_xref_file
from cad.document.cad_ezdxf_document import entity_containers
from cad.semantics.cad_layer_roles import classify_layer_role
from cad.geometry.cad_planar_geometry import point
from cad.document.cad_units import drawing_unit_resolution_row
from cad.document.cad_xref import is_external_reference


SceneBuilder = Callable[[DocumentContext], dict[str, Any]]


def ezdxf_drawing_row(
    context: DocumentContext,
    *,
    parser_version: str,
    scene_builder: SceneBuilder,
) -> dict[str, Any]:
    entity_types = Counter(entity.dxftype() for _, _, entity in entity_containers(context.doc))
    native_scan = getattr(context, "native_dxf_scan", None)
    return {
        "drawingId": context.drawing_id,
        "fileName": context.source_path.name,
        "relativePath": context.relative_path,
        "format": context.source_path.suffix.lower().lstrip("."),
        "acadVersion": str(context.doc.dxfversion),
        "encoding": str(getattr(context.doc, "encoding", "") or ""),
        "unitsCode": int(getattr(context.doc, "units", 0) or 0),
        **drawing_unit_resolution_row(context),
        "fileBytes": context.source_path.stat().st_size,
        "sha256": context.source_sha256,
        "parserVersion": parser_version,
        "nativeScanStatus": "validated" if native_scan is not None else "not_configured",
        "nativeScanMethodVersion": str((native_scan or {}).get("methodVersion") or ""),
        "nativeScanAcadVersion": str((native_scan or {}).get("acadVersion") or ""),
        "nativeInsUnits": (native_scan or {}).get("insUnits"),
        "nativeMeasurement": (native_scan or {}).get("measurement"),
        "nativeExtMinJson": canonical_json((native_scan or {}).get("extMin")),
        "nativeExtMaxJson": canonical_json((native_scan or {}).get("extMax")),
        "nativeGroupPairCount": (native_scan or {}).get("tagCount"),
        "nativeEntityRecordCount": (native_scan or {}).get("entityRecordCount"),
        "nativeSectionCount": (native_scan or {}).get("sectionCount"),
        "nativeEntitiesSectionCount": (native_scan or {}).get("entitiesSectionCount"),
        "nativeUniqueLayerCount": (native_scan or {}).get("uniqueLayerCount"),
        "nativeHandleCount": (native_scan or {}).get("handleCount"),
        "nativeMaximumValueBytes": (native_scan or {}).get("maximumValueBytes"),
        "nativeProxyEntityCount": (native_scan or {}).get("proxyEntityCount"),
        "nativeProxyGraphicsDeclaredBytes": (native_scan or {}).get(
            "proxyGraphicsDeclaredBytes"
        ),
        "nativeProxyGraphicsChunkBytes": (native_scan or {}).get("proxyGraphicsChunkBytes"),
        "nativeProxyEntityDataDeclaredBytes": (native_scan or {}).get(
            "proxyEntityDataDeclaredBytes"
        ),
        "nativeProxyEntityDataChunkBytes": (native_scan or {}).get(
            "proxyEntityDataChunkBytes"
        ),
        "nativeProxyObjectIdCount": (native_scan or {}).get("proxyObjectIdCount"),
        "nativeProxyInvalidEvidenceCount": (native_scan or {}).get(
            "invalidProxyEvidenceCount"
        ),
        "nativeProxyClassIdCountsJson": canonical_json(
            (native_scan or {}).get("proxyClassIdCounts") or {}
        ),
        "nativeScanEvidenceJson": canonical_json(native_scan or {}),
        "nativeEntityIndexStatus": "validated" if native_scan is not None else "not_configured",
        "nativeEntityIndexMethodVersion": str(
            (native_scan or {}).get("entityIndexMethodVersion") or ""
        ),
        "nativeEntityIndexRecordCount": (native_scan or {}).get("entityIndexRecordCount"),
        "nativeEntityIndexBytes": (native_scan or {}).get("entityIndexBytes"),
        "nativeEntityIndexDirectoryBytes": (native_scan or {}).get(
            "entityIndexDirectoryBytes"
        ),
        "nativeEntityIndexSha256": str((native_scan or {}).get("entityIndexSha256") or ""),
        "recovered": context.recovered,
        "auditFixCount": context.audit_fix_count,
        "auditRemovedEntityCount": context.audit_removed_entity_count,
        "auditErrorCount": context.audit_error_count,
        "entityCount": sum(entity_types.values()),
        "layoutCount": len(list(context.doc.layouts)),
        "layerCount": len(context.doc.layers),
        "blockCount": len(context.doc.blocks),
        "proxyEntityCount": entity_types.get("ACAD_PROXY_ENTITY", 0),
        "extMinJson": canonical_json(scalar(context.doc.header.get("$EXTMIN"))),
        "extMaxJson": canonical_json(scalar(context.doc.header.get("$EXTMAX"))),
        **scene_builder(context),
    }


def ezdxf_layer_rows(context: DocumentContext) -> Iterator[dict[str, Any]]:
    for layer in context.doc.layers:
        yield {
            "drawingId": context.drawing_id,
            "name": str(layer.dxf.name),
            "role": classify_layer_role(str(layer.dxf.name)),
            "handle": str(getattr(layer.dxf, "handle", "") or ""),
            "color": int(getattr(layer.dxf, "color", 7) or 7),
            "trueColor": str(getattr(layer.dxf, "true_color", "") or ""),
            "linetype": str(getattr(layer.dxf, "linetype", "Continuous") or "Continuous"),
            "lineweight": int(getattr(layer.dxf, "lineweight", -3) or -3),
            "isOff": bool(layer.is_off()),
            "isFrozen": bool(layer.is_frozen()),
            "isLocked": bool(layer.is_locked()),
            "plot": bool(getattr(layer.dxf, "plot", 1)),
        }


def ezdxf_block_rows(context: DocumentContext) -> Iterator[dict[str, Any]]:
    for block in context.doc.blocks:
        block_record = getattr(block, "block_record", None)
        handle = str(getattr(getattr(block_record, "dxf", None), "handle", "") or "")
        block_entity = getattr(block, "block", None)
        flags = int(getattr(getattr(block_entity, "dxf", None), "flags", 0) or 0)
        xref_path = str(getattr(getattr(block_entity, "dxf", None), "xref_path", "") or "")
        base_point = point(getattr(getattr(block_entity, "dxf", None), "base_point", None))
        yield {
            "drawingId": context.drawing_id,
            "name": str(block.name),
            "handle": handle,
            "flags": flags,
            "isLayout": bool(getattr(block, "is_any_layout", False)),
            "isXref": is_external_reference(flags),
            "xrefPath": xref_path,
            "entityCount": sum(1 for _ in block),
            "basePointJson": canonical_json(base_point),
        }


def ezdxf_xref_rows(context: DocumentContext) -> Iterator[dict[str, Any]]:
    for block in ezdxf_block_rows(context):
        if block["isXref"]:
            yield {
                "drawingId": context.drawing_id,
                "blockName": block["name"],
                "handle": block["handle"],
                "xrefPath": block["xrefPath"],
                "flags": block["flags"],
                "fileFound": resolve_xref_file(
                    context.source_root,
                    context.source_path,
                    block["xrefPath"],
                ),
            }
