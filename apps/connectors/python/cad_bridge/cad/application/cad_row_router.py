from __future__ import annotations

from collections.abc import Callable, Iterator
from typing import Any

from cad.semantics.cad_annotation_specs import annotation_spec_rows as build_annotation_spec_rows
from cad.semantics.cad_dimension_audit import audit_dimension_rows as build_dimension_audit_rows
from cad.semantics.cad_text_tables import aligned_text_grid_rows as build_aligned_text_grid_rows
from cad.core.cad_common import finite_number
from cad.document.cad_document_contract import DocumentContext
from cad.backend.cad_ezdxf_engineering_rows import (
    ezdxf_leader_association_rows,
    ezdxf_material_region_rows,
    ezdxf_space_rows,
    ezdxf_title_block_rows,
    ezdxf_wall_rows,
)
from cad.raster.cad_ezdxf_raster_rows import ezdxf_raster_reference_rows, ezdxf_raster_text_rows
from cad.backend.cad_ezdxf_rows import iter_ezdxf_rows as iter_ezdxf_table_rows
from cad.semantics.cad_grid_axes import detect_grid_axes as build_grid_axes
from cad.semantics.cad_layer_roles import classify_layer_role
from cad.semantics.cad_openings import opening_analysis as build_opening_analysis
from cad.document.cad_units import drawing_unit_resolution
from cad.application.cad_row_analysis import CadRowAnalysisMixin
from cad.quantity.cad_spec_quantities import build_spec_takeoff_rows
from cad.backend.cad_step_rows import iter_step_rows
from cad.backend.cad_mesh_rows import iter_mesh_rows


SceneBuilder = Callable[[DocumentContext], dict[str, Any]]
EntityIdentity = Callable[..., str]
RowHandler = Callable[[DocumentContext], Iterator[dict[str, Any]]]


