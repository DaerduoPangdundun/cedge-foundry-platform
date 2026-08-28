from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from cad.document.cad_document_contract import DocumentContext
from cad.geometry.cad_planar_geometry import point
from cad.topology.cad_topology import topology_component_rows as build_topology_component_rows


def block_definition_base_points(context: DocumentContext) -> dict[str, tuple[float, float]]:
    if context.backend != "ezdxf":
        raise ValueError(f"Unsupported canonical CAD backend: {context.backend}")
    result: dict[str, tuple[float, float]] = {}
    for block in context.doc.blocks:
        if bool(getattr(block, "is_any_layout", False)):
            continue
        base_point = point(getattr(block, "base_point", None))
        if base_point is not None:
            result[str(block.name)] = (base_point[0], base_point[1])
    return result


def topology_component_rows_for_context(
    context: DocumentContext,
    entity_rows: Iterable[dict[str, Any]],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Cache topology components shared by evidence rows and semantic summaries."""
    if context.cached_topology_analysis is None:
        context.cached_topology_analysis = build_topology_component_rows(
            entity_rows,
            block_definition_base_points(context),
        )
    return context.cached_topology_analysis
