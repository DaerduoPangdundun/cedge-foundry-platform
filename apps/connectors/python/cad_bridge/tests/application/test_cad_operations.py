from __future__ import annotations

import unittest
from types import SimpleNamespace

from cad.application.cad_operations import CadOperations


class CadOperationsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.context = SimpleNamespace(
            drawing_id="cad-drawing:test",
            source_sha256="e" * 64,
            conversion_diagnostics=["fixture"],
        )
        self.rows = [
            {"drawingId": "cad-drawing:test", "entityId": "one", "text": "DN65"},
            {"drawingId": "cad-drawing:test", "entityId": "two", "text": "DN100"},
        ]
        self.operations = CadOperations(
            bridge_version="bridge-test",
            load_document=lambda _request: self.context,
            iter_rows=lambda _context, _table: iter(self.rows),
        )

    def test_inspect_counts_complete_row_stream(self) -> None:
        result = self.operations.inspect({"table": "texts"})
        self.assertEqual(result["rowCount"], 2)
        self.assertEqual(result["diagnostics"], ["fixture"])

    def test_preview_filters_fields_but_keeps_total_count(self) -> None:
        result = self.operations.preview({
            "table": "texts",
            "limit": 1,
            "fieldNames": ["entityId", "text", "notAllowed"],
        })
        self.assertEqual([field["name"] for field in result["schema"]], ["entityId", "text"])
        self.assertEqual(result["rows"], [["one", "DN65"]])
        self.assertEqual(result["rowCount"], 2)

    def test_preview_bundle_loads_document_once_for_all_tables(self) -> None:
        load_count = 0

        def counting_load(_request):
            nonlocal load_count
            load_count += 1
            return self.context

        operations = CadOperations(
            bridge_version="bridge-test",
            load_document=counting_load,
            iter_rows=lambda _context, table: iter([{"drawingId": "cad-drawing:test", "name": table}]),
        )
        result = operations.preview_bundle({
            "tables": ["drawings", "layers"],
            "tableLimits": {"drawings": 1, "layers": 1},
        })
        self.assertEqual(load_count, 1)
        self.assertEqual(result["operation"], "preview_bundle")
        self.assertEqual(list(result["previews"]), ["drawings", "layers"])
        self.assertEqual(result["previews"]["drawings"]["rowCount"], 1)
        self.assertEqual(result["previews"]["layers"]["rowCount"], 1)

    def test_unknown_table_fails_closed(self) -> None:
        with self.assertRaisesRegex(ValueError, "Unsupported CAD table"):
            self.operations.preview({"table": "arbitrary_sql"})


if __name__ == "__main__":
    unittest.main()
