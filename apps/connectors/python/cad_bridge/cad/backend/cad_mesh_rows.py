from __future__ import annotations

from collections.abc import Iterator
from typing import Any

from cad.core.cad_common import canonical_json
from cad.document.cad_document_contract import DocumentContext
from cad.native.cad_native_stl_index import iter_stl_facets
from cad.native.cad_native_obj_index import iter_obj_triangles
from cad.native.cad_native_ply_index import iter_ply_triangles, iter_ply_vertices
from cad.native.cad_native_gltf_scan import iter_gltf_triangles, iter_gltf_vertices
from cad.scene.cad_inline_scene_protocol import empty_inline_scene


def iter_mesh_rows(context: DocumentContext, table: str, *, parser_version: str) -> Iterator[dict[str, Any]]:
    report = context.native_mesh_scan or {}
    if context.backend == "mesh_gltf":
        native_record_count = int(report.get("geometryVertexCount") or 0) + int(report.get("geometryTriangleCount") or 0)
        native_index_count = int(report.get("vertexIndexRecordCount") or 0) + int(report.get("triangleIndexRecordCount") or 0)
    elif context.backend == "mesh_ply":
        native_record_count = int(report.get("vertexCount") or 0) + int(report.get("triangleCount") or 0)
        native_index_count = int(report.get("vertexIndexRecordCount") or 0) + int(report.get("triangleIndexRecordCount") or 0)
    else:
        native_record_count = report.get("facetCount", report.get("triangleCount"))
        native_index_count = report.get("facetIndexRecordCount", report.get("triangleIndexRecordCount"))
    native_format = str(report.get("format") or "")
    if table == "drawings":
        yield {
            "drawingId": context.drawing_id,
            "fileName": context.source_path.name,
            "relativePath": context.relative_path,
            "format": context.source_path.suffix.lower().lstrip("."),
            "acadVersion": "glTF 2.0" if context.backend == "mesh_gltf" else "",
            "encoding": "binary" if native_format == "glb" or native_format.startswith("binary") else ("UTF-8 JSON" if native_format == "gltf" else "ASCII"),
            "unitsCode": 0,
            "unitSource": "gltf_meters" if context.backend == "mesh_gltf" else "not_declared_by_mesh_format",
            "fileBytes": context.source_path.stat().st_size,
            "sha256": context.source_sha256,
            "parserVersion": parser_version,
            "nativeScanStatus": "validated",
            "nativeScanMethodVersion": report.get("methodVersion"),
            "nativeEntityRecordCount": native_record_count,
            "nativeScanEvidenceJson": canonical_json(report),
            "nativeEntityIndexStatus": "validated",
            "nativeEntityIndexMethodVersion": report.get("indexMethodVersion"),
            "nativeEntityIndexRecordCount": native_index_count,
            "nativeEntityIndexBytes": report.get("geometryIndexBytes", report.get("meshIndexBytes", report.get("facetIndexBytes", report.get("triangleIndexBytes")))),
            "nativeEntityIndexDirectoryBytes": report.get("facetIndexDirectoryBytes", report.get("triangleIndexDirectoryBytes")),
            "nativeEntityIndexSha256": report.get("geometryIndexSha256", report.get("meshIndexSha256", report.get("facetIndexSha256", report.get("triangleIndexSha256")))),
            "nativeMeshFormat": report.get("format"),
            "nativeMeshSurfaceArea": report.get("surfaceArea"),
            "nativeMeshDegenerateFacetCount": report.get("degenerateFacetCount", report.get("degenerateTriangleCount")),
            "nativeMeshInconsistentNormalCount": report.get("inconsistentNormalCount"),
            "nativeMeshBoundsMinJson": canonical_json(report.get("boundsMin")),
            "nativeMeshBoundsMaxJson": canonical_json(report.get("boundsMax")),
            "recovered": False,
            "auditFixCount": 0,
            "auditRemovedEntityCount": 0,
            "auditErrorCount": 0,
            "entityCount": native_record_count,
            "layoutCount": 0,
            "layerCount": 0,
            "blockCount": 0,
            "proxyEntityCount": 0,
            **empty_inline_scene("3D mesh extraction does not claim a 2D CAD scene."),
        }
        return
    if table == "mesh_facets" and context.native_mesh_index_path is not None:
        if context.backend == "mesh_obj":
            yield from iter_obj_triangles(context.native_mesh_index_path, context.drawing_id)
        elif context.backend == "mesh_ply":
            yield from iter_ply_triangles(context.native_mesh_index_path, context.drawing_id)
        elif context.backend == "mesh_gltf":
            yield from iter_gltf_triangles(context.native_mesh_index_path, context.drawing_id)
        else:
            yield from iter_stl_facets(context.native_mesh_index_path, context.drawing_id)
    elif table == "mesh_vertices" and context.backend == "mesh_ply" and context.native_mesh_index_path is not None:
        yield from iter_ply_vertices(context.native_mesh_index_path, context.drawing_id)
    elif table == "mesh_vertices" and context.backend == "mesh_gltf" and context.native_mesh_index_path is not None:
        yield from iter_gltf_vertices(context.native_mesh_index_path, context.drawing_id)


__all__ = ["iter_mesh_rows"]
