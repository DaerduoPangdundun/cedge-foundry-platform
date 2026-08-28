from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from typing import Any

from cad.core.cad_common import canonical_json, finite_number
from cad.quantity.cad_quantity_contract import QUANTITY_PRIMITIVE_METHOD_VERSION, quantity_row


MAX_ROLLUP_EVIDENCE_ENTITY_IDS = 50
MAX_ROLLUP_DEFINITION_PATHS = 20


@dataclass
class NestedQuantityRollup:
    exemplar: dict[str, Any]
    source_value: float = 0.0
    normalized_value: float = 0.0
    normalized_complete: bool = True
    source_primitive_count: int = 0
    entity_ids: list[str] = field(default_factory=list)
    definition_paths: set[tuple[str, ...]] = field(default_factory=set)
    definition_paths_truncated: bool = False
    minimum_nesting_depth: int | None = None
    maximum_nesting_depth: int = 0


class NestedQuantityRollupAccumulator:
    def __init__(self) -> None:
        self.groups: dict[tuple[Any, ...], NestedQuantityRollup] = {}

    @property
    def row_count(self) -> int:
        return len(self.groups)

    @property
    def source_primitive_count(self) -> int:
        return sum(group.source_primitive_count for group in self.groups.values())

    def absorb(self, rows: list[dict[str, Any]]) -> None:
        for row in rows:
            key = self._key(row)
            group = self.groups.setdefault(key, NestedQuantityRollup(exemplar=row))
            group.source_value += finite_number(row.get("sourceValue")) or 0.0
            normalized = finite_number(row.get("normalizedValue"))
            if normalized is None:
                group.normalized_complete = False
            else:
                group.normalized_value += normalized
            group.source_primitive_count += 1
            if len(group.entity_ids) < MAX_ROLLUP_EVIDENCE_ENTITY_IDS:
                group.entity_ids.append(str(row.get("entityId") or ""))
            try:
                evidence = json.loads(str(row.get("evidenceJson") or "{}"))
            except json.JSONDecodeError:
                evidence = {}
            path = evidence.get("definitionPath")
            if isinstance(path, list):
                normalized_path = tuple(str(item) for item in path)
                if normalized_path not in group.definition_paths:
                    if len(group.definition_paths) < MAX_ROLLUP_DEFINITION_PATHS:
                        group.definition_paths.add(normalized_path)
                    else:
                        group.definition_paths_truncated = True
            depth = int(finite_number(evidence.get("nestingDepth")) or 0)
            group.minimum_nesting_depth = (
                depth
                if group.minimum_nesting_depth is None
                else min(group.minimum_nesting_depth, depth)
            )
            group.maximum_nesting_depth = max(group.maximum_nesting_depth, depth)

    def rows(self, source_sha256: str, drawing_id: str) -> list[dict[str, Any]]:
        return [
            self._row(source_sha256, drawing_id, key, self.groups[key])
            for key in sorted(self.groups, key=lambda value: tuple(str(item) for item in value))
        ]

    @staticmethod
    def _key(row: dict[str, Any]) -> tuple[Any, ...]:
        return tuple(row.get(field) for field in (
            "sourceInstanceEntityId", "containerType", "containerName", "layer",
            "entityType", "definitionName", "quantityKind", "calculation",
            "normalizedUnit", "sourceUnitCode",
        ))

    @staticmethod
    def _row(
        source_sha256: str,
        drawing_id: str,
        key: tuple[Any, ...],
        group: NestedQuantityRollup,
    ) -> dict[str, Any]:
        exemplar = group.exemplar
        digest = hashlib.sha256(
            f"{source_sha256}:{canonical_json(list(key))}".encode("utf-8")
        ).hexdigest()[:32]
        entity_id = f"cad-nested-rollup:{digest}"
        evidence = {
            "sourceDrawingSha256": source_sha256,
            "sourceInstanceEntityId": exemplar.get("sourceInstanceEntityId"),
            "sourceCalculation": exemplar.get("calculation"),
            "sourcePrimitiveCount": group.source_primitive_count,
            "evidenceEntityIds": group.entity_ids,
            "evidenceTruncated": group.source_primitive_count > len(group.entity_ids),
            "definitionPaths": [list(path) for path in sorted(group.definition_paths)],
            "definitionPathsTruncated": group.definition_paths_truncated,
            "minimumNestingDepth": group.minimum_nesting_depth,
            "maximumNestingDepth": group.maximum_nesting_depth,
            "aggregationKeys": list(key[1:8]),
            "methodVersion": QUANTITY_PRIMITIVE_METHOD_VERSION,
            "nestedInsertExpansionApplied": True,
        }
        return quantity_row(
            drawing_id=drawing_id,
            source_sha256=source_sha256,
            entity_id=entity_id,
            source_instance_entity_id=str(exemplar.get("sourceInstanceEntityId") or ""),
            handle="",
            container_type=str(exemplar.get("containerType") or ""),
            container_name=str(exemplar.get("containerName") or ""),
            layer=str(exemplar.get("layer") or "0"),
            entity_type=str(exemplar.get("entityType") or "UNKNOWN"),
            definition_name=str(exemplar.get("definitionName") or ""),
            quantity_scope="nested_insert_definition_rollup",
            quantity_kind=str(exemplar.get("quantityKind") or ""),
            source_value=group.source_value,
            normalized_value=group.normalized_value if group.normalized_complete else None,
            normalized_unit=str(exemplar.get("normalizedUnit") or ""),
            unit_code=int(finite_number(exemplar.get("sourceUnitCode")) or 0),
            calculation=f"nested_rollup_{exemplar.get('calculation')}",
            geometry_source="recursive_nested_definition_quantity_rollup",
            evidence=evidence,
        )
