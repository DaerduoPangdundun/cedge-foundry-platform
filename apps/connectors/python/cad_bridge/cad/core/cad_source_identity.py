from __future__ import annotations

import hashlib
import json
import struct
from pathlib import Path
from typing import Any
from urllib.parse import unquote_to_bytes

from cad.core.cad_common import canonical_json, sha256_file


GLTF_EXTENSIONS = frozenset({".gltf", ".glb"})
GLB_HEADER = struct.Struct("<III")
GLB_CHUNK = struct.Struct("<II")
GLB_MAGIC = 0x46546C67
GLB_JSON = 0x4E4F534A
MAX_GLTF_JSON_BYTES = 256 * 1024 * 1024


def _gltf_json(path: Path) -> dict[str, Any]:
    if path.suffix.lower() == ".gltf":
        raw = path.read_bytes()
    else:
        size = path.stat().st_size
        with path.open("rb") as stream:
            header = stream.read(GLB_HEADER.size)
            if len(header) != GLB_HEADER.size:
                raise ValueError("GLB header is truncated.")
            magic, version, declared = GLB_HEADER.unpack(header)
            chunk_header = stream.read(GLB_CHUNK.size)
            if magic != GLB_MAGIC or version != 2 or declared != size or len(chunk_header) != GLB_CHUNK.size:
                raise ValueError("GLB header is invalid.")
            length, chunk_type = GLB_CHUNK.unpack(chunk_header)
            if chunk_type != GLB_JSON or length == 0 or length > MAX_GLTF_JSON_BYTES or length % 4:
                raise ValueError("GLB JSON chunk is invalid.")
            raw = stream.read(length)
            if len(raw) != length:
                raise ValueError("GLB JSON chunk is truncated.")
    if not raw or len(raw) > MAX_GLTF_JSON_BYTES:
        raise ValueError("glTF JSON size is invalid.")
    value = json.loads(raw.decode("utf-8").rstrip(" \t\r\n\x00"))
    if not isinstance(value, dict):
        raise ValueError("glTF root must be an object.")
    return value


def _external_paths(path: Path, root: dict[str, Any]) -> list[tuple[str, Path]]:
    source_root = path.parent.resolve()
    resources: dict[str, Path] = {}
    for collection in ("buffers", "images"):
        values = root.get(collection, [])
        if not isinstance(values, list):
            raise ValueError(f"glTF {collection} must be an array.")
        for item in values:
            if not isinstance(item, dict) or "uri" not in item:
                continue
            uri = item["uri"]
            if not isinstance(uri, str) or not uri:
                raise ValueError(f"glTF {collection} URI is invalid.")
            if uri.startswith("data:"):
                continue
            if any(marker in uri for marker in (":", "?", "#")):
                raise ValueError("glTF external resource URI must be a relative local path.")
            try:
                decoded = unquote_to_bytes(uri).decode("utf-8", errors="strict")
            except UnicodeError as exc:
                raise ValueError("glTF external resource URI is not valid UTF-8.") from exc
            candidate = (source_root / decoded).resolve(strict=False)
            try:
                relative = candidate.relative_to(source_root).as_posix()
            except ValueError as exc:
                raise ValueError("glTF external resource escapes the source directory.") from exc
            if not candidate.is_file():
                raise ValueError("glTF external resource is missing or not a regular file.")
            resources[relative] = candidate
    return sorted(resources.items())


def _stable_file_evidence(path: Path) -> dict[str, Any]:
    before = path.stat()
    digest = sha256_file(path)
    after = path.stat()
    if before.st_size != after.st_size or before.st_mtime_ns != after.st_mtime_ns:
        raise RuntimeError("glTF content resource changed while its identity was calculated.")
    return {"byteSize": after.st_size, "sha256": digest}


def gltf_content_binding(path: Path) -> dict[str, Any]:
    source_sha256 = sha256_file(path)
    entries = [
        {"path": relative, **_stable_file_evidence(resource)}
        for relative, resource in _external_paths(path, _gltf_json(path))
    ]
    if sha256_file(path) != source_sha256:
        raise RuntimeError("glTF source changed while its content identity was calculated.")
    payload = {
        "kind": "gltf-content-binding.v1",
        "fileSourceSha256": source_sha256,
        "externalResources": entries,
    }
    return {
        **payload,
        "sourceBindingSha256": hashlib.sha256(canonical_json(payload).encode("utf-8")).hexdigest(),
    }


def source_content_sha256(path: Path) -> str:
    if path.suffix.lower() in GLTF_EXTENSIONS:
        return gltf_content_binding(path)["sourceBindingSha256"]
    return sha256_file(path)


__all__ = ["GLTF_EXTENSIONS", "gltf_content_binding", "source_content_sha256"]
