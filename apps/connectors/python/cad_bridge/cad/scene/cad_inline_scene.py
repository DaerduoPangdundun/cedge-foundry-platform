"""Compatibility facade for inline Agent CAD scene compilation."""

from cad.scene.cad_ezdxf_inline_scene import build_ezdxf_inline_scene, inline_primitive
from cad.scene.cad_inline_scene_protocol import (
    INLINE_SCENE_ENCODING,
    INLINE_SCENE_MAX_BYTES,
    empty_inline_scene,
    encoded_scene_result,
)

__all__ = [
    "INLINE_SCENE_ENCODING",
    "INLINE_SCENE_MAX_BYTES",
    "build_ezdxf_inline_scene",
    "empty_inline_scene",
    "encoded_scene_result",
    "inline_primitive",
]
