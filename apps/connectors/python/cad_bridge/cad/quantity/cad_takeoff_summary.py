from __future__ import annotations

import hashlib
from collections.abc import Iterable, Iterator
from typing import Any

from cad.core.cad_common import canonical_json, finite_number
from cad.quantity.cad_quantity_contract import TAKEOFF_SUMMARY_METHOD_VERSION


def takeoff_summary_rows(
    *,
    drawing_id: str,
    source_sha256: str,
    quantity_rows: Iterable[dict[str, Any]],
) -> Iterator[dict[str, Any]]:
    groups: dict[tuple[str, ...], dict[str, Any]] = {}
    for row in quantity_rows:
        key = (
            str(row.get("containerType") or ""),
            str(row.get("containerName") or ""),
            str(row.get("layer") or "0"),
            str(row.get("entityType") or "UNKNOWN"),
            str(row.get("definitionName") or ""),
            str(row.get("quantityScope") or ""),
            str(row.get("quantityKind") or ""),
            str(int(row.get("sourceUnitCode") or 0)),
            str(row.get("normalizedUnit") or ""),
            str(row.get("calculation") or ""),
        )
        group = groups.setdefault(key, {
            "itemCount": 0,
            "sourceValue": 0.0,
            "normalizedValue": 0.0,
            "normalizedAvailable": True,
            "evidenceCount": 0,
            "evidenceEntityIds": [],
        })
        group["itemCount"] += 1
        group["sourceValue"] += float(row.get("sourceValue") or 0.0)
        normalized = finite_number(row.get("normalizedValue"))
        if normalized is None:
            group["normalizedAvailable"] = False
        else:
            group["normalizedValue"] += normalized
        group["evidenceCount"] += 1
        if len(group["evidenceEntityIds"]) < 100:
            group["evidenceEntityIds"].append(str(row.get("entityId") or ""))

    for key in sorted(groups):
        (
            container_type,
            container_name,
            layer,
            entity_type,
            definition_name,
            quantity_scope,
            metric_kind,
            unit_code_text,
            normalized_unit,
            calculation,
        ) = key
        unit_code = int(unit_code_text)
        group = groups[key]
        summary_id = "cad-summary:" + hashlib.sha256(
            f"{source_sha256}:{'|'.join(key)}".encode("utf-8")
        ).hexdigest()[:32]
        yield {
            "summaryId": summary_id,
            "drawingId": drawing_id,
            "drawingSourceSha256": source_sha256,
            "containerType": container_type,
            "containerName": container_name,
            "layer": layer,
            "entityType": entity_type,
            "definitionName": definition_name,
            "quantityScope": quantity_scope,
            "metricKind": metric_kind,
            "sourceUnitCode": unit_code,
            "normalizedUnit": normalized_unit if group["normalizedAvailable"] else "",
            "itemCount": group["itemCount"],
            "sourceValue": group["sourceValue"],
            "normalizedValue": (
                group["normalizedValue"]
                if group["normalizedAvailable"]
                else None
            ),
            "evidenceCount": group["evidenceCount"],
            "evidenceEntityIdsJson": canonical_json(group["evidenceEntityIds"]),
            "evidenceTruncated": (
                group["evidenceCount"] > len(group["evidenceEntityIds"])
            ),
            "calculation": calculation,
            "methodVersion": TAKEOFF_SUMMARY_METHOD_VERSION,
        }
