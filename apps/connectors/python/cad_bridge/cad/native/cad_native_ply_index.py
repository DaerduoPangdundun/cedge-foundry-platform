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
from cad.document.cad_process import resolved_command, subprocess_summary


SCAN_METHOD_VERSION = "native-ply-structural-scan.v1"
INDEX_METHOD_VERSION = "native-ply-mesh-index.v1"
INDEX_MAGIC = b"CADPLY01"
HEADER = struct.Struct("<8sII6Q4Id6d3Q")
VERTEX = struct.Struct("<QQQ6d4HII")
TRIANGLE = struct.Struct("<QQQQII3Q13dII")
MAX_VERTICES = 10_000_000
MAX_TRIANGLES = 50_000_000


def native_ply_index(path: Path, index_path: Path) -> dict[str, Any]:
    configured = os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH", "").strip()
    executable = resolved_command(configured or None)
    if executable is None:
        raise RuntimeError("CAD native PLY indexing requires the geometry kernel.")
    before = sha256_file(path)
    index_path.parent.mkdir(parents=True, exist_ok=True)
    temporary = index_path.parent / f".{index_path.name}.{os.getpid()}.{uuid4().hex}.tmp"
    try:
        code, stdout, stderr = subprocess_summary(
            [str(executable), "--index-ply", str(path), str(temporary)],
            _bounded_timeout(os.environ.get("CAD_NATIVE_GEOMETRY_TIMEOUT_SECONDS")),
        )
        after = sha256_file(path)
        if before != after:
            raise RuntimeError("CAD source changed during native PLY indexing.")
        if code != 0:
            raise RuntimeError(
                "CAD native PLY indexing failed: "
                + (stderr.strip() or stdout.strip() or f"exit {code}")
            )
        try:
            report = _validated_report(json.loads(stdout))
        except (TypeError, ValueError) as exc:
            raise RuntimeError("CAD native PLY index returned invalid JSON metrics.") from exc
        if report["inputBytes"] != path.stat().st_size:
            raise RuntimeError("CAD PLY source size changed during indexing.")
        summary = validate_ply_index(temporary, report)
        replace_with_retry(temporary, index_path)
        report.update({
            "sourceSha256": after,
            "meshIndexSha256": sha256_file(index_path),
            "meshIndexSummary": summary,
        })
        return report
    finally:
        temporary.unlink(missing_ok=True)


