from __future__ import annotations

import hashlib
import json
import os
import struct
from collections import Counter
from collections.abc import Iterator
from pathlib import Path
from typing import Any, BinaryIO
from uuid import uuid4

from cad.core.cad_common import replace_with_retry, sha256_file
from cad.document.cad_process import resolved_command, subprocess_summary


SCAN_METHOD_VERSION = "native-step-spf-structural-scan.v1"
INDEX_METHOD_VERSION = "native-step-spf-entity-index.v1"
INDEX_MAGIC = b"CADSTI01"
HEADER = struct.Struct("<8sIIQQQQQII")
RECORD = struct.Struct("<QQQQIIHHHH")
DIRECTORY = struct.Struct("<Q")
MAX_RECORDS = 10_000_000
MAX_TYPE_BYTES = 4096


def native_step_index(path: Path, index_path: Path) -> dict[str, Any]:
    configured = os.environ.get("CAD_NATIVE_GEOMETRY_KERNEL_PATH", "").strip()
    executable = resolved_command(configured or None)
    if executable is None:
        raise RuntimeError("CAD native STEP-SPF indexing requires the geometry kernel.")
    before = sha256_file(path)
    index_path.parent.mkdir(parents=True, exist_ok=True)
    temporary = index_path.parent / f".{index_path.name}.{os.getpid()}.{uuid4().hex}.tmp"
    try:
        code, stdout, stderr = subprocess_summary(
            [str(executable), "--index-step", str(path), str(temporary)],
            _bounded_timeout(os.environ.get("CAD_NATIVE_GEOMETRY_TIMEOUT_SECONDS")),
        )
        after = sha256_file(path)
        if before != after:
            raise RuntimeError("CAD source changed during native STEP-SPF indexing.")
        if code != 0:
            raise RuntimeError(
                "CAD native STEP-SPF indexing failed: "
                + (stderr.strip() or stdout.strip() or f"exit {code}")
            )
        try:
            report = _validated_report(json.loads(stdout))
        except (TypeError, ValueError) as exc:
            raise RuntimeError("CAD native STEP-SPF index returned invalid JSON metrics.") from exc
        if report["inputBytes"] != path.stat().st_size:
            raise RuntimeError("CAD STEP-SPF source size changed during indexing.")
        summary = validate_step_index(temporary, report)
        replace_with_retry(temporary, index_path)
        report.update({
            "sourceSha256": after,
            "entityIndexSha256": sha256_file(index_path),
            "entityIndexSummary": summary,
        })
        return report
    finally:
        temporary.unlink(missing_ok=True)


