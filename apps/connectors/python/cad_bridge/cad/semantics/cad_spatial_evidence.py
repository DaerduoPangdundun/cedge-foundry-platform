from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from cad.semantics.cad_annotation_matching import spatial_association_analysis
from cad.semantics.cad_spatial_evidence_rows import spatial_evidence_rows_from_candidates
from cad.semantics.cad_spatial_evidence_summary import summarize_spatial_evidence


def build_spatial_evidence_rows(
    drawing_id: str,
    source_sha256: str,
    entity_rows: Iterable[dict[str, Any]],
    text_rows: Iterable[dict[str, Any]],
) -> list[dict[str, Any]]:
    candidates, _coverage = spatial_association_analysis(entity_rows, text_rows)
    return spatial_evidence_rows_from_candidates(drawing_id, source_sha256, candidates)


def spatial_evidence_analysis(
    *,
    drawing_id: str,
    source_sha256: str,
    entity_rows: Iterable[dict[str, Any]],
    text_rows: Iterable[dict[str, Any]],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    texts = list(text_rows)
    candidates, selection_coverage = spatial_association_analysis(entity_rows, texts)
    rows = spatial_evidence_rows_from_candidates(drawing_id, source_sha256, candidates)
    non_empty_annotation_count = sum(
        1 for row in texts if str(row.get("plainText") or "").strip()
    )
    return rows, summarize_spatial_evidence(
        rows,
        non_empty_annotation_count,
        selection_coverage,
    )


__all__ = ["build_spatial_evidence_rows", "spatial_evidence_analysis"]
