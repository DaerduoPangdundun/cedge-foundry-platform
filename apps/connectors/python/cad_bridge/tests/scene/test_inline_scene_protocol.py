from __future__ import annotations

import base64
import gzip
import json
import unittest
from unittest.mock import patch

from cad.scene.cad_inline_scene_protocol import empty_inline_scene, encoded_scene_result


class InlineSceneProtocolTest(unittest.TestCase):
    def test_scene_payload_round_trips_with_exact_accounting(self) -> None:
        scene = {
            "version": "cad-scene.v1",
            "drawingId": "drawing-one",
            "sha256": "a" * 64,
            "fileName": "drawing.dwg",
            "relativePath": "drawing.dwg",
            "layers": ["0", "PIPE"],
            "model": [["1", "LINE", 1, 256, ["L", 0, 0, 1, 1]]],
            "blocks": [["B", "VALVE", [0, 0], []]],
        }

        result = encoded_scene_result(scene, model_count=1, reachable_count=1)
        decoded = json.loads(
            gzip.decompress(base64.b64decode(result["sceneData"])).decode("utf-8")
        )

        self.assertEqual(decoded, scene)
        self.assertTrue(result["sceneComplete"])
        self.assertEqual(result["sceneModelEntityCount"], 1)
        self.assertEqual(result["sceneReachableEntityCount"], 1)
        self.assertEqual(result["sceneLayerCount"], 2)
        self.assertEqual(result["sceneBlockCount"], 1)
        self.assertGreater(result["sceneCompressedBytes"], 0)
        self.assertGreater(result["sceneUncompressedBytes"], 0)

    def test_transport_limit_fails_closed(self) -> None:
        scene = {
            "layers": [],
            "blocks": [],
            "model": [],
            "payload": "x" * 100,
        }
        with patch("cad.scene.cad_inline_scene_protocol.INLINE_SCENE_MAX_BYTES", 1):
            with self.assertRaisesRegex(ValueError, "exceeds transport limit"):
                encoded_scene_result(scene, model_count=0, reachable_count=0)

    def test_empty_scene_truncates_internal_error_detail(self) -> None:
        result = empty_inline_scene("x" * 2000)
        self.assertFalse(result["sceneComplete"])
        self.assertEqual(result["sceneData"], "")
        self.assertEqual(len(result["sceneError"]), 1000)


if __name__ == "__main__":
    unittest.main()
