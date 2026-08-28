from __future__ import annotations

from pathlib import Path


def governed_raster_path(
    source_root: Path,
    source_path: Path,
    reference: str,
) -> str | None:
    """Resolve an IMAGE reference without allowing reads outside sourceRoot."""
    value = str(reference or "").strip().replace("\\", "/")
    if not value:
        return None
    referenced = Path(value)
    candidates = [referenced if referenced.is_absolute() else source_path.parent / referenced]
    basename = referenced.name
    if basename and basename != value:
        candidates.append(source_path.parent / basename)
    try:
        governed_root = source_root.resolve(strict=True)
    except OSError:
        return None
    for candidate in candidates:
        try:
            resolved = candidate.resolve(strict=False)
            resolved.relative_to(governed_root)
            if resolved.is_file():
                return str(resolved)
        except (OSError, ValueError):
            continue
    return None
