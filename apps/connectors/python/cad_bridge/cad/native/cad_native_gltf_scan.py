from __future__ import annotations

import json
import math
import os
import struct
from collections.abc import Iterator
from pathlib import Path
from typing import Any, BinaryIO
from uuid import uuid4

from cad.core.cad_common import replace_with_retry, sha256_file
from cad.core.cad_source_identity import gltf_content_binding
from cad.document.cad_process import resolved_command, subprocess_summary


SCAN_METHOD_VERSION = "native-gltf2-structural-scan.v1"
INDEX_METHOD_VERSION = "native-gltf2-geometry-index.v2"
INDEX_MAGIC = b"CADGLT01"
HEADER = struct.Struct("<8sII5Q4Id6d4Q")
VERTEX = struct.Struct("<Q5IQI6d4HII")
TRIANGLE = struct.Struct("<Q4I3Q13dII")
MAX_VERTICES = 20_000_000
MAX_TRIANGLES = 50_000_000


def native_gltf_scan(path: Path) -> dict[str, Any]:
    configured = os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH", "").strip()
    executable = resolved_command(configured or None)
    if executable is None:
        raise RuntimeError("CAD native glTF scanning requires the geometry kernel.")
    before = gltf_content_binding(path)
    code, stdout, stderr = subprocess_summary(
        [str(executable), "--scan-gltf", str(path)],
        _bounded_timeout(os.environ.get("CAD_NATIVE_GEOMETRY_TIMEOUT_SECONDS")),
    )
    after = gltf_content_binding(path)
    if before != after:
        raise RuntimeError("CAD source changed during native glTF scanning.")
    if code != 0:
        raise RuntimeError(
            "CAD native glTF scanning failed: "
            + (stderr.strip() or stdout.strip() or f"exit {code}")
        )
    try:
        report = _validated_report(json.loads(stdout))
    except (TypeError, ValueError) as exc:
        raise RuntimeError("CAD native glTF scan returned invalid JSON metrics.") from exc
    if report["inputBytes"] != path.stat().st_size:
        raise RuntimeError("CAD glTF source size changed during structural scanning.")
    report["fileSourceSha256"] = after["fileSourceSha256"]
    report["sourceBindingSha256"] = after["sourceBindingSha256"]
    report["externalResourceBindings"] = after["externalResources"]
    report["sourceSha256"] = after["sourceBindingSha256"]
    return report


def native_gltf_index(
    path: Path, index_path: Path, *, expected_binding: dict[str, Any] | None = None,
) -> dict[str, Any]:
    configured = os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH", "").strip()
    executable = resolved_command(configured or None)
    if executable is None:
        raise RuntimeError("CAD native glTF indexing requires the geometry kernel.")
    before = gltf_content_binding(path)
    if expected_binding is not None and before != expected_binding:
        raise RuntimeError("CAD glTF content binding changed before native indexing.")
    index_path.parent.mkdir(parents=True, exist_ok=True)
    temporary = index_path.parent / f".{index_path.name}.{os.getpid()}.{uuid4().hex}.tmp"
    try:
        code, stdout, stderr = subprocess_summary(
            [str(executable), "--index-gltf", str(path), str(temporary)],
            _bounded_timeout(os.environ.get("CAD_NATIVE_GEOMETRY_TIMEOUT_SECONDS")),
        )
        after = gltf_content_binding(path)
        if before != after:
            raise RuntimeError("CAD source changed during native glTF indexing.")
        if code != 0:
            raise RuntimeError(
                "CAD native glTF indexing failed: "
                + (stderr.strip() or stdout.strip() or f"exit {code}")
            )
        try:
            report = _validated_report(json.loads(stdout))
        except (TypeError, ValueError) as exc:
            raise RuntimeError("CAD native glTF index returned invalid JSON metrics.") from exc
        if report.get("indexMethodVersion") != INDEX_METHOD_VERSION or report.get("geometryIndexComplete") is not True:
            raise RuntimeError("CAD native glTF geometry index evidence is incomplete.")
        summary = validate_gltf_index(temporary, report)
        replace_with_retry(temporary, index_path)
        report.update({
            "geometryIndexSha256": sha256_file(index_path),
            "geometryIndexSummary": summary,
            "fileSourceSha256": after["fileSourceSha256"],
            "sourceBindingSha256": after["sourceBindingSha256"],
            "externalResourceBindings": after["externalResources"],
            "sourceSha256": after["sourceBindingSha256"],
        })
        return report
    finally:
        temporary.unlink(missing_ok=True)


