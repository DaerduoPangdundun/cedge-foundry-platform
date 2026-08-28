from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

import ezdxf

import bridge
from cad.extraction.cad_cached_views import cached_table_view, resolve_verified_extraction
from cad.application.cad_operations import CadOperations


class CachedViewsFixture(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="foundry-cad-views-")
        self.root = Path(self.temporary.name)
        self.source_root = self.root / "source"
        self.source_root.mkdir()
        drawing = ezdxf.new("R2018")
        modelspace = drawing.modelspace()
        modelspace.add_text("DN65", dxfattribs={"height": 250}).set_placement((0, 0))
        modelspace.add_text("DN80", dxfattribs={"height": 250}).set_placement((10, 0))
        modelspace.add_text("DN100", dxfattribs={"height": 250}).set_placement((20, 0))
        self.dxf_path = self.source_root / "平面图.dxf"
        drawing.saveas(self.dxf_path)
        self.request = {
            "sourceRoot": str(self.source_root),
            "artifactRoot": str(self.root / "artifacts"),
            "file": self.dxf_path.name,
        }
        operations = CadOperations(
            bridge_version=bridge.BRIDGE_VERSION,
            load_document=bridge.load_document,
            iter_rows=bridge.iter_rows,
        )
        operations.extract(self.request)

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def texts_target(self) -> Path:
        return next(iter((self.root / "artifacts").glob("*/*/*/texts.jsonl"))).parent


class ResolveVerifiedExtractionTest(CachedViewsFixture):
    def test_resolves_prior_full_extraction_for_subset_probe(self) -> None:
        response = resolve_verified_extraction(
            self.request, ["texts"], bridge_version=bridge.BRIDGE_VERSION
        )
        self.assertIsNotNone(response)
        self.assertTrue(response["reused"])
        self.assertEqual([entry["table"] for entry in response["artifacts"]], ["texts"])

    def test_rejects_sources_outside_the_governed_root(self) -> None:
        for request in (
            {**self.request, "file": "../outside.dxf"},
            {**self.request, "file": "notes.txt"},
            {**self.request, "artifactRoot": ""},
        ):
            with self.subTest(request=request["file"] or request.get("artifactRoot")):
                self.assertIsNone(
                    resolve_verified_extraction(
                        request, ["texts"], bridge_version=bridge.BRIDGE_VERSION
                    )
                )


class CachedTableViewTest(CachedViewsFixture):
    def test_serves_preview_rows_without_parsing(self) -> None:
        view = cached_table_view(
            self.request, "texts", bridge_version=bridge.BRIDGE_VERSION
        )
        self.assertIsNotNone(view)
        self.assertTrue(view["reused"])
        self.assertEqual(view["rowCount"], 3)
        self.assertEqual(len(view["rows"]), 3)
        plain_index = [field["name"] for field in view["schema"]].index("plainText")
        self.assertEqual(
            sorted(row[plain_index] for row in view["rows"]),
            ["DN100", "DN65", "DN80"],
        )
        self.assertEqual(view["drawingId"][: len("cad-drawing:")], "cad-drawing:")

    def test_limit_bounds_sample_but_keeps_total_count(self) -> None:
        view = cached_table_view(
            {**self.request, "limit": 1}, "texts", bridge_version=bridge.BRIDGE_VERSION
        )
        self.assertIsNotNone(view)
        self.assertEqual(view["rowCount"], 3)
        self.assertEqual(len(view["rows"]), 1)

    def test_field_selection_orders_the_schema(self) -> None:
        view = cached_table_view(
            {**self.request, "fieldNames": ["plainText", "entityType"]},
            "texts",
            bridge_version=bridge.BRIDGE_VERSION,
        )
        self.assertIsNotNone(view)
        self.assertEqual(
            [field["name"] for field in view["schema"]],
            ["plainText", "entityType"],
        )
        self.assertEqual(len(view["rows"][0]), 2)

    def test_digest_drift_fails_closed_before_any_row_is_read(self) -> None:
        target = self.texts_target()
        with (target / "texts.jsonl").open("a", encoding="utf-8") as stream:
            stream.write('{"drawingId":"cad-drawing:injected"}\n')
        self.assertIsNone(
            cached_table_view(self.request, "texts", bridge_version=bridge.BRIDGE_VERSION)
        )

    def test_unreadable_line_fails_closed(self) -> None:
        # Corrupt content AND fix the recorded digest so verification passes;
        # the reader itself must still refuse malformed rows.
        target = self.texts_target()
        path = target / "texts.jsonl"
        original_lines = path.read_text(encoding="utf-8").splitlines() or []
        tampered = [*original_lines, "{broken"]
        encoded = "".join(f"{line}\n" for line in tampered).encode("utf-8")
        path.write_bytes(encoded)
        manifest_path = target / "manifest.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        import hashlib

        for entry in manifest["artifacts"]:
            if entry["table"] == "texts":
                entry["sha256"] = hashlib.sha256(encoded).hexdigest()
                entry["byteSize"] = len(encoded)
                entry["rowCount"] = len(tampered)
        manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
        self.assertIsNone(
            cached_table_view(self.request, "texts", bridge_version=bridge.BRIDGE_VERSION)
        )

    def test_unknown_table_never_touches_the_cache(self) -> None:
        self.assertIsNone(
            cached_table_view(
                self.request, "not_a_table", bridge_version=bridge.BRIDGE_VERSION
            )
        )


