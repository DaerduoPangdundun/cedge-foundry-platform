from __future__ import annotations

from typing import Any

from cad.document.cad_document_contract import DocumentContext
from cad.scene.cad_scene_collection import EzdxfEntityIdentity, collect_scene_records
from cad.scene.cad_scene_document import scene_document_unit_code, scene_layers, scene_unit_resolution
from cad.scene.cad_scene_manifest import build_scene_analysis


def build_scene_context_analysis(
    context: DocumentContext,
    identity_for_entity: EzdxfEntityIdentity,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Compile both backend shapes into one integrity-accounted scene."""
    records = collect_scene_records(context, identity_for_entity)
    return build_scene_analysis(
        drawing_id=context.drawing_id,
        source_sha256=context.source_sha256,
        model_records=records.model_records,
        block_records=records.block_records,
        total_model_entity_count=records.total_model_entities,
        unsupported_counter=records.unsupported_counter,
        unsupported_sample_handles=records.unsupported_samples,
        total_block_entity_count=records.total_block_entities,
        unsupported_block_counter=records.unsupported_block_counter,
        unsupported_block_sample_handles=records.unsupported_block_samples,
        resolution=scene_unit_resolution(context),
        unit_code=scene_document_unit_code(context),
        layers=scene_layers(context),
    )


def scene_analysis_for_context(
    context: DocumentContext,
    identity_for_entity: EzdxfEntityIdentity,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    if context.cached_scene_analysis is None:
        context.cached_scene_analysis = build_scene_context_analysis(context, identity_for_entity)
    return context.cached_scene_analysis
