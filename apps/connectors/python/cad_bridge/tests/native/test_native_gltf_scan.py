from __future__ import annotations

import json
import os
import struct
import tempfile
import unittest
from pathlib import Path

import bridge


class NativeGltfScanTest(unittest.TestCase):
    def setUp(self) -> None:
        if not os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH"):
            self.skipTest("native CAD geometry kernel is not configured")

    def test_embedded_gltf_routes_to_structural_backend(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "scene.gltf"
            source.write_text(json.dumps({
                "asset": {"version": "2.0"},
                "buffers": [{
                    "byteLength": 12,
                    "uri": "data:application/octet-stream;base64,AAAAAAAAAAAAAAAA",
                }],
                "bufferViews": [{"buffer": 0, "byteLength": 12}],
                "accessors": [{
                    "bufferView": 0, "componentType": 5126, "count": 1, "type": "VEC3",
                }],
                "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "mode": 0}]}],
                "nodes": [{"mesh": 0}],
                "scenes": [{"nodes": [0]}],
                "scene": 0,
            }, separators=(",", ":")), encoding="utf-8")
            request = {"sourceRoot": str(root), "artifactRoot": str(root / "artifacts"), "file": source.name}
            context = bridge.load_document(request)
            self.assertEqual(context.backend, "mesh_gltf")
            self.assertEqual(context.native_gltf_scan["primitiveCount"], 1)
            drawing = list(bridge.iter_rows(context, "drawings"))[0]
            self.assertEqual(drawing["format"], "gltf")
            self.assertEqual(drawing["acadVersion"], "glTF 2.0")
            self.assertEqual(drawing["nativeScanStatus"], "validated")
            self.assertEqual(len(list(bridge.iter_rows(context, "mesh_vertices"))), 1)
            result = bridge.dispatch({**request, "operation": "extract", "tables": ["drawings", "mesh_vertices"]})
            self.assertEqual(
                {item["table"]: item["rowCount"] for item in result["artifacts"]},
                {"drawings": 1, "mesh_vertices": 1},
            )

    def test_external_triangle_applies_node_world_transform(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "triangle.gltf"
            (root / "mesh.bin").write_bytes(struct.pack("<9f", 0, 0, 0, 2, 0, 0, 0, 2, 0))
            source.write_text(json.dumps({
                "asset": {"version": "2.0"},
                "buffers": [{"byteLength": 36, "uri": "mesh.bin"}],
                "bufferViews": [{"buffer": 0, "byteLength": 36}],
                "accessors": [{
                    "bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3",
                }],
                "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
                "nodes": [{"mesh": 0, "translation": [10, 20, 30]}],
                "scenes": [{"nodes": [0]}],
                "scene": 0,
            }, separators=(",", ":")), encoding="utf-8")
            context = bridge.load_document({
                "sourceRoot": str(root), "artifactRoot": str(root / "artifacts"), "file": source.name,
            })
            vertices = list(bridge.iter_rows(context, "mesh_vertices"))
            facets = list(bridge.iter_rows(context, "mesh_facets"))
            self.assertEqual(len(vertices), 3)
            self.assertEqual(len(facets), 1)
            self.assertEqual((vertices[0]["x"], vertices[0]["y"], vertices[0]["z"]), (10.0, 20.0, 30.0))
            self.assertEqual(facets[0]["area"], 2.0)
            self.assertEqual(facets[0]["nodeIndex"], 0)
            self.assertEqual(
                [facets[0]["vertex0Ordinal"], facets[0]["vertex1Ordinal"], facets[0]["vertex2Ordinal"]],
                [0, 1, 2],
            )

            first_identity = context.source_sha256
            first_index = context.native_mesh_index_path
            (root / "mesh.bin").write_bytes(struct.pack("<9f", 0, 0, 0, 4, 0, 0, 0, 4, 0))
            changed = bridge.load_document({
                "sourceRoot": str(root), "artifactRoot": str(root / "artifacts"), "file": source.name,
            })
            self.assertNotEqual(changed.source_sha256, first_identity)
            self.assertNotEqual(changed.native_mesh_index_path, first_index)
            self.assertNotEqual(changed.drawing_id, context.drawing_id)
            self.assertEqual(list(bridge.iter_rows(changed, "mesh_facets"))[0]["area"], 8.0)

    def test_minimal_glb_routes_to_binary_structural_backend(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "scene.glb"
            payload = b'{"asset":{"version":"2.0"}}'
            payload += b" " * ((-len(payload)) % 4)
            source.write_bytes(
                struct.pack("<III", 0x46546C67, 2, 20 + len(payload))
                + struct.pack("<II", len(payload), 0x4E4F534A)
                + payload
            )
            context = bridge.load_document({
                "sourceRoot": str(root), "artifactRoot": str(root / "artifacts"), "file": source.name,
            })
            self.assertEqual(context.native_gltf_scan["format"], "glb")
            self.assertEqual(list(bridge.iter_rows(context, "drawings"))[0]["encoding"], "binary")

    def test_sparse_position_accessor_materializes_zero_base_and_overrides(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "sparse.gltf"
            (root / "sparse.bin").write_bytes(b"\x01\x02\x00\x00" + struct.pack("<6f", 1, 0, 0, 0, 2, 0))
            source.write_text(json.dumps({
                "asset": {"version": "2.0"},
                "buffers": [{"byteLength": 28, "uri": "sparse.bin"}],
                "bufferViews": [
                    {"buffer": 0, "byteLength": 2},
                    {"buffer": 0, "byteOffset": 4, "byteLength": 24},
                ],
                "accessors": [{
                    "componentType": 5126, "count": 3, "type": "VEC3",
                    "sparse": {
                        "count": 2,
                        "indices": {"bufferView": 0, "componentType": 5121},
                        "values": {"bufferView": 1},
                    },
                }],
                "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "mode": 0}]}],
            }, separators=(",", ":")), encoding="utf-8")
            context = bridge.load_document({
                "sourceRoot": str(root), "artifactRoot": str(root / "artifacts"), "file": source.name,
            })
            vertices = list(bridge.iter_rows(context, "mesh_vertices"))
            self.assertEqual(context.native_gltf_scan["sparseAccessorCount"], 1)
            self.assertEqual([(item["x"], item["y"], item["sourceBytes"]) for item in vertices], [
                (0.0, 0.0, 0), (1.0, 0.0, 12), (0.0, 2.0, 12),
            ])

    def test_khr_mesh_quantization_materializes_world_geometry(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "quantized.gltf"
            (root / "mesh.bin").write_bytes(struct.pack("<9h", 0, 0, 0, 2, 0, 0, 0, 2, 0))
            source.write_text(json.dumps({
                "asset": {"version": "2.0"},
                "extensionsUsed": ["KHR_mesh_quantization"],
                "extensionsRequired": ["KHR_mesh_quantization"],
                "buffers": [{"byteLength": 18, "uri": "mesh.bin"}],
                "bufferViews": [{"buffer": 0, "byteLength": 18}],
                "accessors": [{"bufferView": 0, "componentType": 5122, "count": 3, "type": "VEC3"}],
                "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
                "nodes": [{"mesh": 0, "scale": [0.5, 0.5, 0.5], "translation": [10, 20, 30]}],
            }, separators=(",", ":")), encoding="utf-8")
            context = bridge.load_document({
                "sourceRoot": str(root), "artifactRoot": str(root / "artifacts"), "file": source.name,
            })
            self.assertTrue(context.native_gltf_scan["meshQuantizationUsed"])
            self.assertEqual(list(bridge.iter_rows(context, "mesh_facets"))[0]["area"], 0.5)

    def test_external_buffer_escape_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / "escape.gltf"
            source.write_text(json.dumps({
                "asset": {"version": "2.0"},
                "buffers": [{"byteLength": 4, "uri": "../escape.bin"}],
            }), encoding="utf-8")
            with self.assertRaisesRegex(RuntimeError, "glTF"):
                bridge.load_document({
                    "sourceRoot": str(root), "artifactRoot": str(root / "artifacts"), "file": source.name,
                })


if __name__ == "__main__":
    unittest.main()
