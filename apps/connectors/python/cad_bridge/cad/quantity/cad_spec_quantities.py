from __future__ import annotations

import hashlib
from typing import Any

from cad.core.cad_common import canonical_json
from cad.quantity.cad_layer_specs import LAYER_SPEC_METHOD_VERSION, layer_spec_groups
from cad.quantity.cad_spec_quantity_index import quantity_measures_by_entity

SPEC_TAKEOFF_METHOD_VERSION = "spec-annotation-entity-join-v3"
MAX_EVIDENCE_ENTITY_IDS = 50
GroupKey = tuple[str, float, float | None, str]


def build_spec_takeoff_rows(
    spec_rows: list[dict[str, Any]],
    leader_rows: list[dict[str, Any]],
    spatial_rows: list[dict[str, Any]],
    quantity_rows: list[dict[str, Any]],
    source_sha256: str,
    drawing_id: str,
    layer_spec_rollups: bool = False,
) -> list[dict[str, Any]]:
    """Join annotation specs with linked entities into takeoff rollups.

    Linkage sources: leader_associations (precise arrows), spatial_evidence
    (proximity), and layer names (``AI_DN150`` style whole-layer rollups that
    need no text label). A text-derived group always wins over the same layer
    key so the two sources never double-count identical entities.
    """
    targets_by_source: dict[str, dict[str, set[str]]] = {}
    for row in leader_rows:
        source = str(row.get("annotationEntityId") or "")
        target = str(row.get("targetEntityId") or "")
        if source and target:
            targets_by_source.setdefault(source, {}).setdefault("leader", set()).add(target)
    for row in spatial_rows:
        source = str(row.get("annotationEntityId") or "")
        subject = str(row.get("subjectEntityId") or "")
        if source and subject:
            targets_by_source.setdefault(source, {}).setdefault("spatial", set()).add(subject)

    quantities_by_entity = quantity_measures_by_entity(quantity_rows)
    groups: dict[GroupKey, list[str]] = {}
    for spec in spec_rows:
        key = (
            str(spec.get("specKind") or ""),
            float(spec.get("valuePrimary") or 0.0),
            _optional_float(spec.get("valueSecondary")),
            str(spec.get("unit") or ""),
        )
        source_id = str(spec.get("sourceEntityId") or "")
        if source_id:
            groups.setdefault(key, []).append(source_id)

    rows_out: list[dict[str, Any]] = []
    for key, spec_entity_ids in groups.items():
        linked_by_method: dict[str, set[str]] = {}
        for source_id in spec_entity_ids:
            for method, entity_ids in targets_by_source.get(source_id, {}).items():
                linked_by_method.setdefault(method, set()).update(entity_ids)
        all_linked: set[str] = set()
        for entity_ids in linked_by_method.values():
            all_linked.update(entity_ids)
        if not all_linked:
            continue
        aggregation = _aggregate(all_linked, quantities_by_entity)
        if not aggregation["measured"]:
            continue
        rows_out.append(_spec_row(
            key, aggregation, source_sha256, drawing_id, len(set(spec_entity_ids)),
            evidence={
                "linkedByLeader": sorted(linked_by_method.get("leader", set()))[:MAX_EVIDENCE_ENTITY_IDS],
                "linkedBySpatialProximity": sorted(linked_by_method.get("spatial", set()))[:MAX_EVIDENCE_ENTITY_IDS],
            },
        ))
    if layer_spec_rollups:
        rows_out.extend(_layer_spec_rows(groups, layer_spec_groups(quantity_rows), quantities_by_entity, source_sha256, drawing_id))
    rows_out.sort(key=lambda row: (row["specKind"], -row["itemCount"], row["specTakeoffId"]))
    return rows_out


