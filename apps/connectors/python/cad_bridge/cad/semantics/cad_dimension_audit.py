from __future__ import annotations

import hashlib
from typing import Any

from cad.core.cad_common import canonical_json, finite_number, normalize_string
from cad.semantics.cad_dimension_scale_evidence import DIMENSION_TEXT_OVERRIDE_NUMBER

DIMENSION_AUDIT_METHOD_VERSION = "override-vs-measurement-v1"
RELATIVE_TOLERANCE = 0.02


def audit_dimension_rows(
    dimension_rows: list[dict[str, Any]],
    source_sha256: str,
    drawing_id: str,
) -> list[dict[str, Any]]:
    """Flag dimensions whose text override contradicts the measured geometry.

    A dimension whose override states a length that differs from the actual
    geometric measurement by more than 2 percent is a drawing-quality risk for
    any downstream quantity takeoff that trusts annotated values.
    """
    rows: list[dict[str, Any]] = []
    for row in dimension_rows:
        raw_text = str(row.get("text") or "")
        if not raw_text.strip() or "<>" in raw_text:
            continue
        match = DIMENSION_TEXT_OVERRIDE_NUMBER.search(raw_text.replace(",", ""))
        if match is None:
            continue
        try:
            annotated = float(match.group())
        except ValueError:
            continue
        measured = finite_number(row.get("measurement"))
        if measured is None or abs(measured) < 1e-9 or annotated <= 0.0:
            continue
        difference = abs(annotated - abs(measured))
        tolerance = max(abs(measured), abs(annotated)) * RELATIVE_TOLERANCE
        if difference <= max(tolerance, 1e-9):
            continue
        ratio_pct = round(difference / abs(measured) * 100.0, 3)
        entity_id = str(row.get("entityId") or "")
        audit_id = "cad-dim-audit:" + hashlib.sha256(
            f"{source_sha256}:{entity_id}".encode("utf-8")
        ).hexdigest()[:32]
        evidence = {
            "sourceDrawingSha256": source_sha256,
            "dimensionEntityId": entity_id,
            "handle": row.get("handle"),
            "layer": row.get("layer"),
            "rawOverrideText": raw_text[:120],
            "annotatedValue": annotated,
            "measuredValue": measured,
            "relativeTolerance": RELATIVE_TOLERANCE,
            "methodVersion": DIMENSION_AUDIT_METHOD_VERSION,
        }
        rows.append({
            "auditId": audit_id,
            "drawingId": drawing_id,
            "dimensionEntityId": entity_id,
            "handle": str(row.get("handle") or ""),
            "layer": normalize_string(str(row.get("layer") or "0")),
            "containerName": str(row.get("containerName") or ""),
            "dimensionType": row.get("dimensionType"),
            "annotatedValue": round(annotated, 6),
            "measuredValue": round(measured, 6),
            "differenceRaw": round(difference, 6),
            "deviationPct": ratio_pct,
            "severity": "major" if ratio_pct > 10.0 else "minor",
            "methodVersion": DIMENSION_AUDIT_METHOD_VERSION,
            "evidenceJson": canonical_json(evidence),
        })
    rows.sort(key=lambda row: (-row["deviationPct"], row["auditId"]))
    return rows
