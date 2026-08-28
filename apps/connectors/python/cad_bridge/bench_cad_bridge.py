"""Benchmark harness for the open-source CAD bridge.

Times full extraction over a corpus of real drawings and reports per-drawing
wall-clock, row throughput, and artifact volume so parser refactors can be
compared with evidence instead of intuition.

Usage (from this directory, with the project python runtime):

    python bench_cad_bridge.py --limit 8 --repeat 2

Optional flags: --source-root, --artifact-root, --dwgread-path,
--max-file-mb 25, --timeout-seconds 240, --json (machine-readable output).
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import statistics
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

import bridge

REPO_ROOT = Path(__file__).resolve().parents[4]
VENDORED_DWGREAD = (
    REPO_ROOT
    / ".codex-runtime"
    / "cad-takeoff"
    / "libredwg-0.14.8578-win64"
    / "dwgread.exe"
)


def discover_corpus(source_root: Path, limit: int, max_file_bytes: int) -> list[Path]:
    drawings: list[Path] = []
    for path in sorted(source_root.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in bridge.SUPPORTED_EXTENSIONS:
            continue
        size = path.stat().st_size
        if size <= 0 or size > max_file_bytes:
            continue
        drawings.append(path)
        if len(drawings) >= limit:
            break
    return drawings


def benchmark_drawing(
    source_root: Path,
    drawing: Path,
    artifact_root: Path,
    dwgread_path: str | None,
    timeout_seconds: int,
) -> dict[str, Any]:
    request: dict[str, Any] = {
        "operation": "extract",
        "sourceRoot": str(source_root),
        "artifactRoot": str(artifact_root),
        "file": drawing.relative_to(source_root).as_posix(),
        "timeoutSeconds": timeout_seconds,
    }
    if dwgread_path:
        request["dwgreadPath"] = dwgread_path
    started = time.perf_counter()
    try:
        result = bridge.dispatch(request)
    except Exception as exc:
        result = {"ok": False, "error": {"message": f"{type(exc).__name__}: {exc}"}}
    elapsed = time.perf_counter() - started
    if not result.get("ok"):
        return {
            "drawing": drawing.name,
            "format": drawing.suffix.lower().lstrip("."),
            "ok": False,
            "error": str(result.get("error") or {}),
            "seconds": round(elapsed, 3),
        }
    total_rows = sum(int(artifact.get("rowCount") or 0) for artifact in result["artifacts"])
    total_bytes = sum(int(artifact.get("byteSize") or 0) for artifact in result["artifacts"])
    return {
        "drawing": drawing.name,
        "format": drawing.suffix.lower().lstrip("."),
        "ok": True,
        "sourceBytes": drawing.stat().st_size,
        "seconds": round(elapsed, 3),
        "rows": total_rows,
        "rowsPerSecond": round(total_rows / elapsed, 1) if elapsed > 0 else None,
        "artifactBytes": total_bytes,
        "tables": len(result["artifacts"]),
        "diagnostics": len(result.get("diagnostics") or []),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Benchmark CAD bridge extraction throughput")
    configured_source_root = os.environ.get("CAD_CONNECTOR_SOURCE_ROOT")
    parser.add_argument("--source-root", type=Path, default=configured_source_root, required=not configured_source_root)
    parser.add_argument("--artifact-root", type=Path, default=None)
    parser.add_argument("--dwgread-path", type=str, default=None)
    parser.add_argument("--limit", type=int, default=8)
    parser.add_argument("--max-file-mb", type=float, default=25.0)
    parser.add_argument("--repeat", type=int, default=1)
    parser.add_argument("--timeout-seconds", type=int, default=240)
    parser.add_argument("--json", action="store_true", help="emit one JSON object per line")
    args = parser.parse_args()

    source_root = args.source_root.resolve()
    if not source_root.is_dir():
        parser.error(f"source root does not exist: {source_root}")
    dwgread_path = args.dwgread_path or (str(VENDORED_DWGREAD) if VENDORED_DWGREAD.is_file() else None)
    corpus = discover_corpus(source_root, max(1, args.limit), int(args.max_file_mb * 1024 * 1024))
    if not corpus:
        print(json.dumps({"ok": False, "error": f"no CAD drawings found under {source_root}"}))
        return 1

    owned_temporary = args.artifact_root is None
    artifact_root = (args.artifact_root or Path(tempfile.mkdtemp(prefix="cad-bench-"))).resolve()
    results: list[dict[str, Any]] = []
    try:
        for repeat in range(max(1, args.repeat)):
            for drawing in corpus:
                # Repeats after the first exercise the normalized-DXF cache path.
                outcome = benchmark_drawing(source_root, drawing, artifact_root, dwgread_path, args.timeout_seconds)
                record: dict[str, Any] = {"drawing": drawing.name, "repeat": repeat + 1, **outcome}
                results.append(record)
                if args.json:
                    continue
                status = "ok" if record["ok"] else f"failed: {record.get('error')}"
                suffix = f" rows={record['rows']} rows/s={record['rowsPerSecond']}" if record["ok"] else ""
                print(f"[{repeat + 1}] {record['drawing']}: {status} in {record['seconds']}s{suffix}")
    finally:
        if owned_temporary and not args.json:
            shutil.rmtree(artifact_root, ignore_errors=True)

    ok_seconds = [float(record["seconds"]) for record in results if record["ok"]]
    summary = {
        "drawings": len(corpus),
        "repeats": max(1, args.repeat),
        "runsOk": len(ok_seconds),
        "runsFailed": len(results) - len(ok_seconds),
        "medianSeconds": round(statistics.median(ok_seconds), 3) if ok_seconds else None,
        "totalRows": sum(int(record.get("rows") or 0) for record in results),
        "bridgeVersion": bridge.BRIDGE_VERSION,
    }
    if args.json:
        for record in results:
            print(json.dumps(record, ensure_ascii=False))
        print(json.dumps(summary, ensure_ascii=False))
    else:
        print(f"\nsummary: {json.dumps(summary, ensure_ascii=False)}")
    return 0 if all(bool(record["ok"]) for record in results) else 2


if __name__ == "__main__":
    raise SystemExit(main())
