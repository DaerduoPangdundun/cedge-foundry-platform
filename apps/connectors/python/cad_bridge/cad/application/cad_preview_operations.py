from __future__ import annotations

from typing import Any, Callable, Iterator

from cad.document.cad_document_contract import DocumentContext
from cad.application.cad_operation_request import bounded_int, row_values, selected_fields
from cad.schema.cad_schema import SCHEMAS


IterRows = Callable[[DocumentContext, str], Iterator[dict[str, Any]]]


def preview_from_context(
    context: DocumentContext,
    table: str,
    request: dict[str, Any],
    iter_rows: IterRows,
) -> dict[str, Any]:
    limit = bounded_int(request.get("limit"), 1, 200, 25)
    fields = selected_fields(table, request)
    sample_rows: list[list[str]] = []
    row_count = 0
    for row in iter_rows(context, table):
        row_count += 1
        if len(sample_rows) < limit:
            sample_rows.append(row_values(table, row, fields))
    selected_schema = [item for item in SCHEMAS[table] if item["name"] in fields]
    selected_schema.sort(key=lambda item: fields.index(item["name"]))
    return {
        "ok": True, "operation": "preview", "table": table,
        "schema": selected_schema, "rows": sample_rows, "rowCount": row_count,
        "drawingId": context.drawing_id,
        "sourceSha256": context.source_sha256,
        "diagnostics": context.conversion_diagnostics,
    }


def preview_bundle_from_context(
    context: DocumentContext,
    request: dict[str, Any],
    iter_rows: IterRows,
) -> dict[str, Any]:
    requested = request.get("tables")
    tables = (
        [str(value) for value in requested if str(value) in SCHEMAS]
        if isinstance(requested, list)
        else []
    )
    if not tables:
        raise ValueError("At least one supported CAD table is required for bundled preview.")
    tables = list(dict.fromkeys(tables))
    raw_limits = request.get("tableLimits")
    table_limits = raw_limits if isinstance(raw_limits, dict) else {}
    previews = {
        table: preview_from_context(
            context,
            table,
            {**request, "table": table, "limit": table_limits.get(table, request.get("limit"))},
            iter_rows,
        )
        for table in tables
    }
    return {
        "ok": True,
        "operation": "preview_bundle",
        "previews": previews,
        "drawingId": context.drawing_id,
        "sourceSha256": context.source_sha256,
        "diagnostics": context.conversion_diagnostics,
    }
