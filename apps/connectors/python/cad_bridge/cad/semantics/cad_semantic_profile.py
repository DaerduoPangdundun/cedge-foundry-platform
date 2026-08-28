from __future__ import annotations

from typing import Any

from cad.document.cad_document_contract import DocumentContext
from cad.semantics.cad_semantic_inventory import build_semantic_inventory, semantic_inventory_coverage
from cad.semantics.cad_semantic_observations import semantic_observations
from cad.semantics.cad_semantic_projection import semantic_profile_projection


def build_semantic_profile_row(
    context: DocumentContext,
    *,
    schema_version: str,
    relationship_summary: dict[str, Any],
    topology_summary: dict[str, Any],
) -> dict[str, Any]:
    """Compose backend observations, bounded inventory, and governed analyses."""
    inventory = build_semantic_inventory(semantic_observations(context))
    coverage = semantic_inventory_coverage(
        inventory,
        relationship_summary,
        topology_summary,
    )
    return semantic_profile_projection(
        context,
        schema_version=schema_version,
        inventory=inventory,
        relationship_summary=relationship_summary,
        topology_summary=topology_summary,
        coverage=coverage,
    )


__all__ = ["build_semantic_profile_row", "semantic_observations"]
