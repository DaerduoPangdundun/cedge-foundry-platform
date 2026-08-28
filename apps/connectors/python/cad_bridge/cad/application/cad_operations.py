from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Iterator

from cad.document.cad_document_contract import DocumentContext
from cad.extraction.cad_extraction_artifacts import extract_document
from cad.application.cad_operation_request import table_name
from cad.application.cad_preview_operations import preview_bundle_from_context, preview_from_context
from cad.schema.cad_schema import SCHEMAS, TABLE_NAMES


LoadDocument = Callable[[dict[str, Any]], DocumentContext]
IterRows = Callable[[DocumentContext, str], Iterator[dict[str, Any]]]
ReuseProbe = Callable[[dict[str, Any], list[str]], dict[str, Any] | None]
CachedPreview = Callable[[dict[str, Any], str], dict[str, Any] | None]


@dataclass(frozen=True)
class CadOperations:
    bridge_version: str
    load_document: LoadDocument
    iter_rows: IterRows
    reuse_probe: ReuseProbe | None = None
    cached_preview: CachedPreview | None = None

    def _cached_view(self, request: dict[str, Any], table: str) -> dict[str, Any] | None:
        return self.cached_preview(request, table) if self.cached_preview is not None else None

    def _inspect_response(
        self,
        table: str,
        row_count: int,
        drawing_id: str,
        source_sha256: str,
        diagnostics: list[str],
        reused: bool = False,
    ) -> dict[str, Any]:
        return {
            "ok": True,
            "operation": "inspect",
            "table": table,
            "schema": SCHEMAS[table],
            "rowCount": int(row_count),
            "drawingId": drawing_id,
            "sourceSha256": source_sha256,
            "diagnostics": diagnostics,
            **({"reused": True} if reused else {}),
        }

    def inspect(self, request: dict[str, Any]) -> dict[str, Any]:
        table = table_name(request)
        cached = self._cached_view(request, table)
        if cached is not None:
            return self._inspect_response(
                table, cached["rowCount"], cached["drawingId"],
                cached["sourceSha256"], list(cached["diagnostics"]), reused=True,
            )
        context = self.load_document(request)
        row_count = sum(1 for _ in self.iter_rows(context, table))
        return self._inspect_response(
            table, row_count, context.drawing_id,
            context.source_sha256, context.conversion_diagnostics,
        )

    def preview(self, request: dict[str, Any]) -> dict[str, Any]:
        table = table_name(request)
        cached = self._cached_view(request, table)
        if cached is not None:
            return cached
        context = self.load_document(request)
        return preview_from_context(context, table, request, self.iter_rows)

    def preview_bundle(self, request: dict[str, Any]) -> dict[str, Any]:
        context = self.load_document(request)
        return preview_bundle_from_context(context, request, self.iter_rows)

    def extract(self, request: dict[str, Any]) -> dict[str, Any]:
        requested_tables = request.get("tables")
        tables = (
            [str(value) for value in requested_tables if str(value) in SCHEMAS]
            if isinstance(requested_tables, list)
            else list(TABLE_NAMES)
        )
        if not tables:
            raise ValueError("At least one supported CAD table is required for extraction.")
        if self.reuse_probe is not None:
            reused = self.reuse_probe(request, tables)
            if reused is not None:
                return reused
        context = self.load_document(request)
        return extract_document(
            context,
            tables,
            bridge_version=self.bridge_version,
            iter_rows=self.iter_rows,
        )
