from __future__ import annotations

import base64
import gzip
import json
from typing import Any

from cad.scene.cad_scene_contract import SCENE_PROTOCOL_VERSION


INLINE_SCENE_ENCODING = "gzip+base64"
# Keep the encoded scene below the platform's 8 MiB governed response cap,
# leaving room for schema fields and the surrounding JSON envelope.
INLINE_SCENE_MAX_BYTES = 7_000_000


def encoded_scene_result(
    scene: dict[str, Any],
    model_count: int,
    reachable_count: int,
) -> dict[str, Any]:
    raw = json.dumps(scene, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    # mtime=0 keeps gzip bytes deterministic for identical scenes; a wall-clock
    # header stamp would make every extraction digest unique and break the
    # verified artifact cache and racing-writer convergence.
    encoded = base64.b64encode(gzip.compress(raw, compresslevel=9, mtime=0)).decode("ascii")
    if len(encoded) > INLINE_SCENE_MAX_BYTES:
        raise ValueError(
            f"complete scene exceeds transport limit: {len(encoded)} > {INLINE_SCENE_MAX_BYTES}"
        )
    return {
        "sceneKind": "cad_scene",
        "sceneVersion": SCENE_PROTOCOL_VERSION,
        "sceneEncoding": INLINE_SCENE_ENCODING,
        "sceneData": encoded,
        "sceneModelEntityCount": model_count,
        "sceneReachableEntityCount": reachable_count,
        "sceneLayerCount": len(scene["layers"]),
        "sceneBlockCount": len(scene["blocks"]),
        "sceneCompressedBytes": len(encoded),
        "sceneUncompressedBytes": len(raw),
        "sceneComplete": True,
        "sceneError": "",
    }


def empty_inline_scene(error: str) -> dict[str, Any]:
    return {
        "sceneKind": "cad_scene",
        "sceneVersion": SCENE_PROTOCOL_VERSION,
        "sceneEncoding": INLINE_SCENE_ENCODING,
        "sceneData": "",
        "sceneModelEntityCount": 0,
        "sceneReachableEntityCount": 0,
        "sceneLayerCount": 0,
        "sceneBlockCount": 0,
        "sceneCompressedBytes": 0,
        "sceneUncompressedBytes": 0,
        "sceneComplete": False,
        "sceneError": error[:1000],
    }