class OperationsCachedPreviewBypassTest(unittest.TestCase):
    def test_cache_hit_skips_document_load(self) -> None:
        sentinel = {"ok": True, "operation": "preview", "reused": True}

        def failing_load(_request: dict) -> None:
            raise AssertionError("document must not be loaded on a cache hit")

        operations = CadOperations(
            bridge_version="test",
            load_document=failing_load,
            iter_rows=lambda _context, _table: iter(()),
            cached_preview=lambda _request, _table: sentinel,
        )
        self.assertEqual(operations.preview({"table": "texts"}), sentinel)

    def test_cache_miss_falls_back_to_live_parse(self) -> None:
        from types import SimpleNamespace

        context = SimpleNamespace(
            drawing_id="cad-drawing:x",
            source_sha256="c" * 64,
            conversion_diagnostics=[],
        )
        operations = CadOperations(
            bridge_version="test",
            load_document=lambda _request: context,
            iter_rows=lambda _context, _table: iter([{"drawingId": "x", "text": "DN65"}]),
            cached_preview=lambda _request, _table: None,
        )
        result = operations.preview({"table": "texts"})
        self.assertFalse(result.get("reused", False))
        self.assertEqual(result["rowCount"], 1)

    def test_inspect_cache_hit_returns_full_schema_without_loading(self) -> None:
        from cad.schema.cad_schema import SCHEMAS

        def failing_load(_request: dict) -> None:
            raise AssertionError("inspect must not parse on a cache hit")

        operations = CadOperations(
            bridge_version="test",
            load_document=failing_load,
            iter_rows=lambda _context, _table: iter(()),
            cached_preview=lambda _request, _table: {
                "ok": True,
                "operation": "preview",
                "rowCount": 7,
                "drawingId": "cad-drawing:x",
                "sourceSha256": "d" * 64,
                "diagnostics": ["cached"],
            },
        )
        result = operations.inspect({"table": "texts"})
        self.assertEqual(result["operation"], "inspect")
        self.assertEqual(result["schema"], SCHEMAS["texts"])
        self.assertEqual(result["rowCount"], 7)
        self.assertTrue(result["reused"])
        self.assertNotIn("rows", result)

    def test_inspect_cache_miss_counts_live_rows(self) -> None:
        from types import SimpleNamespace

        context = SimpleNamespace(
            drawing_id="cad-drawing:x",
            source_sha256="c" * 64,
            conversion_diagnostics=[],
        )
        operations = CadOperations(
            bridge_version="test",
            load_document=lambda _request: context,
            iter_rows=lambda _context, _table: iter([{}, {}, {}]),
            cached_preview=lambda _request, _table: None,
        )
        result = operations.inspect({"table": "texts"})
        self.assertFalse(result.get("reused", False))
        self.assertEqual(result["rowCount"], 3)


class InspectUsesVerifiedCacheTest(CachedViewsFixture):
    def test_inspect_never_reloads_a_cached_drawing(self) -> None:
        loads = {"count": 0}

        def counting_load(request: dict):
            loads["count"] += 1
            return bridge.load_document(request)

        operations = CadOperations(
            bridge_version=bridge.BRIDGE_VERSION,
            load_document=counting_load,
            iter_rows=bridge.iter_rows,
            cached_preview=lambda request, table: cached_table_view(
                request, table, bridge_version=bridge.BRIDGE_VERSION
            ),
        )
        first = operations.inspect({**self.request, "table": "texts"})
        self.assertTrue(first["reused"])
        self.assertEqual(loads["count"], 0)
        second = operations.inspect({**self.request, "table": "texts"})
        self.assertTrue(second["reused"])
        self.assertEqual(loads["count"], 0)
        for key in ("rowCount", "schema", "drawingId", "sourceSha256"):
            self.assertEqual(first[key], second[key])


class ExtractionDeterminismTest(unittest.TestCase):
    def test_repeat_extracts_are_byte_identical_across_roots(self) -> None:
        with tempfile.TemporaryDirectory(prefix="foundry-cad-det-") as temporary:
            root = Path(temporary)
            source_root = root / "source"
            source_root.mkdir()
            drawing = ezdxf.new("R2018")
            drawing.modelspace().add_line((0, 0), (3, 4))
            source_root.joinpath("det.dxf").write_bytes(b"")
            drawing.saveas(source_root / "det.dxf")
            digests: list[dict[str, str]] = []
            for name in ("one", "two"):
                operations = CadOperations(
                    bridge_version=bridge.BRIDGE_VERSION,
                    load_document=bridge.load_document,
                    iter_rows=bridge.iter_rows,
                )
                result = operations.extract({
                    "sourceRoot": str(source_root),
                    "artifactRoot": str(root / name),
                    "file": "det.dxf",
                })
                digests.append({entry["table"]: entry["sha256"] for entry in result["artifacts"]})
            self.assertEqual(digests[0], digests[1])


if __name__ == "__main__":
    unittest.main()