def _layer_spec_rows(
    text_groups: dict[GroupKey, list[str]],
    spec_groups: dict[tuple[str, float, None, str], dict[str, Any]],
    quantities_by_entity: dict[str, dict[str, Any]],
    source_sha256: str,
    drawing_id: str,
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for key in sorted(spec_groups, key=lambda item: (-item[1], item[0], item[3])):
        if key in text_groups:
            continue
        group = spec_groups[key]
        aggregation = _aggregate(group["entityIds"], quantities_by_entity)
        if not aggregation["measured"]:
            continue
        rows.append(_spec_row(key, aggregation, source_sha256, drawing_id, 0, evidence={
            "source": "layer_name",
            "layerCounts": group["layerCounts"],
            "specMethodVersion": LAYER_SPEC_METHOD_VERSION,
        }))
    return rows


def _aggregate(entity_ids: set[str], quantities_by_entity: dict[str, dict[str, Any]]) -> dict[str, Any]:
    length_raw = area_raw = 0.0
    length_norm = area_norm = 0.0
    has_length = has_area = False
    lengths_complete = areas_complete = True
    counted = 0.0
    measured: list[str] = []
    for entity_id in sorted(entity_ids):
        measures = quantities_by_entity.get(entity_id, {})
        if measures.get("length"):
            length_raw += float(measures["length"])
            has_length = True
            normalized = measures.get("lengthNormalized")
            if normalized is None:
                lengths_complete = False
            else:
                length_norm += float(normalized)
            measured.append(entity_id)
        elif measures.get("area"):
            area_raw += float(measures["area"])
            has_area = True
            normalized = measures.get("areaNormalized")
            if normalized is None:
                areas_complete = False
            else:
                area_norm += float(normalized)
            measured.append(entity_id)
        elif measures.get("count"):
            counted += float(measures["count"])
            measured.append(entity_id)
    return {
        "lengthRaw": length_raw, "areaRaw": area_raw,
        "lengthNorm": length_norm, "areaNorm": area_norm,
        "hasLength": has_length, "hasArea": has_area,
        "lengthsComplete": lengths_complete, "areasComplete": areas_complete,
        "counted": counted, "measured": measured,
    }


def _spec_row(
    key: GroupKey,
    aggregation: dict[str, Any],
    source_sha256: str,
    drawing_id: str,
    linked_spec_count: int,
    evidence: dict[str, Any],
) -> dict[str, Any]:
    kind, primary, secondary, unit = key
    has_length = aggregation["hasLength"]
    has_area = aggregation["hasArea"]
    measured = aggregation["measured"]
    takeoff_id = "cad-spec-takeoff:" + hashlib.sha256(
        f"{source_sha256}:{drawing_id}:{kind}:{primary}:{secondary}:{unit}".encode("utf-8")
    ).hexdigest()[:32]
    payload = {
        **evidence,
        "measuredEntityIds": sorted(measured)[:MAX_EVIDENCE_ENTITY_IDS],
        "measuredTruncated": len(measured) > MAX_EVIDENCE_ENTITY_IDS,
        "normalizationSource": "quantity_primitive_normalized_value",
        "normalizedLengthsComplete": aggregation["lengthsComplete"] if has_length else None,
        "normalizedAreasComplete": aggregation["areasComplete"] if has_area else None,
        "methodVersion": SPEC_TAKEOFF_METHOD_VERSION,
    }
    return {
        "specTakeoffId": takeoff_id,
        "drawingId": drawing_id,
        "specKind": kind,
        "valuePrimary": primary,
        "valueSecondary": secondary,
        "unit": unit,
        "itemCount": len(measured),
        "linkedSpecCount": linked_spec_count,
        "lengthSumRaw": round(aggregation["lengthRaw"], 6) if has_length else None,
        "lengthSumNormalizedM": round(aggregation["lengthNorm"], 6) if has_length and aggregation["lengthsComplete"] else None,
        "areaSumNormalizedM2": round(aggregation["areaNorm"], 6) if has_area and aggregation["areasComplete"] else None,
        "countSum": aggregation["counted"],
        "methodVersion": SPEC_TAKEOFF_METHOD_VERSION,
        "evidenceJson": canonical_json(payload),
    }


def _optional_float(value: Any) -> float | None:
    try:
        return float(value) if value is not None else None
    except (TypeError, ValueError):
        return None