def _validated_report(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict) or value.get("methodVersion") != SCAN_METHOD_VERSION:
        raise RuntimeError("CAD native glTF method version is unsupported.")
    if value.get("structureOk") is not True or value.get("scanComplete") is not True:
        raise RuntimeError("CAD native glTF structural evidence is incomplete.")
    result = dict(value)
    for field in (
        "inputBytes", "jsonBytes", "binaryChunkBytes", "unknownChunkCount",
        "jsonValueCount", "maximumJsonDepth", "bufferCount", "bufferViewCount",
        "accessorCount", "meshCount", "primitiveCount", "materialCount", "nodeCount",
        "sceneCount", "imageCount", "animationCount", "externalResourceCount",
        "embeddedResourceCount", "declaredBufferBytes", "resolvedBufferBytes",
        "sparseAccessorCount", "geometryVertexCount", "geometryTriangleCount",
        "pointPrimitiveCount", "linePrimitiveCount", "degenerateTriangleCount",
        "vertexIndexRecordCount", "triangleIndexRecordCount", "geometryIndexBytes",
        "invalidRecordCount",
    ):
        item = value.get(field)
        if isinstance(item, bool) or not isinstance(item, int) or item < 0:
            raise RuntimeError(f"CAD native glTF response has invalid {field}.")
    if value["jsonBytes"] == 0 or value["invalidRecordCount"] != 0:
        raise RuntimeError("CAD native glTF scan counts are inconsistent.")
    if value.get("format") not in {"gltf", "glb"}:
        raise RuntimeError("CAD native glTF format evidence is invalid.")
    if not isinstance(value.get("meshQuantizationUsed"), bool):
        raise RuntimeError("CAD native glTF quantization evidence is invalid.")
    area = value.get("surfaceArea")
    if isinstance(area, bool) or not isinstance(area, (int, float)) or not math.isfinite(area) or area < 0:
        raise RuntimeError("CAD native glTF surface area is invalid.")
    if value.get("boundsPresent") is True:
        for field in ("boundsMin", "boundsMax"):
            point = value.get(field)
            if not isinstance(point, list) or len(point) != 3 or any(
                isinstance(item, bool) or not isinstance(item, (int, float)) or not math.isfinite(item)
                for item in point
            ):
                raise RuntimeError(f"CAD native glTF response has invalid {field}.")
    return result


def _header(stream: BinaryIO, path: Path) -> tuple[Any, ...]:
    raw = stream.read(HEADER.size)
    if len(raw) != HEADER.size:
        raise RuntimeError("CAD native glTF geometry index header is truncated.")
    header = HEADER.unpack(raw)
    magic, version, header_bytes, _input, vertex_count, triangle_count, vertex_offset, triangle_offset = header[:8]
    vertex_bytes, triangle_bytes, flags, reserved = header[8:12]
    expected_triangle = HEADER.size + vertex_count * VERTEX.size
    expected_size = expected_triangle + triangle_count * TRIANGLE.size
    if (
        magic != INDEX_MAGIC or version != 1 or header_bytes != HEADER.size
        or vertex_count > MAX_VERTICES or triangle_count > MAX_TRIANGLES
        or vertex_offset != HEADER.size or triangle_offset != expected_triangle
        or vertex_bytes != VERTEX.size or triangle_bytes != TRIANGLE.size
        or flags != 1 or reserved != 0 or header[-2:] != (0, 0)
        or path.stat().st_size != expected_size
    ):
        raise RuntimeError("CAD native glTF geometry index header is invalid.")
    return header


def _vertex_records(path: Path) -> Iterator[dict[str, Any]]:
    with path.open("rb") as stream:
        header = _header(stream, path)
        stream.seek(header[6])
        for ordinal in range(header[4]):
            raw = stream.read(VERTEX.size)
            if len(raw) != VERTEX.size:
                raise RuntimeError("CAD native glTF vertex index record is truncated.")
            values = VERTEX.unpack(raw)
            record_ordinal = values[0]
            node, mesh, primitive, accessor, source_buffer = values[1:6]
            source_offset, source_bytes = values[6:8]
            coordinates = values[8:14]
            colors = values[14:18]
            flags, reserved = values[18:]
            if (
                record_ordinal != ordinal
                or ((source_bytes == 0) != (source_buffer == 0xFFFFFFFF))
                or (source_bytes == 0 and source_offset != 0)
                or any(not math.isfinite(item) for item in coordinates)
                or flags & ~3 or reserved != 0
            ):
                raise RuntimeError("CAD native glTF vertex index record is invalid.")
            yield {
                "ordinal": ordinal,
                "startByte": source_offset,
                "endByte": source_offset + source_bytes,
                "byteLength": source_bytes,
                "nodeIndex": node,
                "meshIndex": mesh,
                "primitiveIndex": primitive,
                "accessorIndex": accessor,
                "sourceBufferIndex": source_buffer,
                "sourceOffset": source_offset,
                "sourceBytes": source_bytes,
                "x": coordinates[0], "y": coordinates[1], "z": coordinates[2],
                "normalX": coordinates[3], "normalY": coordinates[4], "normalZ": coordinates[5],
                "normalPresent": bool(flags & 1),
                "red": colors[0], "green": colors[1], "blue": colors[2], "alpha": colors[3],
                "colorPresent": bool(flags & 2),
            }


