from __future__ import annotations

import json
import math
import tempfile
import unittest
from pathlib import Path

import ezdxf

import bridge
from cad.backend.cad_ezdxf_geometry import entity_geometry
from cad.scene.cad_scene_backend_geometry import ezdxf_hatch_paths
from cad.scene.cad_scene import (
    SCENE_CHUNK_RECORD_BUDGET,
    chunk_id_for,
    scene_record,
    scene_record_bounds,
)
from cad.scene.cad_scene_ellipse import ellipse_scene_points


class CadSceneMappingTest(unittest.TestCase):
    def test_parametric_ellipse_projection_is_closed_and_deterministic(self) -> None:
        points, closed = ellipse_scene_points(
            {
                "center": [10.0, 20.0, 0.0],
                "majorAxis": [4.0, 0.0, 0.0],
                "extrusion": [0.0, 0.0, 1.0],
                "ratio": 0.5,
                "startParam": 0.0,
                "endParam": math.tau,
            },
            0.01,
        )
        self.assertTrue(closed)
        self.assertGreaterEqual(len(points), 16)
        self.assertAlmostEqual(points[0][0], 14.0)
        self.assertAlmostEqual(points[0][1], 20.0)
        self.assertNotEqual(points[0], points[-1])

    def test_solid_vertices_reach_scene_projection(self) -> None:
        drawing = ezdxf.new("R2018")
        solid = drawing.modelspace().add_solid([(0, 0), (4, 0), (4, 2), (0, 2)])
        geometry = entity_geometry(solid)
        mapped = scene_record("SOLID", geometry)
        self.assertIsNotNone(mapped)
        kind, scene_geometry = mapped
        self.assertEqual(kind, "polyline")
        self.assertEqual(scene_record_bounds(kind, scene_geometry), (0.0, 0.0, 4.0, 2.0))

    def test_hatch_edge_path_uses_the_boundary_converter_contract(self) -> None:
        drawing = ezdxf.new("R2018")
        hatch = drawing.modelspace().add_hatch()
        boundary = hatch.paths.add_edge_path()
        boundary.add_arc((0, 0), 5, 0, 180)
        boundary.add_arc((0, 0), 5, 180, 360)
        paths = ezdxf_hatch_paths(hatch)
        self.assertEqual(len(paths), 1)
        self.assertGreater(len(paths[0]), 10)

    def test_wipeout_boundary_reaches_scene_projection(self) -> None:
        drawing = ezdxf.new("R2018", setup=True)
        wipeout = drawing.modelspace().add_wipeout([(0, 0), (4, 0), (4, 2), (0, 2)])
        from cad.scene.cad_scene_backend_records import ezdxf_scene_geometry

        geometry = ezdxf_scene_geometry(wipeout)
        mapped = scene_record(
            "WIPEOUT",
            geometry,
            flattened_points=geometry["flattenedPoints"],
        )
        self.assertIsNotNone(mapped)
        kind, scene_geometry = mapped
        self.assertEqual(kind, "polyline")
        self.assertTrue(scene_geometry["closed"])
        self.assertEqual(scene_record_bounds(kind, scene_geometry), (0.0, 0.0, 4.0, 2.0))

    def test_line_maps_to_segments(self) -> None:
        kind, geometry = scene_record("LINE", {"type": "LINE", "start": [0.0, 0.0], "end": [3.0, 4.0]})
        self.assertEqual(kind, "segments")
        self.assertEqual(geometry["points"], [[0.0, 0.0], [3.0, 4.0]])

    def test_arc_keeps_parametric_form_in_degrees(self) -> None:
        kind, geometry = scene_record(
            "ARC",
            {"type": "ARC", "center": [1.0, 2.0], "radius": 5.0, "startAngle": 10.0, "endAngle": 90.0},
        )
        self.assertEqual(kind, "arc")
        self.assertEqual(geometry, {"cx": 1.0, "cy": 2.0, "r": 5.0, "startDeg": 10.0, "endDeg": 90.0})

    def test_lwpolyline_keeps_bulges_and_closed_flag(self) -> None:
        kind, geometry = scene_record(
            "LWPOLYLINE",
            {
                "type": "LWPOLYLINE",
                "closed": True,
                "points": [
                    {"x": 0.0, "y": 0.0, "bulge": 0.5},
                    {"x": 10.0, "y": 0.0, "bulge": 0.0},
                    {"x": 10.0, "y": 10.0, "bulge": -0.25},
                ],
            },
        )
        self.assertEqual(kind, "polyline")
        self.assertTrue(geometry["closed"])
        self.assertEqual(geometry["bulges"], [0.5, 0.0, -0.25])
        self.assertEqual(len(geometry["points"]), 3)

    def test_unsupported_type_returns_none_for_integrity_gate(self) -> None:
        self.assertIsNone(scene_record("HATCH", {"type": "HATCH"}))
        self.assertIsNone(scene_record("DIMENSION", {"type": "DIMENSION"}))

    def test_hatch_keeps_separate_boundary_paths(self) -> None:
        kind, geometry = scene_record(
            "HATCH",
            {
                "type": "HATCH",
                "boundaryPaths": [
                    {"points": [[0, 0], [10, 0], [10, 10], [0, 10]], "closed": True},
                    {"points": [[2, 2], [3, 2], [3, 3], [2, 3]], "closed": True},
                ],
            },
        )
        self.assertEqual(kind, "hatch")
        self.assertEqual(len(geometry["paths"]), 2)
        self.assertEqual(geometry["representation"], "boundary_paths_only")
        self.assertEqual(scene_record_bounds(kind, geometry), (0.0, 0.0, 10.0, 10.0))

    def test_aligned_dimension_maps_to_disconnected_definition_segments(self) -> None:
        kind, geometry = scene_record(
            "DIMENSION_ALIGNED",
            {
                "type": "DIMENSION_ALIGNED",
                "extensionLine1Point": [0, 0],
                "extensionLine2Point": [10, 0],
                "definitionPoint": [0, 5],
            },
        )
        self.assertEqual(kind, "segments")
        self.assertEqual(
            geometry["points"],
            [[0.0, 0.0], [0.0, 5.0], [0.0, 5.0], [10.0, 5.0], [10.0, 5.0], [10.0, 0.0]],
        )
        self.assertEqual(geometry["representation"], "aligned_dimension_definition_geometry")

    def test_mesh_vertex_maps_to_point(self) -> None:
        self.assertEqual(
            scene_record("VERTEX_MESH", {"type": "VERTEX_MESH", "point": [4, 6, 0]}),
            ("point", {"x": 4.0, "y": 6.0}),
        )

    def test_insert_requires_block_name(self) -> None:
        mapped = scene_record(
            "INSERT",
            {"type": "INSERT", "name": "", "insert": [1.0, 2.0], "scale": [1.0, 1.0, 1.0]},
        )
        self.assertIsNone(mapped)

    def test_scene_bounds_cover_geometry(self) -> None:
        bounds = scene_record_bounds("circle", {"cx": 0.0, "cy": 0.0, "r": 2.0})
        self.assertEqual(bounds, (-2.0, -2.0, 2.0, 2.0))

    def test_chunk_ids_advance_on_record_budget(self) -> None:
        scene_id = "cad-scene:abc"
        self.assertEqual(chunk_id_for(scene_id, 0), f"{scene_id}:chunk-00000")
        self.assertEqual(
            chunk_id_for(scene_id, SCENE_CHUNK_RECORD_BUDGET),
            f"{scene_id}:chunk-00001",
        )


class CadSceneBridgeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="foundry-cad-scene-test-")
        self.root = Path(self.temporary.name)
        self.source_root = self.root / "source"
        self.artifact_root = self.root / "artifacts"
        self.source_root.mkdir()
        drawing = ezdxf.new("R2018")
        drawing.units = 4
        drawing.layers.add("AI_DN65", color=1)
        modelspace = drawing.modelspace()
        modelspace.add_line((0, 0), (3, 4), dxfattribs={"layer": "AI_DN65"})
        polyline = modelspace.add_lwpolyline(
            [(0, 0), (10, 0), (10, 10)],
            dxfattribs={"layer": "AI_DN65"},
        )
        polyline.closed = True
        modelspace.add_arc((0, 0), radius=5, start_angle=0, end_angle=90, dxfattribs={"layer": "AI_DN65"})
        block = drawing.blocks.new("消火栓")
        block.add_circle((0, 0), 10)
        modelspace.add_blockref("消火栓", (100, 200), dxfattribs={"layer": "AI_DN65"})
        modelspace.add_text("DN65", dxfattribs={"layer": "AI_DN65", "height": 250}).set_placement((3, 4))
        self.dxf_path = self.source_root / "一层平面.dxf"
        drawing.saveas(self.dxf_path)
        self.base = {
            "sourceRoot": str(self.source_root),
            "artifactRoot": str(self.artifact_root),
            "file": self.dxf_path.name,
        }

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def _scene_rows(self, table: str) -> tuple[list[str], list[dict]]:
        response = bridge.dispatch({**self.base, "operation": "preview", "table": table, "limit": 100})
        self.assertTrue(response["ok"], response.get("error"))
        fields = [item["name"] for item in response["schema"]]
        return fields, [dict(zip(fields, row)) for row in response["rows"]]

    def test_scene_manifest_reports_complete_integrity(self) -> None:
        fields, rows = self._scene_rows("scene_manifest")
        self.assertEqual(len(rows), 1)
        manifest = {key: (json.loads(value) if key.endswith("Json") else value) for key, value in rows[0].items()}
        self.assertEqual(manifest["integrityStatus"], "complete")
        self.assertEqual(manifest["protocolVersion"], "cad-scene.v1")
        self.assertEqual(int(manifest["modelEntityCount"]), 5)
        self.assertEqual(int(manifest["supportedRecordCount"]), 5)
        self.assertEqual(int(manifest["unsupportedRecordCount"]), 0)
        self.assertEqual(float(manifest["completenessRatio"]), 1.0)
        self.assertEqual(int(manifest["blockEntityCount"]), 1)
        self.assertEqual(int(manifest["supportedBlockRecordCount"]), 1)
        self.assertEqual(int(manifest["unsupportedBlockRecordCount"]), 0)
        self.assertEqual(float(manifest["blockCompletenessRatio"]), 1.0)
        self.assertEqual(int(manifest["overallEntityCount"]), 6)
        self.assertEqual(int(manifest["overallSupportedRecordCount"]), 6)
        self.assertEqual(float(manifest["overallCompletenessRatio"]), 1.0)
        self.assertIn("chunkIndexJson", manifest)
        layer_names = [entry["name"] for entry in json.loads(rows[0]["layersJson"])]
        self.assertIn("AI_DN65", layer_names)
        self.assertNotIn("walls", fields)

    def test_scene_chunks_include_model_and_block_definitions(self) -> None:
        _fields, rows = self._scene_rows("scene_chunks")
        kinds = sorted({row["recordKind"] for row in rows})
        for expected in ("arc", "circle", "polyline", "segments", "text", "insert"):
            self.assertIn(expected, kinds)
        model_rows = [row for row in rows if row["containerType"] == "layout"]
        block_rows = [row for row in rows if row["containerType"] == "block"]
        self.assertEqual(len(model_rows), 5)
        self.assertGreaterEqual(len(block_rows), 1)
        insert_row = next(row for row in model_rows if row["recordKind"] == "insert")
        self.assertEqual(json.loads(insert_row["geometryJson"])["blockName"], "消火栓")
        entity_preview = bridge.dispatch({**self.base, "operation": "preview", "table": "entities", "limit": 100})
        entity_fields = [item["name"] for item in entity_preview["schema"]]
        entity_rows = [dict(zip(entity_fields, row)) for row in entity_preview["rows"]]
        entity_ids = {row["entityId"] for row in entity_rows}
        for row in rows:
            self.assertIn(row["entityId"], entity_ids)

    def test_unsupported_entities_fail_the_integrity_gate_explicitly(self) -> None:
        hatch_source = self.source_root / "带填充.dxf"
        drawing = ezdxf.readfile(self.dxf_path)
        drawing.modelspace().add_hatch(dxfattribs={"layer": "AI_DN65"})
        drawing.saveas(hatch_source)
        response = bridge.dispatch({
            **self.base,
            "operation": "preview",
            "table": "scene_manifest",
            "limit": 10,
            "file": hatch_source.name,
        })
        self.assertTrue(response["ok"], response.get("error"))
        fields = [item["name"] for item in response["schema"]]
        manifest = dict(zip(fields, response["rows"][0]))
        self.assertEqual(manifest["integrityStatus"], "partial")
        unsupported = json.loads(manifest["unsupportedTypeCountsJson"])
        hatch_entry = next(item for item in unsupported if item["entityType"] == "HATCH")
        self.assertEqual(hatch_entry["count"], 1)
        self.assertGreater(int(manifest["unsupportedRecordCount"]), 0)
        self.assertLess(float(manifest["completenessRatio"]), 1.0)

    def test_unsupported_block_definition_entity_fails_overall_integrity(self) -> None:
        source = self.source_root / "unsupported-block.dxf"
        drawing = ezdxf.readfile(self.dxf_path)
        block = drawing.blocks.new("UNSUPPORTED")
        block.add_hatch()
        drawing.modelspace().add_blockref("UNSUPPORTED", (200, 200))
        drawing.saveas(source)
        response = bridge.dispatch({
            **self.base,
            "operation": "preview",
            "table": "scene_manifest",
            "limit": 10,
            "file": source.name,
        })
        self.assertTrue(response["ok"], response.get("error"))
        fields = [item["name"] for item in response["schema"]]
        manifest = dict(zip(fields, response["rows"][0]))
        self.assertEqual(manifest["integrityStatus"], "partial")
        self.assertEqual(int(manifest["unsupportedRecordCount"]), 0)
        self.assertEqual(int(manifest["unsupportedBlockRecordCount"]), 1)
        self.assertLess(float(manifest["blockCompletenessRatio"]), 1.0)
        self.assertLess(float(manifest["overallCompletenessRatio"]), 1.0)
        unsupported = json.loads(manifest["unsupportedBlockTypeCountsJson"])
        self.assertEqual(unsupported[0]["entityType"], "HATCH")

    def test_scene_excludes_paper_space_layouts(self) -> None:
        source = self.source_root / "带布局.dxf"
        drawing = ezdxf.readfile(self.dxf_path)
        paper = drawing.layout()
        paper.add_line((0, 0), (420, 297), dxfattribs={"layer": "AI_DN65"})
        drawing.saveas(source)
        response = bridge.dispatch({
            **self.base,
            "operation": "preview",
            "table": "scene_chunks",
            "limit": 100,
            "file": source.name,
        })
        self.assertTrue(response["ok"], response.get("error"))
        fields = [item["name"] for item in response["schema"]]
        rows = [dict(zip(fields, row)) for row in response["rows"]]
        layout_names = {row["containerName"] for row in rows if row["containerType"] == "layout"}
        self.assertEqual(layout_names, {"Model"})
        manifest_response = bridge.dispatch({
            **self.base,
            "operation": "preview",
            "table": "scene_manifest",
            "limit": 10,
            "file": source.name,
        })
        manifest_fields = [item["name"] for item in manifest_response["schema"]]
        manifest = dict(zip(manifest_fields, manifest_response["rows"][0]))
        self.assertEqual(int(manifest["modelEntityCount"]), 5)

    def test_aligned_text_anchors_at_align_point(self) -> None:
        source = self.source_root / "居中文字.dxf"
        drawing = ezdxf.readfile(self.dxf_path)
        from ezdxf.enums import TextEntityAlignment

        drawing.modelspace().add_text("居中标注", dxfattribs={"height": 250}).set_placement(
            (50, 60), align=TextEntityAlignment.MIDDLE_CENTER
        )
        drawing.saveas(source)
        response = bridge.dispatch({
            **self.base,
            "operation": "preview",
            "table": "scene_chunks",
            "limit": 100,
            "file": source.name,
        })
        self.assertTrue(response["ok"], response.get("error"))
        fields = [item["name"] for item in response["schema"]]
        rows = [dict(zip(fields, row)) for row in response["rows"]]
        text_rows = [row for row in rows if row["recordKind"] == "text"]
        target = next(
            row for row in text_rows if json.loads(row["geometryJson"])["text"] == "居中标注"
        )
        geometry = json.loads(target["geometryJson"])
        self.assertAlmostEqual(float(geometry["x"]), 50.0, places=3)
        self.assertAlmostEqual(float(geometry["y"]), 60.0, places=3)
        self.assertNotEqual(int(geometry["halign"]), 0)

    def test_spline_fit_polyline_is_flattened_not_chorded(self) -> None:
        source = self.source_root / "样条拟合.dxf"
        drawing = ezdxf.readfile(self.dxf_path)
        polyline = drawing.modelspace().add_polyline2d([(0, 0), (5, 8), (10, 0)])
        polyline.dxf.flags = int(polyline.dxf.flags or 0) | 4
        drawing.saveas(source)
        response = bridge.dispatch({
            **self.base,
            "operation": "preview",
            "table": "scene_chunks",
            "limit": 100,
            "file": source.name,
        })
        self.assertTrue(response["ok"], response.get("error"))
        fields = [item["name"] for item in response["schema"]]
        rows = [dict(zip(fields, row)) for row in response["rows"]]
        target = next(
            row for row in rows
            if row["entityType"] == "POLYLINE" and row["containerName"] == "Model"
        )
        geometry = json.loads(target["geometryJson"])
        self.assertEqual(geometry.get("representation"), "spline_fit_control_frame")
        self.assertTrue(geometry.get("discretized"))
        self.assertGreater(len(geometry["points"]), 6)
        apex_y = max(point[1] for point in geometry["points"])
        self.assertGreaterEqual(apex_y, 4.0)

    def test_leader_renders_as_open_polyline_and_passes_gate(self) -> None:
        source = self.source_root / "引线.dxf"
        drawing = ezdxf.readfile(self.dxf_path)
        drawing.modelspace().add_leader([(0, 0), (100, 100), (150, 100)])
        drawing.saveas(source)
        response = bridge.dispatch({
            **self.base,
            "operation": "preview",
            "table": "scene_chunks",
            "limit": 100,
            "file": source.name,
        })
        self.assertTrue(response["ok"], response.get("error"))
        fields = [item["name"] for item in response["schema"]]
        rows = [dict(zip(fields, row)) for row in response["rows"]]
        leader_rows = [row for row in rows if row["entityType"] == "LEADER"]
        self.assertEqual(len(leader_rows), 1)
        geometry = json.loads(leader_rows[0]["geometryJson"])
        self.assertEqual(geometry["points"][:2], [[0.0, 0.0], [100.0, 100.0]])
        manifest_response = bridge.dispatch({
            **self.base,
            "operation": "preview",
            "table": "scene_manifest",
            "limit": 10,
            "file": source.name,
        })
        manifest_fields = [item["name"] for item in manifest_response["schema"]]
        manifest = dict(zip(manifest_fields, manifest_response["rows"][0]))
        self.assertEqual(manifest["integrityStatus"], "complete")

    def test_multileader_renders_tip_chain_segments(self) -> None:
        from ezdxf.math import Vec2

        source = self.source_root / "多重引线.dxf"
        drawing = ezdxf.readfile(self.dxf_path)
        builder = drawing.modelspace().add_multileader_mtext("Standard")
        builder.quick_leader(content="DN100", target=Vec2(5000, 0), segment1=Vec2(8000, 3000))
        builder.build(insert=Vec2(8000, 3000))
        drawing.saveas(source)
        response = bridge.dispatch({
            **self.base,
            "operation": "preview",
            "table": "scene_chunks",
            "limit": 100,
            "file": source.name,
        })
        self.assertTrue(response["ok"], response.get("error"))
        fields = [item["name"] for item in response["schema"]]
        rows = [dict(zip(fields, row)) for row in response["rows"]]
        mleader_rows = [row for row in rows if row["entityType"] == "MULTILEADER"]
        self.assertEqual(len(mleader_rows), 1)
        self.assertEqual(mleader_rows[0]["recordKind"], "segments")
        geometry = json.loads(mleader_rows[0]["geometryJson"])
        self.assertGreaterEqual(len(geometry["points"]), 2)


if __name__ == "__main__":
    unittest.main()
