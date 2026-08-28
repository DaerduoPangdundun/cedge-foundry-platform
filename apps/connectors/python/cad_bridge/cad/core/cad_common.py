from __future__ import annotations

import base64
import hashlib
import json
import math
import os
import re
import time
from collections import Counter
from pathlib import Path
from typing import Any


SURROGATE_PATTERN = re.compile(r"[\ud800-\udfff]")
_unicode_replacement_count = 0
_degraded_evaluations: Counter[str] = Counter()

TRANSIENT_REPLACE_WINERRORS = frozenset({5, 32})


def replace_with_retry(
    temporary: Path,
    target: Path,
    *,
    attempts: int = 3,
    delay_seconds: float = 0.1,
) -> None:
    """os.replace with tolerance for transient Windows file locks.

    Antivirus scans and backup agents frequently hold a freshly written temp
    file for a few hundred milliseconds (WinError 5/32); retrying with a short
    backoff avoids discarding otherwise complete extractions.
    """
    last_error: OSError | None = None
    for attempt in range(1, max(1, attempts) + 1):
        try:
            os.replace(temporary, target)
            return
        except OSError as error:
            transient = isinstance(error, PermissionError) or getattr(error, "winerror", None) in TRANSIENT_REPLACE_WINERRORS
            if not transient:
                raise
            last_error = error
            if attempt < attempts:
                time.sleep(delay_seconds * attempt)
    assert last_error is not None
    raise last_error


def reset_unicode_replacement_count() -> None:
    global _unicode_replacement_count
    _unicode_replacement_count = 0


def unicode_replacement_count() -> int:
    return _unicode_replacement_count


def reset_degraded_evaluations() -> None:
    global _degraded_evaluations
    _degraded_evaluations = Counter()


def note_degraded_evaluation(reason: str) -> None:
    """Record one evaluation that silently degraded to a missing value."""
    _degraded_evaluations[reason] += 1


def degraded_evaluation_diagnostics() -> list[str]:
    return [
        f"Degraded {count} {reason} evaluation(s) to missing values without failing extraction."
        for reason, count in sorted(_degraded_evaluations.items())
    ]


def normalize_string(value: str) -> str:
    global _unicode_replacement_count
    matches = SURROGATE_PATTERN.findall(value)
    if not matches:
        return value
    _unicode_replacement_count += len(matches)
    return SURROGATE_PATTERN.sub("\ufffd", value)


def sanitize_unicode(value: Any) -> Any:
    if isinstance(value, str):
        return normalize_string(value)
    if isinstance(value, dict):
        return {normalize_string(str(key)): sanitize_unicode(item) for key, item in value.items()}
    if isinstance(value, list):
        return [sanitize_unicode(item) for item in value]
    if isinstance(value, tuple):
        return [sanitize_unicode(item) for item in value]
    return value


def canonical_json(value: Any) -> str:
    return json.dumps(sanitize_unicode(value), ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def scalar(value: Any) -> Any:
    if isinstance(value, str):
        return normalize_string(value)
    if value is None or isinstance(value, (int, float, bool)):
        return value
    if isinstance(value, bytes):
        return base64.b64encode(value).decode("ascii")
    if hasattr(value, "x") and hasattr(value, "y"):
        return [float(value.x), float(value.y), float(getattr(value, "z", 0.0))]
    if isinstance(value, dict):
        return {str(key): scalar(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [scalar(item) for item in value]
    try:
        return [scalar(item) for item in value]
    except TypeError:
        return str(value)


def sha256_file(path: Path) -> str:
    with open_file_with_retry(path, "rb") as stream:
        digest = hashlib.sha256()
        while chunk := stream.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def is_transient_lock_error(error: BaseException) -> bool:
    """True for Windows AV/backup/AutoCAD share violations worth retrying."""
    if isinstance(error, PermissionError):
        return True
    winerror = getattr(error, "winerror", None)
    return winerror in TRANSIENT_REPLACE_WINERRORS


def open_file_with_retry(path: Path, mode: str, *, attempts: int = 3, delay_seconds: float = 0.2):
    """Open a source file with tolerance for transient exclusive locks.

    Drawings are routinely held briefly by AutoCAD saves, antivirus scans and
    backup agents; a short backoff avoids failing an otherwise healthy sync.
    """
    last_error: OSError | None = None
    for attempt in range(1, max(1, attempts) + 1):
        try:
            return path.open(mode)
        except OSError as error:
            if not is_transient_lock_error(error):
                raise
            last_error = error
            if attempt < attempts:
                time.sleep(delay_seconds * attempt)
    assert last_error is not None
    raise last_error


def finite_number(value: Any) -> float | None:
    try:
        converted = float(value)
    except (TypeError, ValueError):
        return None
    return converted if math.isfinite(converted) else None


def row_geometry(row: dict[str, Any]) -> dict[str, Any]:
    try:
        value = json.loads(str(row.get("geometryJson") or "{}"))
    except json.JSONDecodeError:
        return {}
    return value if isinstance(value, dict) else {}


def ranked_counts(counter: Counter[str], limit: int, name: str) -> list[dict[str, Any]]:
    return [
        {name: key, "count": count}
        for key, count in sorted(counter.items(), key=lambda item: (-item[1], item[0].casefold()))[:limit]
    ]


def block_definition_family(value: Any) -> str:
    name = re.sub(r"\s+", " ", str(value or "")).strip()
    generated = re.fullmatch(r"\$([^$]+)\$\d+", name)
    if generated:
        return generated.group(1)
    if re.fullmatch(r"\*U\d+", name, re.IGNORECASE):
        return "anonymous_dynamic_block"
    return name or "unnamed_block"


def point_segment_projection(
    x: float,
    y: float,
    start_x: float,
    start_y: float,
    end_x: float,
    end_y: float,
) -> tuple[float, float] | None:
    """Return (distance_to_clamped_segment, raw_parameter) or None when degenerate.

    The canonical point-to-segment math shared by spatial evidence, topology
    endpoint contacts, and block footprint contact ranking.
    """
    delta_x, delta_y = end_x - start_x, end_y - start_y
    length_squared = delta_x * delta_x + delta_y * delta_y
    if length_squared <= 1e-18:
        return None
    parameter = ((x - start_x) * delta_x + (y - start_y) * delta_y) / length_squared
    clamped = max(0.0, min(1.0, parameter))
    nearest_x = start_x + clamped * delta_x
    nearest_y = start_y + clamped * delta_y
    return math.hypot(x - nearest_x, y - nearest_y), parameter
