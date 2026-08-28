from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from cad.document.cad_ezdxf_document import entity_containers


@dataclass(frozen=True)
class CanonicalDocumentAudit:
    fix_count: int
    removed_entity_count: int
    error_count: int
    diagnostics: list[str]


def _entity_count(doc: Any) -> int:
    return sum(1 for _container_type, _container_name, _entity in entity_containers(doc))


def audit_canonical_document(doc: Any) -> CanonicalDocumentAudit:
    """Apply ezdxf's canonical repairs and reject unresolved audit errors."""
    before_count = _entity_count(doc)
    auditor = doc.audit()
    after_count = _entity_count(doc)
    fix_count = len(auditor.fixes)
    error_count = len(auditor.errors)
    removed_entity_count = max(0, before_count - after_count)
    if error_count:
        samples = "; ".join(str(issue.message) for issue in auditor.errors[:5])
        raise RuntimeError(
            f"Canonical DXF audit left {error_count} unresolved error(s): {samples}"
        )
    diagnostics = []
    if fix_count:
        diagnostics.append(
            "Canonical DXF audit applied "
            f"{fix_count} repair(s) and removed {removed_entity_count} invalid entity record(s)."
        )
    return CanonicalDocumentAudit(
        fix_count=fix_count,
        removed_entity_count=removed_entity_count,
        error_count=error_count,
        diagnostics=diagnostics,
    )
