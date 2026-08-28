from __future__ import annotations

from typing import Any

from cad.core.cad_common import canonical_json
from cad.scene.cad_scene_chunks import build_scene_chunks
from cad.scene.cad_scene_contract import (
    SCENE_CHUNK_RECORD_BUDGET,
    SCENE_FLATTEN_RELATIVE_TOLERANCE,
    SCENE_INDEX_ENTRY_BUDGET,
    SCENE_METHOD_VERSION,
    SCENE_PROTOCOL_VERSION,
)
from cad.scene.cad_scene_integrity import analyze_scene_integrity, ranked_unsupported


def build_scene_analysis(
    *,
    drawing_id: str,
    source_sha256: str,
    model_records: list[dict[str, Any]],
    block_records: list[dict[str, Any]],
    total_model_entity_count: int,
    unsupported_counter: dict[str, int],
    unsupported_sample_handles: dict[str, list[str]],
    total_block_entity_count: int,
    unsupported_block_counter: dict[str, int],
    unsupported_block_sample_handles: dict[str, list[str]],
    resolution: dict[str, Any],
    unit_code: int,
    layers: list[dict[str, Any]],
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Assemble the canonical CAD scene manifest and chunk rows."""
    scene_id = f"cad-scene:{source_sha256[:32]}"
    integrity = analyze_scene_integrity(
        supported_record_count=len(model_records),
        total_model_entity_count=total_model_entity_count,
        unsupported_counter=unsupported_counter,
        supported_block_record_count=len(block_records),
        total_block_entity_count=total_block_entity_count,
        unsupported_block_counter=unsupported_block_counter,
    )
    chunks = build_scene_chunks(
        scene_id=scene_id,
        drawing_id=drawing_id,
        source_sha256=source_sha256,
        model_records=model_records,
        block_records=block_records,
    )
    block_entries = [
        {"blockName": name, "instanceCount": count}
        for name, count in chunks.ranked_block_usage[:SCENE_INDEX_ENTRY_BUDGET]
    ]
    layer_entries = [
        {
            "name": str(layer.get("name") or "0"),
            "colorIndex": int(layer.get("colorIndex") or 7),
            "isOff": bool(layer.get("isOff")),
            "isFrozen": bool(layer.get("isFrozen")),
        }
        for layer in layers[:SCENE_INDEX_ENTRY_BUDGET]
    ]
    completeness_ratio = (
        integrity.supported_record_count / total_model_entity_count
        if total_model_entity_count
        else 1.0
    )
    block_completeness_ratio = (
        integrity.supported_block_record_count / total_block_entity_count
        if total_block_entity_count
        else 1.0
    )
    overall_completeness_ratio = (
        integrity.overall_supported_record_count / integrity.overall_entity_count
        if integrity.overall_entity_count
        else 1.0
    )
    unit_scale = resolution.get("scaleToMeters")
    manifest_row = {
        "sceneId": scene_id,
        "protocolVersion": SCENE_PROTOCOL_VERSION,
        "methodVersion": SCENE_METHOD_VERSION,
        "drawingId": drawing_id,
        "drawingSourceSha256": source_sha256,
        "unitsCode": unit_code,
        "unitScaleToMeters": float(unit_scale) if isinstance(unit_scale, (int, float)) else None,
        "unitScaleSource": str(resolution.get("unitSource") or "unknown"),
        "extentMinX": chunks.extent[0],
        "extentMinY": chunks.extent[1],
        "extentMaxX": chunks.extent[2],
        "extentMaxY": chunks.extent[3],
        "modelEntityCount": total_model_entity_count,
        "supportedRecordCount": integrity.supported_record_count,
        "unsupportedRecordCount": integrity.unsupported_record_count,
        "accountedRecordCount": integrity.accounted_record_count,
        "completenessRatio": round(completeness_ratio, 6),
        "blockEntityCount": total_block_entity_count,
        "supportedBlockRecordCount": integrity.supported_block_record_count,
        "unsupportedBlockRecordCount": integrity.unsupported_block_record_count,
        "accountedBlockRecordCount": integrity.accounted_block_record_count,
        "blockCompletenessRatio": round(block_completeness_ratio, 6),
        "overallEntityCount": integrity.overall_entity_count,
        "overallSupportedRecordCount": integrity.overall_supported_record_count,
        "overallUnsupportedRecordCount": integrity.overall_unsupported_record_count,
        "overallCompletenessRatio": round(overall_completeness_ratio, 6),
        "integrityStatus": integrity.status,
        "integrityIssuesJson": canonical_json(integrity.issues),
        "unsupportedTypeCountsJson": canonical_json(
            ranked_unsupported(unsupported_counter, unsupported_sample_handles)
        ),
        "unsupportedBlockTypeCountsJson": canonical_json(
            ranked_unsupported(unsupported_block_counter, unsupported_block_sample_handles)
        ),
        "blockDefinitionCount": len({record["containerName"] for record in block_records}),
        "chunkCount": len(chunks.chunk_index),
        "layersJson": canonical_json(layer_entries),
        "blockIndexJson": canonical_json(block_entries),
        "blockIndexTruncated": len(chunks.ranked_block_usage) > SCENE_INDEX_ENTRY_BUDGET,
        "chunkIndexJson": canonical_json(chunks.chunk_index),
        "evidenceJson": canonical_json({
            "protocolVersion": SCENE_PROTOCOL_VERSION,
            "chunkRecordBudget": SCENE_CHUNK_RECORD_BUDGET,
            "flattenRelativeTolerance": SCENE_FLATTEN_RELATIVE_TOLERANCE,
            "integrityScope": "layout_and_block_definition_entities",
        }),
    }
    return manifest_row, chunks.rows
