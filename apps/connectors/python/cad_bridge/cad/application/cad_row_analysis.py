from __future__ import annotations

from collections.abc import Iterator
from typing import Any

from cad.semantics.cad_annotation_index import text_spatial_index as build_text_spatial_index
from cad.semantics.cad_annotation_scoring import nearest_text_evidence
from cad.document.cad_document_contract import DocumentContext
from cad.quantity.cad_quantities import quantity_analysis as build_quantity_analysis
from cad.scene.cad_scene_compiler import scene_analysis_for_context as compile_scene_analysis_for_context
from cad.schema.cad_schema import SCHEMA_VERSION
from cad.semantics.cad_semantic_profile import build_semantic_profile_row
from cad.semantics.cad_spatial_evidence import spatial_evidence_analysis as build_spatial_evidence_analysis
from cad.semantics.cad_spatial_geometry_core import entity_row_anchor
from cad.semantics.cad_symbol_candidates import symbol_candidate_rows as build_symbol_candidate_rows
from cad.quantity.cad_takeoff_summary import takeoff_summary_rows as build_takeoff_summary_rows
from cad.topology.cad_topology_profile import (
    topology_component_rows as build_topology_profile_components,
    topology_evidence_rows as build_topology_evidence_rows,
    topology_relation_summary as build_topology_relation_summary,
)
from cad.document.cad_units import document_unit_code, drawing_unit_resolution


class CadRowAnalysisMixin:
    """Own cached cross-table analyses independently from backend row routing."""

    _entity_identity: Any

    def iter_rows(self, context: DocumentContext, table: str) -> Iterator[dict[str, Any]]:
        raise NotImplementedError

    def text_rows(self, context: DocumentContext) -> list[dict[str, Any]]:
        return list(self.iter_rows(context, "texts"))

    def semantic_profile_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        yield build_semantic_profile_row(
            context,
            schema_version=SCHEMA_VERSION,
            relationship_summary=self.spatial_relation_summary(context),
            topology_summary=self.topology_relation_summary(context),
        )

    def spatial_evidence_analysis(
        self, context: DocumentContext
    ) -> tuple[list[dict[str, Any]], dict[str, Any]]:
        if context.cached_spatial_evidence_analysis is None:
            context.cached_spatial_evidence_analysis = build_spatial_evidence_analysis(
                drawing_id=context.drawing_id,
                source_sha256=context.source_sha256,
                entity_rows=self.iter_rows(context, "entities"),
                text_rows=self.text_rows(context),
            )
        return context.cached_spatial_evidence_analysis

    def spatial_evidence_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        rows, _summary = self.spatial_evidence_analysis(context)
        yield from rows

    def spatial_relation_summary(self, context: DocumentContext) -> dict[str, Any]:
        _rows, summary = self.spatial_evidence_analysis(context)
        return summary

    def topology_component_rows(
        self, context: DocumentContext
    ) -> tuple[list[dict[str, Any]], dict[str, Any]]:
        return build_topology_profile_components(context, self.iter_rows(context, "entities"))

    def topology_evidence_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        yield from build_topology_evidence_rows(context, self.iter_rows(context, "entities"))

    def topology_relation_summary(self, context: DocumentContext) -> dict[str, Any]:
        return build_topology_relation_summary(context, self.iter_rows(context, "entities"))

    def symbol_candidate_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        grid, radius = build_text_spatial_index(self.text_rows(context))
        yield from build_symbol_candidate_rows(
            drawing_id=context.drawing_id,
            source_sha256=context.source_sha256,
            entity_rows=self.iter_rows(context, "entities"),
            text_grid=grid,
            text_radius=radius,
            entity_anchor=entity_row_anchor,
            nearest_text_evidence=nearest_text_evidence,
        )

    def quantity_analysis(
        self, context: DocumentContext
    ) -> tuple[list[dict[str, Any]], dict[str, Any]]:
        if context.cached_quantity_analysis is None:
            context.cached_quantity_analysis = build_quantity_analysis(
                drawing_id=context.drawing_id,
                source_sha256=context.source_sha256,
                entity_rows=self.iter_rows(context, "entities"),
                resolution=drawing_unit_resolution(context),
                unit_code=document_unit_code(context),
            )
        return context.cached_quantity_analysis

    def quantity_primitive_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        rows, _coverage = self.quantity_analysis(context)
        yield from rows

    def quantity_coverage_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        _rows, coverage = self.quantity_analysis(context)
        yield coverage

    def takeoff_summary_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        yield from build_takeoff_summary_rows(
            drawing_id=context.drawing_id,
            source_sha256=context.source_sha256,
            quantity_rows=self.quantity_primitive_rows(context),
        )

    def scene_analysis(
        self, context: DocumentContext
    ) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        return compile_scene_analysis_for_context(context, self._entity_identity)

    def scene_manifest_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        manifest, _chunk_rows = self.scene_analysis(context)
        yield manifest

    def scene_chunk_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        _manifest, chunk_rows = self.scene_analysis(context)
        yield from chunk_rows
