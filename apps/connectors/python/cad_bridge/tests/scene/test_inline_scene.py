from __future__ import annotations

import base64
import gzip
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

import ezdxf

from cad.scene.cad_inline_scene import build_ezdxf_inline_scene


class InlineSceneCompilerTest(unittest.TestCase):
    def test_ezdxf_scene_preserves_hatch_paths_and_dimension_segments(self) -> None:
        drawing = ezdxf.new("R2018")
        modelspace = drawing.modelspace()
        hatch = modelspace.add_hatch()
        hatch.paths.add_polyline_path([(0, 0), (10, 0), (10, 10), (0, 10)], is_closed=True)
        modelspace.add_linear_dim(base=(0, 15), p1=(0, 0), p2=(10, 0)).render()
        modelspace.add_ellipse((20, 20), major_axis=(5, 0), ratio=0.5)
        modelspace.add_solid([(30, 0), (40, 0), (40, 5), (30, 5)])
        modelspace.add_wipeout([(50, 0), (60, 0), (60, 5), (50, 5)])
        with tempfile.TemporaryDirectory(prefix="foundry-inline-scene-") as temporary:
            source_path = Path(temporary) / "scene.dxf"
            drawing.saveas(source_path)
            context = SimpleNamespace(
                doc=drawing,
                drawing_id="cad-drawing:test",
                source_sha256="c" * 64,
                source_path=source_path,
                relative_path="scene.dxf",
            )
            result = build_ezdxf_inline_scene(context)

        self.assertTrue(result["sceneComplete"], result["sceneError"])
        decoded = json.loads(gzip.decompress(base64.b64decode(result["sceneData"])))
        primitives = [entity[4] for entity in decoded["model"]]
        self.assertIn("H", [primitive[0] for primitive in primitives])
        self.assertGreaterEqual([primitive[0] for primitive in primitives].count("P"), 3)
        segment_primitive = next(primitive for primitive in primitives if primitive[0] == "S")
        self.assertEqual(len(segment_primitive[1]), 12)

if __name__ == "__main__":
    unittest.main()
