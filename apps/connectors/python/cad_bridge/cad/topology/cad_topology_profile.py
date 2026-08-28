from __future__ import annotations

from collections.abc import Iterable, Iterator
from typing import Any

from cad.document.cad_document_contract import DocumentContext
from cad.topology.cad_topology_context import topology_component_rows_for_context
from cad.topology.cad_topology_evidence_rows import project_topology_evidence_rows
from cad.topology.cad_topology_summary import summarize_topology_relations


def topology_component_rows(
    context: DocumentContext,
    entity_rows: Iterable[dict[str, Any]],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    return topology_component_rows_for_context(context, entity_rows)


def topology_evidence_rows(
    context: DocumentContext,
    entity_rows: Iterable[dict[str, Any]],
) -> Iterator[dict[str, Any]]:
    component_rows, _metadata = topology_component_rows_for_context(context, entity_rows)
    yield from project_topology_evidence_rows(context, component_rows)


def topology_relation_summary(
    context: DocumentContext,
    entity_rows: Iterable[dict[str, Any]],
) -> dict[str, Any]:
    component_rows, metadata = topology_component_rows_for_context(context, entity_rows)
    return summarize_topology_relations(component_rows, metadata)