def _validated_report(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise RuntimeError("CAD native STEP-SPF response must be an object.")
    if value.get("methodVersion") != SCAN_METHOD_VERSION or value.get("indexMethodVersion") != INDEX_METHOD_VERSION:
        raise RuntimeError("CAD native STEP-SPF method version is unsupported.")
    if value.get("structureOk") is not True or value.get("scanComplete") is not True or value.get("entityIndexComplete") is not True:
        raise RuntimeError("CAD native STEP-SPF structural or index evidence is incomplete.")
    result = dict(value)
    for field in (
        "inputBytes", "statementCount", "headerSectionCount", "dataSectionCount",
        "endsecCount", "entityCount", "referenceCount", "maximumNestingDepth",
        "invalidStatementCount", "unresolvedReferenceCount", "entityIndexRecordCount", "entityIndexBytes",
        "entityIndexPayloadBytes", "entityIndexDirectoryBytes",
    ):
        item = value.get(field)
        if isinstance(item, bool) or not isinstance(item, int) or item < 0:
            raise RuntimeError(f"CAD native STEP-SPF response has invalid {field}.")
    if value["entityCount"] != value["entityIndexRecordCount"] or value["invalidStatementCount"] != 0 or value["unresolvedReferenceCount"] != 0:
        raise RuntimeError("CAD native STEP-SPF entity counts are inconsistent.")
    schemas = value.get("schemaNames")
    types = value.get("entityTypeCounts")
    if not isinstance(schemas, list) or not schemas or not all(isinstance(item, str) and item for item in schemas):
        raise RuntimeError("CAD native STEP-SPF schema evidence is invalid.")
    if not isinstance(types, dict) or any(not isinstance(key, str) or not isinstance(count, int) or count < 0 for key, count in types.items()):
        raise RuntimeError("CAD native STEP-SPF entity distribution is invalid.")
    return result


def _read_header(stream: BinaryIO, path: Path) -> tuple[Any, ...]:
    raw = stream.read(HEADER.size)
    if len(raw) != HEADER.size:
        raise RuntimeError("CAD native STEP entity index header is truncated.")
    header = HEADER.unpack(raw)
    magic, version, header_bytes, count, _input, payload, directory_offset, directory_bytes, flags, reserved = header
    if magic != INDEX_MAGIC or version != 1 or header_bytes != HEADER.size or count > MAX_RECORDS or flags != 3 or reserved != 0:
        raise RuntimeError("CAD native STEP entity index header is invalid.")
    if directory_offset != HEADER.size + payload or directory_bytes != count * DIRECTORY.size or path.stat().st_size != directory_offset + directory_bytes:
        raise RuntimeError("CAD native STEP entity index size is inconsistent.")
    return header


def _read_directory(stream: BinaryIO, header: tuple[Any, ...]) -> list[int]:
    stream.seek(header[6])
    offsets = [DIRECTORY.unpack(stream.read(DIRECTORY.size))[0] for _ in range(header[3])]
    if offsets and offsets[0] != HEADER.size:
        raise RuntimeError("CAD native STEP entity index directory start is invalid.")
    if any(current <= previous or current >= header[6] for previous, current in zip(offsets, offsets[1:])):
        raise RuntimeError("CAD native STEP entity index directory is invalid.")
    return offsets


def _read_record(stream: BinaryIO, ordinal: int, input_bytes: int) -> dict[str, Any]:
    raw = stream.read(RECORD.size)
    if len(raw) != RECORD.size:
        raise RuntimeError("CAD native STEP entity index record is truncated.")
    values = RECORD.unpack(raw)
    record_ordinal, start, end, instance_id, argument_bytes, references, depth, flags, type_bytes, reserved = values
    if record_ordinal != ordinal or start >= end or end > input_bytes or instance_id < 1 or flags != 1 or reserved != 0 or type_bytes < 1 or type_bytes > MAX_TYPE_BYTES:
        raise RuntimeError("CAD native STEP entity index record is invalid.")
    raw_type = stream.read(type_bytes)
    try:
        entity_type = raw_type.decode("ascii")
    except UnicodeDecodeError as exc:
        raise RuntimeError("CAD native STEP entity type is not ASCII.") from exc
    if len(raw_type) != type_bytes or not entity_type.replace("_", "A").isalnum():
        raise RuntimeError("CAD native STEP entity type is invalid.")
    reference_ids = []
    for _ in range(references):
        raw_reference = stream.read(8)
        if len(raw_reference) != 8:
            raise RuntimeError("CAD native STEP entity reference payload is truncated.")
        reference_id = struct.unpack("<Q", raw_reference)[0]
        if reference_id < 1:
            raise RuntimeError("CAD native STEP entity reference target is invalid.")
        reference_ids.append(reference_id)
    return {
        "ordinal": record_ordinal, "instanceId": instance_id, "entityType": entity_type,
        "startByte": start, "endByte": end, "byteLength": end - start,
        "argumentBytes": argument_bytes, "referenceCount": references,
        "maxNestingDepth": depth,
        "referenceInstanceIds": reference_ids,
    }


def _records(path: Path) -> Iterator[dict[str, Any]]:
    with path.open("rb") as stream:
        header = _read_header(stream, path)
        offsets = _read_directory(stream, header)
        previous_end = 0
        for ordinal, offset in enumerate(offsets):
            stream.seek(offset)
            record = _read_record(stream, ordinal, header[4])
            expected_end = offsets[ordinal + 1] if ordinal + 1 < len(offsets) else header[6]
            if stream.tell() != expected_end or record["startByte"] < previous_end:
                raise RuntimeError("CAD native STEP entity index boundaries are inconsistent.")
            previous_end = record["endByte"]
            yield record


def validate_step_index(path: Path, report: dict[str, Any]) -> dict[str, int]:
    records = list(_records(path))
    counts = Counter(record["entityType"] for record in records)
    references = sum(record["referenceCount"] for record in records)
    maximum_depth = max((record["maxNestingDepth"] for record in records), default=0)
    with path.open("rb") as stream:
        header = _read_header(stream, path)
    if header[3] != report["entityIndexRecordCount"] or header[4] != report["inputBytes"] or header[5] != report["entityIndexPayloadBytes"] or header[7] != report["entityIndexDirectoryBytes"] or path.stat().st_size != report["entityIndexBytes"]:
        raise RuntimeError("CAD native STEP entity index does not match its scan report.")
    if dict(counts) != report["entityTypeCounts"] or references != report["referenceCount"] or maximum_depth != report["maximumNestingDepth"]:
        raise RuntimeError("CAD native STEP entity index metrics are inconsistent.")
    return {"recordCount": len(records), "referenceCount": references, "maximumNestingDepth": maximum_depth}


def iter_step_entities(path: Path, source_path: Path, drawing_id: str) -> Iterator[dict[str, Any]]:
    with source_path.open("rb") as source:
        for record in _records(path):
            source.seek(record["startByte"])
            statement = source.read(record["byteLength"])
            if len(statement) != record["byteLength"]:
                raise RuntimeError("CAD STEP-SPF entity source slice is truncated.")
            public_record = {key: value for key, value in record.items() if key != "referenceInstanceIds"}
            yield {
                "drawingId": drawing_id,
                **public_record,
                "statementSha256": hashlib.sha256(statement).hexdigest(),
            }


def iter_step_references(path: Path, drawing_id: str) -> Iterator[dict[str, Any]]:
    for record in _records(path):
        for reference_ordinal, target_id in enumerate(record["referenceInstanceIds"]):
            yield {
                "drawingId": drawing_id,
                "sourceOrdinal": record["ordinal"],
                "sourceInstanceId": record["instanceId"],
                "sourceEntityType": record["entityType"],
                "referenceOrdinal": reference_ordinal,
                "targetInstanceId": target_id,
                "targetResolved": True,
            }


def _bounded_timeout(value: str | None) -> int:
    try:
        parsed = int(value or "120")
    except ValueError:
        parsed = 120
    return max(1, min(900, parsed))
