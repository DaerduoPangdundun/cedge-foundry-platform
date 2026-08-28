from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable

from cad.document.cad_document_contract import DocumentContext
from cad.document.cad_ezdxf_document import entity_containers
from cad.scene.cad_scene_backend_records import ezdxf_scene_record


EzdxfEntityIdentity = Callable[[DocumentContext, str, str, Any], str]


@dataclass
class SceneRecordCollection:
    model_records: list[dict[str, Any]] = field(default_factory=list)
    block_records: list[dict[str, Any]] = field(default_factory=list)
    total_model_entities: int = 0
    total_block_entities: int = 0
    unsupported_counter: dict[str, int] = field(default_factory=dict)
    unsupported_samples: dict[str, list[str]] = field(default_factory=dict)
    unsupported_block_counter: dict[str, int] = field(default_factory=dict)
    unsupported_block_samples: dict[str, list[str]] = field(default_factory=dict)

    @property
    def next_record_index(self) -> int:
        return len(self.model_records) + len(self.block_records)


def _note_unsupported(
    counter: dict[str, int],
    samples: dict[str, list[str]],
    entity_type: str,
    handle: str,
) -> None:
    counter[entity_type] = counter.get(entity_type, 0) + 1
    entity_samples = samples.setdefault(entity_type, [])
    if len(entity_samples) < 32 and handle:
        entity_samples.append(handle)


def _collect_record(
    collection: SceneRecordCollection,
    *,
    container_type: str,
    entity_type: str,
    handle: str,
    record: dict[str, Any] | None,
) -> None:
    if container_type == "layout":
        collection.total_model_entities += 1
        if record is None:
            _note_unsupported(
                collection.unsupported_counter,
                collection.unsupported_samples,
                entity_type,
                handle,
            )
        else:
            collection.model_records.append(record)
        return
    collection.total_block_entities += 1
    if record is None:
        _note_unsupported(
            collection.unsupported_block_counter,
            collection.unsupported_block_samples,
            entity_type,
            handle,
        )
    else:
        collection.block_records.append(record)


def collect_scene_records(
    context: DocumentContext,
    identity_for_entity: EzdxfEntityIdentity,
) -> SceneRecordCollection:
    if context.backend != "ezdxf":
        raise ValueError(f"Unsupported canonical CAD backend: {context.backend}")
    return _collect_ezdxf_records(context, identity_for_entity)


def _modelspace_name(doc: Any) -> str:
    try:
        return str(doc.modelspace().name)
    except Exception:
        return "Model"


def _collect_ezdxf_records(
    context: DocumentContext,
    identity_for_entity: EzdxfEntityIdentity,
) -> SceneRecordCollection:
    collection = SceneRecordCollection()
    modelspace_name = _modelspace_name(context.doc)
    for container_type, container_name, entity in entity_containers(context.doc):
        if container_type == "layout" and container_name != modelspace_name:
            continue
        entity_type = entity.dxftype()
        handle = str(getattr(entity.dxf, "handle", "") or "")
        record = ezdxf_scene_record(
            context,
            collection.next_record_index,
            container_type,
            container_name,
            entity,
            identity_for_entity,
        )
        _collect_record(
            collection,
            container_type=container_type,
            entity_type=entity_type,
            handle=handle,
            record=record,
        )
    return collection
