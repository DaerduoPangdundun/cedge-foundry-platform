from __future__ import annotations

from collections.abc import Iterator
from typing import Any

from cad.core.cad_common import canonical_json
from cad.document.cad_document_contract import DocumentContext
from cad.native.cad_native_step_index import iter_step_entities, iter_step_references
from cad.scene.cad_inline_scene_protocol import empty_inline_scene


def iter_step_rows(context: DocumentContext, table: str, *, parser_version: str) -> Iterator[dict[str, Any]]:
    report = context.native_step_scan or {}
    if table == "drawings":
        scene = empty_inline_scene("STEP-SPF structural extraction does not claim a 2D CAD scene.")
        yield {
            "drawingId": context.drawing_id,
            "fileName": context.source_path.name,
            "relativePath": context.relative_path,
            "format": context.source_path.suffix.lower().lstrip("."),
            "acadVersion": "",
            "encoding": "ISO-10303-21",
            "unitsCode": 0,
            "unitSource": "not_resolved",
            "fileBytes": context.source_path.stat().st_size,
            "sha256": context.source_sha256,
            "parserVersion": parser_version,
            "nativeScanStatus": "validated",
            "nativeScanMethodVersion": report.get("methodVersion"),
            "nativeEntityRecordCount": report.get("entityCount"),
            "nativeScanEvidenceJson": canonical_json(report),
            "nativeEntityIndexStatus": "validated",
            "nativeEntityIndexMethodVersion": report.get("indexMethodVersion"),
            "nativeEntityIndexRecordCount": report.get("entityIndexRecordCount"),
            "nativeEntityIndexBytes": report.get("entityIndexBytes"),
            "nativeEntityIndexDirectoryBytes": report.get("entityIndexDirectoryBytes"),
            "nativeEntityIndexSha256": report.get("entityIndexSha256"),
            "nativeStepSchemaNamesJson": canonical_json(report.get("schemaNames") or []),
            "nativeStepStatementCount": report.get("statementCount"),
            "nativeStepReferenceCount": report.get("referenceCount"),
            "nativeStepMaximumNestingDepth": report.get("maximumNestingDepth"),
            "recovered": False,
            "auditFixCount": 0,
            "auditRemovedEntityCount": 0,
            "auditErrorCount": 0,
            "entityCount": report.get("entityCount"),
            "layoutCount": 0,
            "layerCount": 0,
            "blockCount": 0,
            "proxyEntityCount": 0,
            **scene,
        }
        return
    if table == "exchange_entities" and context.native_step_index_path is not None:
        yield from iter_step_entities(
            context.native_step_index_path, context.source_path, context.drawing_id,
        )
        return
    if table == "exchange_entity_references" and context.native_step_index_path is not None:
        yield from iter_step_references(context.native_step_index_path, context.drawing_id)


__all__ = ["iter_step_rows"]
