from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from cad.core.cad_source_identity import gltf_content_binding, source_content_sha256


class CadSourceIdentityTest(unittest.TestCase):
    def test_external_buffers_and_images_bind_the_source_identity(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "scene.gltf"
            buffer = root / "mesh.bin"
            image = root / "texture.png"
            buffer.write_bytes(b"mesh-v1")
            image.write_bytes(b"image-v1")
            source.write_text(json.dumps({
                "asset": {"version": "2.0"},
                "buffers": [{"byteLength": 7, "uri": "mesh.bin"}],
                "images": [{"uri": "texture.png"}],
            }), encoding="utf-8")

            first = gltf_content_binding(source)
            self.assertEqual([item["path"] for item in first["externalResources"]], ["mesh.bin", "texture.png"])
            self.assertEqual(source_content_sha256(source), first["sourceBindingSha256"])
            self.assertNotEqual(first["fileSourceSha256"], first["sourceBindingSha256"])

            buffer.write_bytes(b"mesh-v2")
            second = gltf_content_binding(source)
            self.assertEqual(first["fileSourceSha256"], second["fileSourceSha256"])
            self.assertNotEqual(first["sourceBindingSha256"], second["sourceBindingSha256"])

            image.write_bytes(b"image-v2")
            third = gltf_content_binding(source)
            self.assertNotEqual(second["sourceBindingSha256"], third["sourceBindingSha256"])

    def test_external_resource_traversal_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source_root = root / "source"
            source_root.mkdir()
            (root / "outside.bin").write_bytes(b"outside")
            source = source_root / "escape.gltf"
            source.write_text(json.dumps({
                "asset": {"version": "2.0"},
                "buffers": [{"byteLength": 7, "uri": "../outside.bin"}],
            }), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "escapes"):
                gltf_content_binding(source)


if __name__ == "__main__":
    unittest.main()
