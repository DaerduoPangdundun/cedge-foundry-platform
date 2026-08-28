from __future__ import annotations

import argparse
import json
import sys
from typing import Any
from urllib.request import Request, urlopen

from .protocol import CONNECTOR_ID, SOURCE_TYPE_ID, WORKSPACE_SYNC_ID


def run_smoke(base_url: str, variable_name: str = "controllerGain", limit: int = 5) -> dict[str, Any]:
    endpoint = base_url.rstrip("/")
    health = _get_json(f"{endpoint}/health")
    workspace = _dispatch_preview(endpoint, "workspace:", ["Name", "Class"], limit)
    variable = _dispatch_preview(endpoint, f"workspace:{variable_name}", ["Index", "Value"], limit)
    dry_run_sync = _dispatch_run_sync(endpoint)
    results = _dispatch_preview(endpoint, "results:", ["Name", "Rows", "URI"], limit)
    ok = (
        bool(health.get("ok"))
        and bool(workspace.get("ok"))
        and bool(variable.get("ok"))
        and bool(dry_run_sync.get("ok"))
        and bool(results.get("ok"))
    )
    return {
        "ok": ok,
        "baseUrl": endpoint,
        "engine": health.get("engine"),
        "healthStatus": health.get("status"),
        "workspace": {
            "rowCount": workspace.get("rowCount"),
            "sampleRows": workspace.get("rows", [])[: min(limit, 5)],
        },
        "variable": {
            "objectRef": f"workspace:{variable_name}",
            "rowCount": variable.get("rowCount"),
            "sampleRows": variable.get("rows", [])[: min(limit, 5)],
        },
        "dryRunSync": {
            "ok": dry_run_sync.get("ok"),
            "runCount": len(dry_run_sync.get("runs", [])),
            "firstRunStatus": (dry_run_sync.get("runs", [{}]) or [{}])[0].get("status"),
            "firstArtifact": (dry_run_sync.get("runs", [{}]) or [{}])[0].get("artifacts", [None])[0],
        },
        "results": {
            "ok": results.get("ok"),
            "rowCount": results.get("rowCount"),
            "fields": [field.get("name") for field in results.get("fields", [])],
            "sampleRows": results.get("rows", [])[: min(limit, 5)],
        },
        "diagnostics": [
            *health.get("diagnostics", []),
            *workspace.get("diagnostics", []),
            *variable.get("diagnostics", []),
            *dry_run_sync.get("diagnostics", []),
            *results.get("diagnostics", []),
        ],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Smoke-test the MATLAB Python bridge.")
    parser.add_argument("--url", default="http://127.0.0.1:8765", help="MATLAB bridge base URL.")
    parser.add_argument("--variable", default="controllerGain", help="Workspace variable to preview.")
    parser.add_argument("--limit", type=int, default=5, help="Preview row limit.")
    args = parser.parse_args()
    result = run_smoke(args.url, variable_name=args.variable, limit=args.limit)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    if not result["ok"]:
        sys.exit(1)


def _dispatch_preview(base_url: str, object_ref: str, field_names: list[str], limit: int) -> dict[str, Any]:
    return _post_json(f"{base_url}/dispatch", {
        "operation": "previewRecords",
        "connectorId": CONNECTOR_ID,
        "sourceTypeId": SOURCE_TYPE_ID,
        "objectRef": object_ref,
        "fieldNames": field_names,
        "limit": max(1, min(limit, 100)),
    })


def _dispatch_run_sync(base_url: str) -> dict[str, Any]:
    return _post_json(f"{base_url}/dispatch", {
        "operation": "runSync",
        "connectorId": CONNECTOR_ID,
        "sourceTypeId": SOURCE_TYPE_ID,
        "syncIds": [WORKSPACE_SYNC_ID],
        "dryRun": True,
    })


def _get_json(url: str) -> dict[str, Any]:
    with urlopen(url, timeout=10) as response:
        return json.loads(response.read().decode("utf-8"))


def _post_json(url: str, body: dict[str, Any]) -> dict[str, Any]:
    request = Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"content-type": "application/json"},
        method="POST",
    )
    with urlopen(request, timeout=10) as response:
        return json.loads(response.read().decode("utf-8"))


if __name__ == "__main__":
    main()
