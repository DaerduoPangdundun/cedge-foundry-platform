from __future__ import annotations

import os
import shutil
from pathlib import Path
from typing import Any


def directory_bytes(path: Path) -> int:
    total = 0
    for current, _dirs, files in os.walk(path):
        for name in files:
            try:
                total += (Path(current) / name).stat().st_size
            except OSError:
                continue
    return total


def apply_retention_deletions(entries: list[dict[str, Any]]) -> tuple[int, list[str]]:
    """Delete exact planned paths and report only bytes actually reclaimed."""
    reclaimed = 0
    failures: list[str] = []
    for entry in entries:
        path = Path(str(entry["path"]))
        try:
            if path.is_dir():
                shutil.rmtree(path)
            else:
                path.unlink()
        except OSError as exc:
            failures.append(f"{path}: {exc}")
            continue
        reclaimed += int(entry["byteSize"])
    return reclaimed, failures
