from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

import ezdxf

import bridge
from cad.scene.cad_scene_projection import scene_record


class LeaderSceneRecordTest(unittest.TestCase):
    def test_leader_projects_as_open_polyline(self) -> None:
        kind, payload = scene_record(
            "LEADER",
            {"points": [[0.0, 0.0], [10.0, 10.0], [20.0, 10.0]]},
        )
        self.assertEqual(kind, "polyline")
        self.assertFalse(payload["closed"])
        self.assertEqual(payload["points"], [[0.0, 0.0], [10.0, 10.0], [20.0, 10.0]])

    def test_multileader_projects_as_multi_segments(self) -> None:
        kind, payload = scene_record(
            "MULTILEADER",
            {"points": [[100.0, 100.0], [140.0, 140.0], [160.0, 140.0]]},
        )
        self.assertEqual(kind, "segments")
        self.assertEqual(
            payload["points"],
            [[100.0, 100.0], [140.0, 140.0], [140.0, 140.0], [160.0, 140.0]],
        )

    def test_degenerate_chains_stay_unsupported(self) -> None:
        self.assertIsNone(scene_record("LEADER", {"points": [[1.0, 1.0]]}))
        self.assertIsNone(scene_record("MULTILEADER", {"points": []}))


class LeaderSceneEndToEndTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="foundry-cad-leader-")
        self.root = Path(self.temporary.name)
        source_root = self.root / "source"
        source_root.mkdir()
        drawing = ezdxf.new("R2018")
        modelspace = drawing.modelspace()
        modelspace.add_line((0, 0), (100, 100))
        modelspace.add_leader([(5000, 0), (8000, 3000), (9500, 3000)])
        builder = modelspace.add_multileader_mtext("Standard")
        from ezdxf.math import Vec2

        builder.quick_leader("DN65", Vec2(9000, 3000), Vec2(5000, 1500), Vec2(4000, 1500))
        builder.build(insert=Vec2(9200, 3200))
        self.source_root = source_root
        self.dxf_path = source_root / "引线图纸.dxf"
        drawing.saveas(self.dxf_path)

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def _scene_manifest(self) -> dict:
        response = bridge.dispatch({
            "sourceRoot": str(self.source_root),
            "artifactRoot": str(self.root / "artifacts"),
            "file": self.dxf_path.name,
            "operation": "preview",
            "table": "scene_manifest",
            "limit": 1,
        })
        self.assertTrue(response["ok"], response.get("error"))
        fields = [item["name"] for item in response["schema"]]
        return dict(zip(fields, response["rows"][0]))

    def test_leaders_render_instead_of_failing_the_gate(self) -> None:
        manifest = self._scene_manifest()
        self.assertEqual(manifest["integrityStatus"], "complete")
        unsupported = json.loads(manifest["unsupportedTypeCountsJson"])
        kinds = {entry["entityType"] for entry in unsupported}
        self.assertNotIn("LEADER", kinds)
        self.assertNotIn("MULTILEADER", kinds)
        self.assertEqual(float(manifest["completenessRatio"]), 1.0)

    def test_cached_preview_serves_the_leader_drawing_without_parsing_twice(self) -> None:
        request = {
            "sourceRoot": str(self.source_root),
            "artifactRoot": str(self.root / "artifacts"),
            "file": self.dxf_path.name,
        }
        operations = bridge.CAD_OPERATIONS
        extracted = operations.extract(request)
        self.assertTrue(extracted["ok"])
        preview = operations.preview({**request, "table": "scene_manifest", "limit": 5})
        self.assertTrue(preview.get("reused"), preview.get("diagnostics"))
        self.assertEqual(preview["rowCount"], 1)


if __name__ == "__main__":
    unittest.main()
