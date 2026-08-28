from __future__ import annotations

from typing import Any, Callable, Iterable

from cad.core.cad_common import finite_number
from cad.backend.cad_ezdxf_mleader import mleader_annotation


def collect_ezdxf_leader_sources(
    entity_records: Iterable[tuple[str, str, Any]],
    identity_for: Callable[[str, str, Any], str],
) -> list[dict[str, Any]]:
    """Normalize LEADER and MULTILEADER entities into directed paths."""
    rows: list[dict[str, Any]] = []
    for container_type, container_name, entity in entity_records:
        try:
            entity_type = entity.dxftype()
            if entity_type == "LEADER":
                vertices = [tuple(vertex) for vertex in (entity.vertices or [])]
                if len(vertices) < 2:
                    continue
                rows.append({
                    "entityId": identity_for(container_type, container_name, entity),
                    "handle": str(getattr(entity.dxf, "handle", "") or ""),
                    "containerName": container_name,
                    "vertices": vertices,
                    "source": "LEADER",
                })
                continue
            if entity_type != "MULTILEADER":
                continue

            mleader_context = getattr(entity, "context", None)
            if mleader_context is None:
                continue
            leader_data_rows = list(getattr(mleader_context, "leaders", None) or [])
            tip: tuple[float, float] | None = None
            for leader_data in leader_data_rows:
                for line in list(getattr(leader_data, "lines", None) or []):
                    vertices = list(getattr(line, "vertices", None) or [])
                    if not vertices:
                        continue
                    tip_x = finite_number(vertices[0][0])
                    tip_y = finite_number(vertices[0][1])
                    if tip_x is not None and tip_y is not None:
                        tip = (tip_x, tip_y)
                        break
                if tip is not None:
                    break

            annotation = mleader_annotation(entity)
            if tip is None or annotation is None:
                continue
            entity_id = identity_for(container_type, container_name, entity)
            rows.append({
                "entityId": entity_id,
                "handle": str(getattr(entity.dxf, "handle", "") or ""),
                "containerName": container_name,
                "vertices": [tip, annotation.anchor[:2]],
                "source": "MULTILEADER",
                "annotationTextOverride": annotation.text,
                "annotationEntityIdOverride": entity_id,
            })
        except Exception:
            continue
    return rows