def _validated_report(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise RuntimeError("CAD native PLY response must be an object.")
    if value.get("methodVersion") != SCAN_METHOD_VERSION or value.get("indexMethodVersion") != INDEX_METHOD_VERSION:
        raise RuntimeError("CAD native PLY method version is unsupported.")
    if value.get("structureOk") is not True or value.get("scanComplete") is not True or value.get("meshIndexComplete") is not True:
        raise RuntimeError("CAD native PLY structural or index evidence is incomplete.")
    result = dict(value)
    for field in (
        "inputBytes", "headerBytes", "elementCount", "propertyCount", "vertexCount",
        "faceCount", "triangleCount", "degenerateTriangleCount",
        "ignoredElementRecordCount", "maximumListItems", "maximumLineBytes",
        "invalidRecordCount", "vertexIndexRecordCount", "triangleIndexRecordCount",
        "meshIndexBytes",
    ):
        item = value.get(field)
        if isinstance(item, bool) or not isinstance(item, int) or item < 0:
            raise RuntimeError(f"CAD native PLY response has invalid {field}.")
    if (
        value["vertexCount"] != value["vertexIndexRecordCount"]
        or value["triangleCount"] != value["triangleIndexRecordCount"]
        or value["invalidRecordCount"] != 0
        or not 0 < value["vertexCount"] <= MAX_VERTICES
        or value["triangleCount"] > MAX_TRIANGLES
    ):
        raise RuntimeError("CAD native PLY index counts are inconsistent.")
    if value.get("format") not in {"ascii", "binary_little_endian", "binary_big_endian"} or value.get("boundsPresent") is not True:
        raise RuntimeError("CAD native PLY format or bounds evidence is invalid.")
    area = value.get("surfaceArea")
    if isinstance(area, bool) or not isinstance(area, (int, float)) or not math.isfinite(area) or area < 0:
        raise RuntimeError("CAD native PLY surface area is invalid.")
    for field in ("boundsMin", "boundsMax"):
        point = value.get(field)
        if not isinstance(point, list) or len(point) != 3 or any(
            isinstance(item, bool) or not isinstance(item, (int, float)) or not math.isfinite(item)
            for item in point
        ):
            raise RuntimeError(f"CAD native PLY response has invalid {field}.")
    return result


def _header(stream: BinaryIO, path: Path) -> tuple[Any, ...]:
    raw = stream.read(HEADER.size)
    if len(raw) != HEADER.size:
        raise RuntimeError("CAD native PLY mesh index header is truncated.")
    header = HEADER.unpack(raw)
    (
        magic, version, header_bytes, _input_bytes, vertex_count, _face_count,
        triangle_count, vertex_offset, triangle_offset, vertex_bytes, triangle_bytes,
        format_code, flags, _area, *_rest,
    ) = header
    expected_triangle_offset = HEADER.size + vertex_count * VERTEX.size
    expected_size = expected_triangle_offset + triangle_count * TRIANGLE.size
    if (
        magic != INDEX_MAGIC or version != 1 or header_bytes != HEADER.size
        or vertex_count > MAX_VERTICES or triangle_count > MAX_TRIANGLES
        or vertex_offset != HEADER.size or triangle_offset != expected_triangle_offset
        or vertex_bytes != VERTEX.size or triangle_bytes != TRIANGLE.size
        or format_code not in {1, 2, 3} or flags != 1
        or header[-2:] != (0, 0) or path.stat().st_size != expected_size
    ):
        raise RuntimeError("CAD native PLY mesh index header is invalid.")
    return header


def _vertex_records(path: Path) -> Iterator[dict[str, Any]]:
    with path.open("rb") as stream:
        header = _header(stream, path)
        input_bytes, vertex_count = header[3], header[4]
        stream.seek(header[7])
        previous_start = 0
        for ordinal in range(vertex_count):
            raw = stream.read(VERTEX.size)
            if len(raw) != VERTEX.size:
                raise RuntimeError("CAD native PLY vertex index record is truncated.")
            values = VERTEX.unpack(raw)
            record_ordinal, start, end = values[:3]
            coordinates = values[3:9]
            colors = values[9:13]
            flags, reserved = values[13:]
            if (
                record_ordinal != ordinal or start >= end or start < previous_start or end > input_bytes
                or any(not math.isfinite(item) for item in coordinates)
                or flags & ~3 or reserved != 0
            ):
                raise RuntimeError("CAD native PLY vertex index record is invalid.")
            previous_start = start
            yield {
                "ordinal": ordinal, "startByte": start, "endByte": end, "byteLength": end - start,
                "x": coordinates[0], "y": coordinates[1], "z": coordinates[2],
                "normalX": coordinates[3], "normalY": coordinates[4], "normalZ": coordinates[5],
                "normalPresent": bool(flags & 1),
                "red": colors[0], "green": colors[1], "blue": colors[2], "alpha": colors[3],
                "colorPresent": bool(flags & 2),
            }


def _triangle_records(path: Path) -> Iterator[dict[str, Any]]:
    with path.open("rb") as stream:
        header = _header(stream, path)
        input_bytes, vertex_count, triangle_count = header[3], header[4], header[6]
        stream.seek(header[8])
        previous_start = 0
        for ordinal in range(triangle_count):
            raw = stream.read(TRIANGLE.size)
            if len(raw) != TRIANGLE.size:
                raise RuntimeError("CAD native PLY triangle index record is truncated.")
            values = TRIANGLE.unpack(raw)
            record_ordinal, start, end, face_ordinal, triangle_in_face, source_vertices = values[:6]
            vertex_indices = values[6:9]
            coordinates = values[9:21]
            area = values[21]
            flags, reserved = values[22:]
            if (
                record_ordinal != ordinal or start >= end or start < previous_start or end > input_bytes
                or source_vertices < 3 or triangle_in_face >= source_vertices - 2
                or any(index >= vertex_count for index in vertex_indices)
                or any(not math.isfinite(item) for item in (*coordinates, area)) or area < 0
                or flags & ~1 or reserved != 0
            ):
                raise RuntimeError("CAD native PLY triangle index record is invalid.")
            previous_start = start
            yield {
                "ordinal": ordinal, "startByte": start, "endByte": end, "byteLength": end - start,
                "faceOrdinal": face_ordinal, "triangleInFace": triangle_in_face,
                "sourceVertexCount": source_vertices,
                "vertex0Index": vertex_indices[0], "vertex1Index": vertex_indices[1], "vertex2Index": vertex_indices[2],
                "normalX": coordinates[0], "normalY": coordinates[1], "normalZ": coordinates[2],
                "vertex0X": coordinates[3], "vertex0Y": coordinates[4], "vertex0Z": coordinates[5],
                "vertex1X": coordinates[6], "vertex1Y": coordinates[7], "vertex1Z": coordinates[8],
                "vertex2X": coordinates[9], "vertex2Y": coordinates[10], "vertex2Z": coordinates[11],
                "area": area, "attribute": 0, "degenerate": bool(flags & 1),
                "normalConsistent": True, "suppliedNormalPresent": False,
                "objectName": "", "groupName": "", "materialName": "", "smoothingGroup": "",
            }


def validate_ply_index(path: Path, report: dict[str, Any]) -> dict[str, Any]:
    vertices = list(_vertex_records(path))
    triangles = list(_triangle_records(path))
    with path.open("rb") as stream:
        header = _header(stream, path)
    area = sum(record["area"] for record in triangles)
    degenerate = sum(record["degenerate"] for record in triangles)
    tolerance = max(1e-12, abs(float(report["surfaceArea"])) * 1e-12)
    if (
        header[3] != report["inputBytes"] or header[4] != report["vertexIndexRecordCount"]
        or header[5] != report["faceCount"] or header[6] != report["triangleIndexRecordCount"]
        or path.stat().st_size != report["meshIndexBytes"]
        or abs(header[13] - float(report["surfaceArea"])) > tolerance
        or header[20] != report["degenerateTriangleCount"]
    ):
        raise RuntimeError("CAD native PLY mesh index does not match its scan report.")
    if abs(area - float(report["surfaceArea"])) > tolerance or degenerate != report["degenerateTriangleCount"]:
        raise RuntimeError("CAD native PLY mesh index geometry metrics are inconsistent.")
    return {
        "vertexCount": len(vertices), "triangleCount": len(triangles),
        "surfaceArea": area, "degenerateTriangleCount": degenerate,
    }


def iter_ply_vertices(path: Path, drawing_id: str) -> Iterator[dict[str, Any]]:
    for record in _vertex_records(path):
        yield {"drawingId": drawing_id, **record}


def iter_ply_triangles(path: Path, drawing_id: str) -> Iterator[dict[str, Any]]:
    for record in _triangle_records(path):
        yield {"drawingId": drawing_id, **record}


def _bounded_timeout(value: str | None) -> int:
    try:
        parsed = int(value or "120")
    except ValueError:
        parsed = 120
    return max(1, min(900, parsed))
