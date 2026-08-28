from __future__ import annotations

import math
from collections.abc import Callable, Iterable, Iterator
from typing import Any

from cad.core.cad_common import finite_number, scalar
from cad.document.cad_document_contract import DocumentContext
from cad.document.cad_ezdxf_document import entity_containers
from cad.backend.cad_ezdxf_geometry import entity_bounds
from cad.backend.cad_ezdxf_leader_sources import collect_ezdxf_leader_sources
from cad.semantics.cad_layer_roles import classify_layer_role
from cad.semantics.cad_leader_contract import LEADER_TARGET_CANDIDATE_TYPES
from cad.semantics.cad_leader_evidence import detect_leader_associations
from cad.semantics.cad_material_regions import material_region_rows
from cad.geometry.cad_region_assembly import assemble_region_outlines
from cad.semantics.cad_spaces import detect_space_rows
from cad.semantics.cad_title_block import detect_title_block
from cad.document.cad_units import drawing_unit_resolution
from cad.semantics.cad_walls import detect_wall_rows


EntityIdentity = Callable[..., str]


def ezdxf_material_region_rows(context: DocumentContext) -> Iterator[dict[str, Any]]:
    if context.backend != "ezdxf":
        return
    yield from material_region_rows(
        entity_containers(context.doc),
        drawing_unit_resolution(context)["scaleToMeters"],
        context.source_sha256,
        context.drawing_id,
    )


def _exploded_line_segments(context: DocumentContext) -> list[tuple[tuple[float, float], tuple[float, float]]]:
    """Collect LINE segments so rooms exploded into bare lines still assemble."""
    segments: list[tuple[tuple[float, float], tuple[float, float]]] = []
    for _container_type, _container_name, entity in entity_containers(context.doc):
        try:
            if entity.dxftype() != "LINE":
                continue
            start = entity.dxf.start
            end = entity.dxf.end
        except Exception:
            continue
        sx, sy = finite_number(start[0]), finite_number(start[1])
        ex, ey = finite_number(end[0]), finite_number(end[1])
        if None in (sx, sy, ex, ey):
            continue
        segments.append(((float(sx), float(sy)), (float(ex), float(ey))))
    return segments


def ezdxf_space_rows(
    context: DocumentContext,
    text_rows: list[dict[str, Any]],
) -> Iterator[dict[str, Any]]:
    if context.backend != "ezdxf":
        return
    resolution = drawing_unit_resolution(context)
    assembled = [
        outline
        for outline in assemble_region_outlines(_exploded_line_segments(context))
        if len(outline) >= 3
    ]
    yield from detect_space_rows(
        entity_containers(context.doc),
        text_rows,
        resolution["scaleToMeters"],
        resolution["unitSource"],
        context.source_sha256,
        context.drawing_id,
        extra_closed_polygons=assembled,
    )


def ezdxf_title_block_rows(
    context: DocumentContext,
    text_rows: list[dict[str, Any]],
) -> Iterator[dict[str, Any]]:
    if context.backend != "ezdxf":
        return
    sheet_bounds = ezdxf_sheet_bounds(context)
    if sheet_bounds is None:
        return
    row = detect_title_block(
        sheet_bounds,
        text_rows,
        context.source_sha256,
        context.drawing_id,
    )
    if row is not None:
        yield row


def ezdxf_leader_association_rows(
    context: DocumentContext,
    text_rows: list[dict[str, Any]],
    entity_rows: Iterable[dict[str, Any]],
    identity_for: EntityIdentity,
) -> Iterator[dict[str, Any]]:
    if context.backend != "ezdxf":
        return
    leaders = collect_ezdxf_leader_sources(
        entity_containers(context.doc),
        lambda container_type, container_name, entity: identity_for(
            context, container_type, container_name, entity
        ),
    )
    if not leaders:
        return
    target_rows = [
        row
        for row in entity_rows
        if str(row.get("entityType") or "") in LEADER_TARGET_CANDIDATE_TYPES
    ]
    heights = sorted(
        value
        for value in (finite_number(row.get("height")) for row in text_rows)
        if value is not None and value > 0.0
    )
    median_height = heights[len(heights) // 2] if heights else 1.0
    yield from detect_leader_associations(
        leaders,
        text_rows,
        target_rows,
        max(median_height, 1.0),
        context.source_sha256,
        context.drawing_id,
    )


def ezdxf_wall_rows(
    context: DocumentContext,
    entity_rows: Iterable[dict[str, Any]],
) -> Iterator[dict[str, Any]]:
    if context.backend != "ezdxf":
        return
    resolution = drawing_unit_resolution(context)
    scale_to_meters = resolution["scaleToMeters"]
    if scale_to_meters is None:
        return
    candidate_rows = [
        row
        for row in entity_rows
        if str(row.get("entityType") or "") in {"LINE", "LWPOLYLINE", "POLYLINE"}
        and classify_layer_role(str(row.get("layer") or "")) == "wall"
    ]
    yield from detect_wall_rows(
        candidate_rows,
        scale_to_meters,
        context.source_sha256,
        context.drawing_id,
    )


def ezdxf_sheet_bounds(
    context: DocumentContext,
) -> tuple[float, float, float, float] | None:
    min_x = min_y = math.inf
    max_x = max_y = -math.inf
    for _container_type, _container_name, entity in entity_containers(context.doc):
        bounds = entity_bounds(entity)
        if any(value is None for value in bounds):
            continue
        numeric_bounds = tuple(float(value) for value in bounds)
        if max(abs(value) for value in numeric_bounds) >= 1e11:
            continue
        min_x, min_y = min(min_x, numeric_bounds[0]), min(min_y, numeric_bounds[1])
        max_x, max_y = max(max_x, numeric_bounds[2]), max(max_y, numeric_bounds[3])
    header = context.doc.header
    for value in (scalar(header.get("$EXTMIN")), scalar(header.get("$EXTMAX"))):
        if not isinstance(value, (list, tuple)) or len(value) < 2:
            continue
        x, y = finite_number(value[0]), finite_number(value[1])
        if x is None or y is None or abs(x) >= 1e11 or abs(y) >= 1e11:
            continue
        min_x, min_y = min(min_x, x), min(min_y, y)
        max_x, max_y = max(max_x, x), max(max_y, y)
    if not all(math.isfinite(value) for value in (min_x, min_y, max_x, max_y)):
        return None
    return min_x, min_y, max_x, max_y
