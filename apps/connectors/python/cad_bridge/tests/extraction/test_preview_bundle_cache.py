from __future__ import annotations

import tempfile
import unittest
import json
from pathlib import Path

from cad.core.cad_common import sha256_file
from cad.core.cad_source_identity import source_content_sha256
from cad.extraction.cad_preview_bundle_cache import load_preview_bundle, save_preview_bundle


class PreviewBundleCacheTest(unittest.TestCase):
    def test_reuses_only_unchanged_content_and_matching_options(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source_root = root / "source"
            artifact_root = root / "artifacts"
            source_root.mkdir()
            artifact_root.mkdir()
            drawing = source_root / "same-name.dxf"
            drawing.write_text("first", encoding="utf-8")
            request = {
                "sourceRoot": str(source_root),
                "artifactRoot": str(artifact_root),
                "file": drawing.name,
                "tables": ["drawings", "layers"],
                "tableLimits": {"drawings": 1, "layers": 200},
            }
            response = {
                "ok": True,
                "operation": "preview_bundle",
                "sourceSha256": sha256_file(drawing),
                "diagnostics": [],
                "previews": {},
            }
            self.assertIsNone(load_preview_bundle(request, bridge_version="test-v1"))
            save_preview_bundle(request, response, bridge_version="test-v1")
            cached = load_preview_bundle(request, bridge_version="test-v1")
            self.assertTrue(cached and cached.get("reused"))

            self.assertIsNone(load_preview_bundle(request, bridge_version="test-v2"))
            changed_options = {**request, "tableLimits": {"drawings": 1, "layers": 1}}
            self.assertIsNone(load_preview_bundle(changed_options, bridge_version="test-v1"))
            drawing.write_text("second", encoding="utf-8")
            self.assertIsNone(load_preview_bundle(request, bridge_version="test-v1"))

    def test_external_gltf_resource_change_invalidates_preview_cache(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source_root = root / "source"
            source_root.mkdir()
            source = source_root / "scene.gltf"
            buffer = source_root / "mesh.bin"
            buffer.write_bytes(b"mesh-v1")
            source.write_text(json.dumps({
                "asset": {"version": "2.0"},
                "buffers": [{"byteLength": 7, "uri": "mesh.bin"}],
            }), encoding="utf-8")
            request = {
                "sourceRoot": str(source_root), "artifactRoot": str(root / "artifacts"),
                "file": source.name, "tables": ["drawings"],
            }
            response = {
                "ok": True, "operation": "preview_bundle",
                "sourceSha256": source_content_sha256(source), "diagnostics": [], "previews": {},
            }
            save_preview_bundle(request, response, bridge_version="test-v1")
            self.assertIsNotNone(load_preview_bundle(request, bridge_version="test-v1"))
            buffer.write_bytes(b"mesh-v2")
            self.assertIsNone(load_preview_bundle(request, bridge_version="test-v1"))


if __name__ == "__main__":
    unittest.main()