def _triangle_records(path: Path) -> Iterator[dict[str, Any]]:
    with path.open("rb") as stream:
        header = _header(stream, path)
        stream.seek(header[7])
        for ordinal in range(header[5]):
            raw = stream.read(TRIANGLE.size)
            if len(raw) != TRIANGLE.size:
                raise RuntimeError("CAD native glTF triangle index record is truncated.")
            values = TRIANGLE.unpack(raw)
            record_ordinal, node, mesh, primitive, triangle_in_primitive = values[:5]
            vertex_ordinals = values[5:8]
            coordinates = values[8:20]
            area = values[20]
            flags, reserved = values[21:]
            if (
                record_ordinal != ordinal or any(item >= header[4] for item in vertex_ordinals)
                or any(not math.isfinite(item) for item in (*coordinates, area)) or area < 0
                or flags & ~1 or reserved != 0
            ):
                raise RuntimeError("CAD native glTF triangle index record is invalid.")
            yield {
                "ordinal": ordinal, "startByte": 0, "endByte": 0, "byteLength": 0,
                "faceOrdinal": ordinal, "triangleInFace": triangle_in_primitive,
                "sourceVertexCount": 3,
                "nodeIndex": node, "meshIndex": mesh, "primitiveIndex": primitive,
                "triangleInPrimitive": triangle_in_primitive,
                "vertex0Ordinal": vertex_ordinals[0], "vertex1Ordinal": vertex_ordinals[1], "vertex2Ordinal": vertex_ordinals[2],
                "normalX": coordinates[0], "normalY": coordinates[1], "normalZ": coordinates[2],
                "vertex0X": coordinates[3], "vertex0Y": coordinates[4], "vertex0Z": coordinates[5],
                "vertex1X": coordinates[6], "vertex1Y": coordinates[7], "vertex1Z": coordinates[8],
                "vertex2X": coordinates[9], "vertex2Y": coordinates[10], "vertex2Z": coordinates[11],
                "area": area, "attribute": 0, "degenerate": bool(flags & 1),
                "normalConsistent": True, "suppliedNormalPresent": False,
                "objectName": "", "groupName": "", "materialName": "", "smoothingGroup": "",
            }


def validate_gltf_index(path: Path, report: dict[str, Any]) -> dict[str, Any]:
    vertices = list(_vertex_records(path))
    triangles = list(_triangle_records(path))
    with path.open("rb") as stream:
        header = _header(stream, path)
    area = sum(item["area"] for item in triangles)
    degenerate = sum(item["degenerate"] for item in triangles)
    tolerance = max(1e-12, abs(float(report["surfaceArea"])) * 1e-12)
    if (
        header[3] != report["inputBytes"] or header[4] != report["vertexIndexRecordCount"]
        or header[5] != report["triangleIndexRecordCount"] or path.stat().st_size != report["geometryIndexBytes"]
        or abs(header[12] - float(report["surfaceArea"])) > tolerance
        or header[19] != report["degenerateTriangleCount"]
        or abs(area - float(report["surfaceArea"])) > tolerance
        or degenerate != report["degenerateTriangleCount"]
    ):
        raise RuntimeError("CAD native glTF geometry index does not match its scan report.")
    return {"vertexCount": len(vertices), "triangleCount": len(triangles), "surfaceArea": area}


def iter_gltf_vertices(path: Path, drawing_id: str) -> Iterator[dict[str, Any]]:
    for record in _vertex_records(path):
        yield {"drawingId": drawing_id, **record}


def iter_gltf_triangles(path: Path, drawing_id: str) -> Iterator[dict[str, Any]]:
    for record in _triangle_records(path):
        yield {"drawingId": drawing_id, **record}


def _bounded_timeout(value: str | None) -> int:
    try:
        parsed = int(value or "120")
    except ValueError:
        parsed = 120
    return max(1, min(900, parsed))
