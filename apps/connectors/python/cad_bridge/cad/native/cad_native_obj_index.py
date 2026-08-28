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


SCAN_METHOD_VERSION = "native-obj-structural-scan.v1"
INDEX_METHOD_VERSION = "native-obj-triangle-index.v1"
INDEX_MAGIC = b"CADOBJ01"
HEADER = struct.Struct("<8sIIQQQQQII")
RECORD = struct.Struct("<QQQQII13d6H")
DIRECTORY = struct.Struct("<Q")
MAX_TRIANGLES = 50_000_000
MAX_NAME_BYTES = 4096


def native_obj_index(path: Path, index_path: Path) -> dict[str, Any]:
    configured = os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH", "").strip()
    executable = resolved_command(configured or None)
    if executable is None:
        raise RuntimeError("CAD native OBJ indexing requires the geometry kernel.")
    before = sha256_file(path)
    index_path.parent.mkdir(parents=True, exist_ok=True)
    temporary = index_path.parent / f".{index_path.name}.{os.getpid()}.{uuid4().hex}.tmp"
    try:
        code, stdout, stderr = subprocess_summary(
            [str(executable), "--index-obj", str(path), str(temporary)],
            _bounded_timeout(os.environ.get("CAD_NATIVE_GEOMETRY_TIMEOUT_SECONDS")),
        )
        after = sha256_file(path)
        if before != after:
            raise RuntimeError("CAD source changed during native OBJ indexing.")
        if code != 0:
            raise RuntimeError(
                "CAD native OBJ indexing failed: "
                + (stderr.strip() or stdout.strip() or f"exit {code}")
            )
        try:
            report = _validated_report(json.loads(stdout))
        except (TypeError, ValueError) as exc:
            raise RuntimeError("CAD native OBJ index returned invalid JSON metrics.") from exc
        if report["inputBytes"] != path.stat().st_size:
            raise RuntimeError("CAD OBJ source size changed during indexing.")
        summary = validate_obj_index(temporary, report)
        replace_with_retry(temporary, index_path)
        report.update({
            "sourceSha256": after,
            "triangleIndexSha256": sha256_file(index_path),
            "triangleIndexSummary": summary,
        })
        return report
    finally:
        temporary.unlink(missing_ok=True)


