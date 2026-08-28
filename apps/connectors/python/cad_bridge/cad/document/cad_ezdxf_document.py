from __future__ import annotations

import codecs
from pathlib import Path
from typing import Any, Iterator


try:
    import ezdxf
    from ezdxf import recover as ezdxf_recover
except ImportError as exc:  # pragma: no cover - surfaced by connector probe
    ezdxf = None  # type: ignore[assignment]
    ezdxf_recover = None  # type: ignore[assignment]
    EZDXF_IMPORT_ERROR: Exception | None = exc
else:
    EZDXF_IMPORT_ERROR = None

EZDXF_VERSION = getattr(ezdxf, "__version__", None) if ezdxf is not None else None


def detected_utf8_dxf_encoding(path: Path) -> str | None:
    """Return UTF-8 only after validating the complete DXF byte stream."""
    if path.suffix.lower() != ".dxf":
        return None
    decoder = codecs.getincrementaldecoder("utf-8")("strict")
    saw_non_ascii = False
    try:
        with path.open("rb") as stream:
            while chunk := stream.read(1024 * 1024):
                saw_non_ascii = saw_non_ascii or any(byte >= 0x80 for byte in chunk)
                decoder.decode(chunk, final=False)
        decoder.decode(b"", final=True)
    except UnicodeDecodeError:
        return None
    return "utf-8" if saw_non_ascii else None


def entity_containers(doc: Any) -> Iterator[tuple[str, str, Any]]:
    for layout in doc.layouts:
        for entity in layout:
            yield "layout", str(layout.name), entity
    for block in doc.blocks:
        if bool(getattr(block, "is_any_layout", False)):
            continue
        for entity in block:
            yield "block", str(block.name), entity
