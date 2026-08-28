from __future__ import annotations

from pathlib import Path


SUPPORTED_EXTENSIONS = frozenset({".dxf", ".dwg", ".ifc", ".step", ".stp", ".stl", ".obj", ".ply", ".gltf", ".glb"})


def resolve_inside(
    root_value: str,
    candidate_value: str,
    *,
    must_exist: bool,
) -> tuple[Path, Path]:
    """Resolve a source path and fail closed when it escapes the configured root."""
    root = Path(root_value).expanduser().resolve(strict=True)
    candidate = Path(candidate_value).expanduser()
    resolved = (candidate if candidate.is_absolute() else root / candidate).resolve(strict=False)
    try:
        resolved.relative_to(root)
    except ValueError as exc:
        raise ValueError(f"CAD source path escapes configured source root: {candidate_value}") from exc
    if must_exist and not resolved.exists():
        raise FileNotFoundError(f"CAD source path does not exist: {candidate_value}")
    return root, resolved


def resolve_xref_file(source_root: Path, source_path: Path, xref_path: str) -> bool:
    """Report whether an external reference resolves next to the host drawing.

    AutoCAD resolves relative XREF paths against the host document folder and
    falls back to a bare-basename lookup in the same folder. Candidates are
    resolved and checked against ``source_root`` before filesystem probing.
    """
    value = str(xref_path or "").strip().replace("\\", "/")
    if not value:
        return False
    try:
        governed_root = source_root.resolve(strict=True)
    except OSError:
        return False
    base = source_path.parent
    reference = Path(value)
    candidates = [reference if reference.is_absolute() else base / reference]
    if reference.name and reference.name != value:
        candidates.append(base / reference.name)
    for candidate in candidates:
        try:
            resolved = candidate.resolve(strict=False)
            resolved.relative_to(governed_root)
            if resolved.is_file():
                return True
        except (OSError, ValueError):
            continue
    return False
