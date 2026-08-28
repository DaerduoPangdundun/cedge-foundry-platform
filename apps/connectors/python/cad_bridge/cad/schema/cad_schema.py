from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any

from cad.schema.cad_schema_analysis import ANALYSIS_SCHEMAS
from cad.schema.cad_schema_core import CORE_SCHEMAS
from cad.schema.cad_schema_engineering import ENGINEERING_SCHEMAS
from cad.schema.cad_schema_exchange import EXCHANGE_SCHEMAS
from cad.schema.cad_schema_field import SUPPORTED_FIELD_TYPES, field
from cad.schema.cad_schema_grid import GRID_SCHEMAS
from cad.schema.cad_schema_mesh import MESH_SCHEMAS
from cad.schema.cad_schema_quantity import QUANTITY_SCHEMAS
from cad.schema.cad_schema_proxy import PROXY_SCHEMAS
from cad.schema.cad_schema_scene import SCENE_SCHEMAS
from cad.schema.cad_schema_semantics import SEMANTIC_SCHEMAS


SCHEMA_VERSION = "2026-08-24.cad-schema.v38"
TABLE_NAMES = (
    "drawings",
    "layers",
    "blocks",
    "entities",
    "native_entity_index",
    "proxy_entities",
    "exchange_entities",
    "exchange_entity_references",
    "mesh_vertices",
    "mesh_facets",
    "texts",
    "dimensions",
    "inserts",
    "xrefs",
    "spaces",
    "title_blocks",
    "annotation_specs",
    "leader_associations",
    "walls",
    "spec_takeoff",
    "raster_references",
    "raster_texts",
    "grid_axes",
    "material_regions",
    "text_grids",
    "dimension_audit",
    "openings",
    "opening_types",
    "scene_manifest",
    "scene_chunks",
    "semantic_profile",
    "spatial_evidence",
    "topology_evidence",
    "symbol_candidates",
    "quantity_coverage",
    "quantity_primitives",
    "takeoff_summary",
)


def assemble_schemas(
    groups: Iterable[Mapping[str, list[dict[str, Any]]]],
) -> dict[str, list[dict[str, Any]]]:
    merged: dict[str, list[dict[str, Any]]] = {}
    for group in groups:
        duplicates = set(merged).intersection(group)
        if duplicates:
            raise RuntimeError(f"Duplicate CAD schema tables: {sorted(duplicates)}")
        merged.update(group)

    missing = set(TABLE_NAMES).difference(merged)
    extra = set(merged).difference(TABLE_NAMES)
    if missing or extra:
        raise RuntimeError(
            f"CAD schema registry mismatch: missing={sorted(missing)} extra={sorted(extra)}"
        )

    for table_name in TABLE_NAMES:
        fields = merged[table_name]
        names = [str(item.get("name") or "") for item in fields]
        duplicate_fields = sorted({name for name in names if names.count(name) > 1})
        if not fields or any(not name for name in names) or duplicate_fields:
            raise RuntimeError(
                f"Invalid CAD schema fields for {table_name}: duplicates={duplicate_fields}"
            )
        invalid_types = sorted({
            str(item.get("type") or "")
            for item in fields
            if item.get("type") not in SUPPORTED_FIELD_TYPES
        })
        if invalid_types:
            raise RuntimeError(f"Invalid CAD schema types for {table_name}: {invalid_types}")
        if any(item.get("sourceField") != item.get("name") for item in fields):
            raise RuntimeError(f"CAD schema sourceField mismatch for {table_name}")

    return {table_name: merged[table_name] for table_name in TABLE_NAMES}


SCHEMAS = assemble_schemas((
    CORE_SCHEMAS,
    PROXY_SCHEMAS,
    EXCHANGE_SCHEMAS,
    MESH_SCHEMAS,
    ENGINEERING_SCHEMAS,
    GRID_SCHEMAS,
    SCENE_SCHEMAS,
    ANALYSIS_SCHEMAS,
    SEMANTIC_SCHEMAS,
    QUANTITY_SCHEMAS,
))


__all__ = ["SCHEMA_VERSION", "TABLE_NAMES", "SCHEMAS", "assemble_schemas", "field"]
