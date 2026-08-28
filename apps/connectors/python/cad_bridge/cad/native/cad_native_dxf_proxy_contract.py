from __future__ import annotations

from typing import Any


PROXY_INTEGER_FIELDS = (
    "proxyEntityCount", "proxyGraphicsDeclaredBytes", "proxyGraphicsChunkBytes",
    "proxyEntityDataDeclaredBytes", "proxyEntityDataChunkBytes",
    "proxyObjectIdCount", "invalidProxyEvidenceCount",
)


def validate_proxy_invariants(report: dict[str, Any]) -> None:
    if report["proxyEntityCount"] != report["entityTypeCounts"].get("ACAD_PROXY_ENTITY", 0):
        raise RuntimeError("CAD native DXF scan proxy entity count is inconsistent.")
    if report["invalidProxyEvidenceCount"] != 0:
        raise RuntimeError("CAD native DXF scan proxy evidence is invalid.")