class CadRowRouter(CadRowAnalysisMixin):
    """Routes governed CAD tables and owns cross-table analysis orchestration."""

    def __init__(
        self,
        *,
        parser_version: str,
        scene_builder: SceneBuilder,
        entity_identity: EntityIdentity,
    ) -> None:
        self._parser_version = parser_version
        self._scene_builder = scene_builder
        self._entity_identity = entity_identity
        self._handlers: dict[str, RowHandler] = {
            "semantic_profile": self.semantic_profile_rows,
            "spatial_evidence": self.spatial_evidence_rows,
            "topology_evidence": self.topology_evidence_rows,
            "symbol_candidates": self.symbol_candidate_rows,
            "quantity_coverage": self.quantity_coverage_rows,
            "quantity_primitives": self.quantity_primitive_rows,
            "takeoff_summary": self.takeoff_summary_rows,
            "spaces": self.space_rows,
            "title_blocks": self.title_block_rows,
            "annotation_specs": self.annotation_spec_rows,
            "leader_associations": self.leader_association_rows,
            "scene_manifest": self.scene_manifest_rows,
            "scene_chunks": self.scene_chunk_rows,
            "walls": self.wall_rows,
            "spec_takeoff": self.spec_takeoff_rows,
            "raster_references": self.raster_reference_rows,
            "raster_texts": self.raster_text_rows,
            "grid_axes": self.grid_axis_rows,
            "material_regions": self.material_region_rows,
            "text_grids": self.text_grid_rows,
            "dimension_audit": self.dimension_audit_rows,
            "openings": self.opening_rows,
            "opening_types": self.opening_type_rows,
        }

    def iter_rows(self, context: DocumentContext, table: str) -> Iterator[dict[str, Any]]:
        if context.backend == "step_spf":
            yield from iter_step_rows(context, table, parser_version=self._parser_version)
            return
        if context.backend in {"mesh_stl", "mesh_obj", "mesh_ply", "mesh_gltf"}:
            yield from iter_mesh_rows(context, table, parser_version=self._parser_version)
            return
        derived_handler = self._handlers.get(table)
        if derived_handler is not None:
            yield from derived_handler(context)
            return
        if context.backend != "ezdxf":
            raise ValueError(f"Unsupported canonical CAD backend: {context.backend}")
        yield from iter_ezdxf_table_rows(
            context,
            table,
            parser_version=self._parser_version,
            scene_builder=self._scene_builder,
        )

    def space_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        if context.backend != "ezdxf":
            return
        yield from ezdxf_space_rows(
            context,
            self.text_rows(context),
        )

    def title_block_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        if context.backend != "ezdxf":
            return
        yield from ezdxf_title_block_rows(
            context,
            self.text_rows(context),
        )

    def annotation_spec_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        yield from build_annotation_spec_rows(
            self.text_rows(context),
            context.source_sha256,
            context.drawing_id,
        )

    def leader_association_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        if context.backend != "ezdxf":
            return
        yield from ezdxf_leader_association_rows(
            context,
            self.text_rows(context),
            self.iter_rows(context, "entities"),
            self._entity_identity,
        )

    def wall_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        yield from ezdxf_wall_rows(
            context,
            self.iter_rows(context, "entities"),
        )

    def spec_takeoff_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        text_rows = self.text_rows(context)
        specs = list(build_annotation_spec_rows(
            text_rows,
            context.source_sha256,
            context.drawing_id,
        ))
        known_sources = {str(spec.get("sourceEntityId") or "") for spec in specs}
        leader_rows = list(self.leader_association_rows(context)) if context.backend == "ezdxf" else []
        effective_leader_rows: list[dict[str, Any]] = []
        for row in leader_rows:
            annotation_id = str(row.get("annotationEntityId") or "")
            annotation_text = str(row.get("annotationText") or "")
            pseudo_source = annotation_id or (f"leader:{row.get('leaderEntityId')}" if annotation_text else "")
            if annotation_text and (not annotation_id or annotation_id not in known_sources) and pseudo_source:
                synthetic_specs = build_annotation_spec_rows(
                    [{
                        "entityId": pseudo_source,
                        "handle": row.get("leaderHandle"),
                        "layer": row.get("targetLayer"),
                        "containerName": row.get("containerName"),
                        "plainText": annotation_text,
                    }],
                    context.source_sha256,
                    context.drawing_id,
                )
                for spec in synthetic_specs:
                    specs.append(spec)
                    known_sources.add(pseudo_source)
            if pseudo_source:
                effective_leader_rows.append({**row, "annotationEntityId": pseudo_source})
        leader_rows = effective_leader_rows
        spatial_rows, _summary = self.spatial_evidence_analysis(context)
        quantity_rows, _coverage = self.quantity_analysis(context)
        yield from build_spec_takeoff_rows(
            specs,
            leader_rows,
            spatial_rows,
            quantity_rows,
            source_sha256=context.source_sha256,
            drawing_id=context.drawing_id,
            layer_spec_rollups=True,
        )

    def raster_reference_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        if context.backend != "ezdxf":
            return
        yield from ezdxf_raster_reference_rows(context)

    def raster_text_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        if context.backend != "ezdxf":
            return
        yield from ezdxf_raster_text_rows(context)

    def grid_axis_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        if context.backend != "ezdxf":
            return
        text_rows = self.text_rows(context)
        labels = [row for row in text_rows if str(row.get("textRole") or "") == "axis_label"]
        if not labels:
            return
        heights = sorted(
            value for value in (finite_number(row.get("height")) for row in text_rows)
            if value is not None and value > 0.0
        )
        median_height = heights[len(heights) // 2] if heights else 1.0
        candidate_rows = [
            row for row in self.iter_rows(context, "entities")
            if str(row.get("entityType") or "") in {"LINE", "LWPOLYLINE", "POLYLINE"}
            and classify_layer_role(str(row.get("layer") or "")) == "axis_grid"
        ]
        yield from build_grid_axes(
            candidate_rows,
            labels,
            tolerance=max(median_height, 1.0),
            source_sha256=context.source_sha256,
            drawing_id=context.drawing_id,
        )

    def material_region_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        if context.backend != "ezdxf":
            return
        yield from ezdxf_material_region_rows(context)

    def text_grid_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        yield from build_aligned_text_grid_rows(
            self.text_rows(context),
            context.source_sha256,
            context.drawing_id,
        )

    def dimension_audit_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        dimension_rows = list(self.iter_rows(context, "dimensions"))
        if not dimension_rows:
            return
        yield from build_dimension_audit_rows(
            dimension_rows,
            context.source_sha256,
            context.drawing_id,
        )

    def opening_analysis(
        self, context: DocumentContext
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        if context.cached_opening_analysis is None:
            specs = list(build_annotation_spec_rows(
                self.text_rows(context),
                context.source_sha256,
                context.drawing_id,
            ))
            opening_specs = [row for row in specs if row.get("specKind") == "door_window_tag"]
            context.cached_opening_analysis = build_opening_analysis(
                self.iter_rows(context, "entities"),
                opening_specs,
                list(self.leader_association_rows(context)) if opening_specs else [],
                self.spatial_evidence_analysis(context)[0] if opening_specs else [],
                drawing_unit_resolution(context).get("scaleToMeters"),
                context.source_sha256,
                context.drawing_id,
            )
        return context.cached_opening_analysis

    def opening_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        rows, _summary = self.opening_analysis(context)
        yield from rows

    def opening_type_rows(self, context: DocumentContext) -> Iterator[dict[str, Any]]:
        _rows, summary = self.opening_analysis(context)
        yield from summary
