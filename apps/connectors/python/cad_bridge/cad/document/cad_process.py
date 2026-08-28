from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

MAX_DIAGNOSTIC_CHARS = 32 * 1024


def resolved_command(command_value: str | None) -> Path | None:
    if not command_value:
        return None
    candidate = Path(command_value).expanduser()
    if candidate.is_file():
        return candidate.resolve()
    located = shutil.which(command_value)
    return Path(located).resolve() if located else None


def subprocess_summary(command: list[str], timeout_seconds: int) -> tuple[int, str, str]:
    completed = subprocess.run(
        command,
        check=False,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout_seconds,
        shell=False,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    return (
        completed.returncode,
        completed.stdout[-MAX_DIAGNOSTIC_CHARS:],
        completed.stderr[-MAX_DIAGNOSTIC_CHARS:],
    )
