from __future__ import annotations

import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import urlparse

from .protocol import CONNECTOR_ID, SOURCE_TYPE_ID, connector_response, manifest, now_iso
from .provider import BridgeConfig, MatlabBridgeProvider


class MatlabBridgeApp:
    def __init__(self, provider: MatlabBridgeProvider):
        self.provider = provider

    def health(self) -> dict[str, Any]:
        health = self.provider.health()
        return {
            "ok": health["status"] != "blocked",
            "kind": "connector_service_health",
            "generatedAt": now_iso(),
            "connectorId": CONNECTOR_ID,
            "sourceTypeId": SOURCE_TYPE_ID,
            "status": health["status"],
            "operations": manifest()["operations"],
            "gaps": [],
            "diagnostics": health["diagnostics"],
            "engine": health["engine"],
        }

    def manifest(self) -> dict[str, Any]:
        return {
            "ok": True,
            "kind": "connector_service_manifest",
            "generatedAt": now_iso(),
            "manifest": manifest(),
        }

    def dispatch(self, request: dict[str, Any]) -> dict[str, Any]:
        operation = str(request.get("operation") or "")
        if request.get("connectorId") not in (None, CONNECTOR_ID) or request.get("sourceTypeId") not in (None, SOURCE_TYPE_ID):
            return connector_response(
                request,
                operation or "testConnection",
                False,
                diagnostics=[{
                    "severity": "error",
                    "code": "matlab.request.mismatch",
                    "message": "Request does not target the MATLAB Python bridge.",
                }],
            )
        if operation == "testConnection":
            health = self.provider.health()
            return connector_response(
                request,
                "testConnection",
                health["status"] != "blocked",
                status=health["status"],
                summary=health["summary"],
                diagnostics=health["diagnostics"],
            )
        if operation == "discoverSources":
            return connector_response(
                request,
                "discoverSources",
                True,
                diagnostics=self.provider.health()["diagnostics"],
                sources=self.provider.discover_sources(
                    query=_optional_str(request.get("query")),
                    limit=_int_value(request.get("limit"), 50),
                ),
            )
        if operation == "inspectSchema":
            object_ref = str(request.get("objectRef") or "")
            fields = self.provider.schema(object_ref)
            return connector_response(
                request,
                "inspectSchema",
                bool(fields),
                diagnostics=[] if fields else [{
                    "severity": "error",
                    "code": "matlab.schema.not_found",
                    "message": f"No MATLAB schema is available for {object_ref}.",
                    "target": object_ref,
                }],
                schema=[field.to_json() for field in fields],
                rowCount=len(self.provider.rows_for_object_ref(object_ref)),
            )
        if operation == "previewRecords":
            object_ref = str(request.get("objectRef") or "")
            fields, rows, row_count = self.provider.preview(
                object_ref,
                field_names=_str_list(request.get("fieldNames")),
                limit=_int_value(request.get("limit"), self.provider.config.preview_limit),
            )
            return connector_response(
                request,
                "previewRecords",
                bool(fields),
                diagnostics=self.provider.health()["diagnostics"],
                fields=[field.to_json() for field in fields],
                rows=rows,
                rowCount=row_count,
                masked=True,
            )
        if operation == "planSync":
            plans = self.provider.plan_sync(
                object_refs=_str_list(request.get("objectRefs")),
                mode=_optional_str(request.get("mode")),
                target_folder=_optional_str(request.get("targetFolder")),
            )
            return connector_response(
                request,
                "planSync",
                bool(plans),
                diagnostics=[],
                plans=plans,
            )
        if operation == "runSync":
            ok, runs, diagnostics = self.provider.run_sync(
                sync_ids=_str_list(request.get("syncIds")),
                dry_run=bool(request.get("dryRun", True)),
            )
            return connector_response(
                request,
                "runSync",
                ok,
                diagnostics=diagnostics,
                runs=runs,
            )
        if operation == "writeBackRecords":
            ok, writes, diagnostics = self.provider.write_back_records(
                object_ref=str(request.get("objectRef") or ""),
                action=str(request.get("action") or "update"),
                records=_dict_list(request.get("records")),
                dry_run=bool(request.get("dryRun", True)),
            )
            return connector_response(
                request,
                "writeBackRecords",
                ok,
                diagnostics=diagnostics,
                action=str(request.get("action") or "update"),
                dryRun=bool(request.get("dryRun", True)),
                writes=writes,
            )
        return connector_response(
            request,
            operation or "testConnection",
            False,
            diagnostics=[{
                "severity": "error",
                "code": "matlab.operation.unsupported",
                "message": f"Unsupported MATLAB bridge operation: {operation}",
            }],
        )


class MatlabBridgeHandler(BaseHTTPRequestHandler):
    app: MatlabBridgeApp

    def do_GET(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        if path == "/health":
            self._json(self.app.health())
            return
        if path == "/manifest":
            self._json(self.app.manifest())
            return
        self._json({"ok": False, "error": "not_found"}, status=404)

    def do_POST(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        if path != "/dispatch":
            self._json({"ok": False, "error": "not_found"}, status=404)
            return
        try:
            length = int(self.headers.get("content-length") or "0")
            body = self.rfile.read(length).decode("utf-8") if length else "{}"
            request = json.loads(body)
            if not isinstance(request, dict):
                raise ValueError("request body must be an object")
            self._json(self.app.dispatch(request))
        except Exception as exc:
            self._json({
                "ok": False,
                "kind": "data_connection_connector_response",
                "generatedAt": now_iso(),
                "connectorId": CONNECTOR_ID,
                "sourceTypeId": SOURCE_TYPE_ID,
                "operation": "testConnection",
                "diagnostics": [{
                    "severity": "error",
                    "code": "matlab.bridge.bad_request",
                    "message": str(exc),
                }],
                "status": "blocked",
                "summary": "MATLAB bridge request could not be parsed.",
            }, status=400)

    def log_message(self, format: str, *args: Any) -> None:
        return

    def _json(self, body: dict[str, Any], status: int = 200) -> None:
        payload = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


def create_server(host: str, port: int, app: MatlabBridgeApp) -> ThreadingHTTPServer:
    class BoundHandler(MatlabBridgeHandler):
        pass

    BoundHandler.app = app
    return ThreadingHTTPServer((host, port), BoundHandler)


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the MATLAB Python bridge.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    app = MatlabBridgeApp(MatlabBridgeProvider(BridgeConfig.from_env()))
    server = create_server(args.host, args.port, app)
    print(f"MATLAB Python bridge listening on http://{args.host}:{server.server_port}", flush=True)
    server.serve_forever()


def _optional_str(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _int_value(value: Any, fallback: int) -> int:
    try:
        parsed = int(value)
        return parsed if parsed > 0 else fallback
    except (TypeError, ValueError):
        return fallback


def _str_list(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return [str(item) for item in value if str(item).strip()]


def _dict_list(value: Any) -> list[dict[str, Any]]:
    if not isinstance(value, list):
        return []
    return [item for item in value if isinstance(item, dict)]


if __name__ == "__main__":
    main()
