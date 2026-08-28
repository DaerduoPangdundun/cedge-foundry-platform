from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from cad.scene.cad_scene_contract import SCENE_UNSUPPORTED_SAMPLE_HANDLE_BUDGET


@dataclass(frozen=True)
class SceneIntegrity:
    supported_record_count: int
    unsupported_record_count: int
    accounted_record_count: int
    supported_block_record_count: int
    unsupported_block_record_count: int
    accounted_block_record_count: int
    overall_entity_count: int
    overall_supported_record_count: int
    overall_unsupported_record_count: int
    issues: list[str]

    @property
    def status(self) -> str:
        return "complete" if not self.issues else "partial"


def ranked_unsupported(
    counter: dict[str, int],
    sample_handles: dict[str, list[str]],
) -> list[dict[str, Any]]:
    return [
        {
            "entityType": entity_type,
            "count": count,
            "sampleHandles": sample_handles.get(entity_type, [])[:SCENE_UNSUPPORTED_SAMPLE_HANDLE_BUDGET],
        }
        for entity_type, count in sorted(counter.items(), key=lambda item: (-item[1], item[0]))
    ]


def analyze_scene_integrity(
    *,
    supported_record_count: int,
    total_model_entity_count: int,
    unsupported_counter: dict[str, int],
    supported_block_record_count: int,
    total_block_entity_count: int,
    unsupported_block_counter: dict[str, int],
) -> SceneIntegrity:
    unsupported_record_count = sum(int(count) for count in unsupported_counter.values())
    accounted_record_count = supported_record_count + unsupported_record_count
    unsupported_block_record_count = sum(int(count) for count in unsupported_block_counter.values())
    accounted_block_record_count = supported_block_record_count + unsupported_block_record_count
    issues: list[str] = []
    if unsupported_record_count:
        issues.append(f"unsupported entities present: {unsupported_record_count}")
    if accounted_record_count != total_model_entity_count:
        issues.append(f"accounting mismatch: total={total_model_entity_count} accounted={accounted_record_count}")
    if unsupported_block_record_count:
        issues.append(f"unsupported block-definition entities present: {unsupported_block_record_count}")
    if accounted_block_record_count != total_block_entity_count:
        issues.append(
            f"block-definition accounting mismatch: total={total_block_entity_count} "
            f"accounted={accounted_block_record_count}"
        )
    return SceneIntegrity(
        supported_record_count=supported_record_count,
        unsupported_record_count=unsupported_record_count,
        accounted_record_count=accounted_record_count,
        supported_block_record_count=supported_block_record_count,
        unsupported_block_record_count=unsupported_block_record_count,
        accounted_block_record_count=accounted_block_record_count,
        overall_entity_count=total_model_entity_count + total_block_entity_count,
        overall_supported_record_count=supported_record_count + supported_block_record_count,
        overall_unsupported_record_count=unsupported_record_count + unsupported_block_record_count,
        issues=issues,
    )
