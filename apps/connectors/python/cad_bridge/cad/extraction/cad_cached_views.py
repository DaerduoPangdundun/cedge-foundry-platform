from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from cad.core.cad_source_identity import source_content_sha256
from cad.document.cad_document_paths import SUPPORTED_EXTENSIONS, resolve_inside
from cad.extraction.cad_extraction_reuse import verified_existing_extraction
from cad.application.cad_operation_request import bounded_int, row_values, selected_fields
from cad.schema.cad_schema import SCHEMAS


def resolve_verified_extraction(
    request: dict[str, Any],
    tables: list[str],
    *,
    bridge_version: str,
) -> dict[str, Any] | None:
    """Verify prior extraction artifacts for a request without parsing it.

    The source path passes through the same containment and extension guards
    as a full load before its bytes are hashed, so a cache probe can never
    reach outside the governed source root.
    """
    try:
        _source_root, source_path = resolve_inside(
            str(request.get("sourceRoot") or ""),
            str(request.get("file") or ""),
            must_exist=True,
        )
        if not source_path.is_file() or source_path.suffix.lower() not in SUPPORTED_EXTENSIONS:
            return None
        artifact_root = Path(str(request.get("artifactRoot") or "")).expanduser().resolve()
        return verified_existing_extraction(
            artifact_root=artifact_root,
            source_sha256=source_content_sha256(source_path),
            tables=list(tables),
            bridge_version=bridge_version,
        )
    except (OSError, RuntimeError, ValueError, TypeError):
        return None


def cached_table_view(
    request: dict[str, Any],
    table: str,
    *,
    bridge_version: str,
) -> dict[str, Any] | None:
    """Serve a table preview from verified extraction artifacts.

    Returns ``None`` whenever the cache cannot fully satisfy the request so
    the caller falls back to a live document parse. Any integrity problem on
    the way (digest drift, unreadable line, schema mismatch) fails closed.
    """
    if table not in SCHEMAS:
        return None
    response = resolve_verified_extraction(request, [table], bridge_version=bridge_version)
    if response is None:
        return None
    entry = next((item for item in response["artifacts"] if str(item.get("table")) == table), None)
    if entry is None:
        return None
    limit = bounded_int(request.get("limit"), 1, 200, 25)
    fields = selected_fields(table, request)
    rows: list[list[str]] = []
    total = 0
    try:
        with Path(entry["path"]).open("r", encoding="utf-8") as stream:
            for line in stream:
                stripped = line.strip()
                if not stripped:
                    continue
                row = json.loads(stripped)
                if not isinstance(row, dict):
                    return None
                total += 1
                if len(rows) < limit:
                    rows.append(row_values(table, row, fields))
    except (OSError, ValueError):
        return None
    selected_schema = [item for item in SCHEMAS[table] if item["name"] in fields]
    selected_schema.sort(key=lambda item: fields.index(item["name"]))
    return {
        "ok": True,
        "operation": "preview",
        "table": table,
        "schema": selected_schema,
        "rows": rows,
        "rowCount": total,
        "drawingId": response["drawingId"],
        "sourceSha256": response["sourceSha256"],
        "diagnostics": list(response["diagnostics"]),
        "reused": True,
    }