def _validated_report(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise RuntimeError("CAD native OBJ response must be an object.")
    if value.get("methodVersion") != SCAN_METHOD_VERSION or value.get("indexMethodVersion") != INDEX_METHOD_VERSION:
        raise RuntimeError("CAD native OBJ method version is unsupported.")
    if value.get("structureOk") is not True or value.get("scanComplete") is not True or value.get("triangleIndexComplete") is not True:
        raise RuntimeError("CAD native OBJ structural or index evidence is incomplete.")
    result = dict(value)
    for field in (
        "inputBytes", "lineCount", "vertexCount", "textureCoordinateCount", "normalCount",
        "faceCount", "triangleCount", "degenerateTriangleCount",
        "suppliedNormalTriangleCount", "inconsistentNormalCount", "ignoredStatementCount",
        "invalidStatementCount", "maximumLineBytes", "maximumFaceVertices",
        "triangleIndexRecordCount", "triangleIndexBytes", "triangleIndexPayloadBytes",
        "triangleIndexDirectoryBytes",
    ):
        item = value.get(field)
        if isinstance(item, bool) or not isinstance(item, int) or item < 0:
            raise RuntimeError(f"CAD native OBJ response has invalid {field}.")
    if value["triangleCount"] != value["triangleIndexRecordCount"] or value["invalidStatementCount"] != 0:
        raise RuntimeError("CAD native OBJ triangle counts are inconsistent.")
    area = value.get("surfaceArea")
    if isinstance(area, bool) or not isinstance(area, (int, float)) or not math.isfinite(area) or area < 0:
        raise RuntimeError("CAD native OBJ surface area is invalid.")
    if value.get("format") != "obj" or value.get("boundsPresent") is not True:
        raise RuntimeError("CAD native OBJ format or bounds evidence is invalid.")
    for field in ("boundsMin", "boundsMax"):
        point = value.get(field)
        if not isinstance(point, list) or len(point) != 3 or any(isinstance(item, bool) or not isinstance(item, (int, float)) or not math.isfinite(item) for item in point):
            raise RuntimeError(f"CAD native OBJ response has invalid {field}.")
    return result


def _header(stream: BinaryIO, path: Path) -> tuple[Any, ...]:
    raw = stream.read(HEADER.size)
    if len(raw) != HEADER.size:
        raise RuntimeError("CAD native OBJ triangle index header is truncated.")
    header = HEADER.unpack(raw)
    magic, version, header_bytes, count, _input, payload, directory_offset, directory_bytes, flags, reserved = header
    if magic != INDEX_MAGIC or version != 1 or header_bytes != HEADER.size or count > MAX_TRIANGLES or flags != 3 or reserved != 0:
        raise RuntimeError("CAD native OBJ triangle index header is invalid.")
    if directory_offset != HEADER.size + payload or directory_bytes != count * DIRECTORY.size or path.stat().st_size != directory_offset + directory_bytes:
        raise RuntimeError("CAD native OBJ triangle index size is inconsistent.")
    return header


def _directory(stream: BinaryIO, header: tuple[Any, ...]) -> list[int]:
    stream.seek(header[6])
    offsets = []
    for _ in range(header[3]):
        raw = stream.read(DIRECTORY.size)
        if len(raw) != DIRECTORY.size:
            raise RuntimeError("CAD native OBJ triangle index directory is truncated.")
        offsets.append(DIRECTORY.unpack(raw)[0])
    if offsets and offsets[0] != HEADER.size:
        raise RuntimeError("CAD native OBJ triangle index directory start is invalid.")
    if any(current <= previous or current >= header[6] for previous, current in zip(offsets, offsets[1:])):
        raise RuntimeError("CAD native OBJ triangle index directory is invalid.")
    return offsets


def _read_name(stream: BinaryIO, size: int) -> str:
    if size > MAX_NAME_BYTES:
        raise RuntimeError("CAD native OBJ triangle index name exceeds its limit.")
    raw = stream.read(size)
    if len(raw) != size:
        raise RuntimeError("CAD native OBJ triangle index name is truncated.")
    return raw.decode("utf-8", errors="replace")


def _records(path: Path) -> Iterator[dict[str, Any]]:
    with path.open("rb") as stream:
        header = _header(stream, path)
        offsets = _directory(stream, header)
        previous_start = 0
        for ordinal, offset in enumerate(offsets):
            stream.seek(offset)
            raw = stream.read(RECORD.size)
            if len(raw) != RECORD.size:
                raise RuntimeError("CAD native OBJ triangle index record is truncated.")
            values = RECORD.unpack(raw)
            record_ordinal, start, end, face_ordinal, triangle_in_face, source_vertices = values[:6]
            coordinates = values[6:18]
            area = values[18]
            flags, object_bytes, group_bytes, material_bytes, smoothing_bytes, reserved = values[19:]
            if record_ordinal != ordinal or start >= end or start < previous_start or end > header[4] or source_vertices < 3 or triangle_in_face >= source_vertices - 2 or any(not math.isfinite(item) for item in (*coordinates, area)) or area < 0 or flags & ~7 or reserved != 0:
                raise RuntimeError("CAD native OBJ triangle index record is invalid.")
            previous_start = start
            names = [_read_name(stream, size) for size in (object_bytes, group_bytes, material_bytes, smoothing_bytes)]
            expected_end = offsets[ordinal + 1] if ordinal + 1 < len(offsets) else header[6]
            if stream.tell() != expected_end:
                raise RuntimeError("CAD native OBJ triangle index record boundary is inconsistent.")
            yield {
                "ordinal": ordinal, "startByte": start, "endByte": end, "byteLength": end - start,
                "faceOrdinal": face_ordinal, "triangleInFace": triangle_in_face,
                "sourceVertexCount": source_vertices,
                "normalX": coordinates[0], "normalY": coordinates[1], "normalZ": coordinates[2],
                "vertex0X": coordinates[3], "vertex0Y": coordinates[4], "vertex0Z": coordinates[5],
                "vertex1X": coordinates[6], "vertex1Y": coordinates[7], "vertex1Z": coordinates[8],
                "vertex2X": coordinates[9], "vertex2Y": coordinates[10], "vertex2Z": coordinates[11],
                "area": area, "attribute": 0, "degenerate": bool(flags & 1),
                "suppliedNormalPresent": bool(flags & 2), "normalConsistent": bool(flags & 4),
                "objectName": names[0], "groupName": names[1], "materialName": names[2],
                "smoothingGroup": names[3],
            }


def validate_obj_index(path: Path, report: dict[str, Any]) -> dict[str, Any]:
    records = list(_records(path))
    with path.open("rb") as stream:
        header = _header(stream, path)
    area = sum(record["area"] for record in records)
    degenerate = sum(record["degenerate"] for record in records)
    supplied = sum(record["suppliedNormalPresent"] for record in records)
    inconsistent = sum(not record["normalConsistent"] for record in records)
    tolerance = max(1e-12, abs(float(report["surfaceArea"])) * 1e-12)
    if header[3] != report["triangleIndexRecordCount"] or header[4] != report["inputBytes"] or header[5] != report["triangleIndexPayloadBytes"] or header[7] != report["triangleIndexDirectoryBytes"] or path.stat().st_size != report["triangleIndexBytes"]:
        raise RuntimeError("CAD native OBJ triangle index does not match its scan report.")
    if abs(area - float(report["surfaceArea"])) > tolerance or degenerate != report["degenerateTriangleCount"] or supplied != report["suppliedNormalTriangleCount"] or inconsistent != report["inconsistentNormalCount"]:
        raise RuntimeError("CAD native OBJ triangle index geometry metrics are inconsistent.")
    return {"recordCount": len(records), "surfaceArea": area, "degenerateTriangleCount": degenerate}


def iter_obj_triangles(path: Path, drawing_id: str) -> Iterator[dict[str, Any]]:
    for record in _records(path):
        yield {"drawingId": drawing_id, **record}


def _bounded_timeout(value: str | None) -> int:
    try:
        parsed = int(value or "120")
    except ValueError:
        parsed = 120
    return max(1, min(900, parsed))
