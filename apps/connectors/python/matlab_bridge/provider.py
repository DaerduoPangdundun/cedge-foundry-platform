from __future__ import annotations

import json
import os
import re
import sys
from dataclasses import dataclass
from importlib import import_module
from pathlib import Path
from typing import Any, Protocol

from .protocol import (
    RESULT_FIELDS,
    RESULTS_SYNC_ID,
    SCRIPT_FIELDS,
    COMPUTATION_FIELDS,
    VARIABLE_PREVIEW_FIELDS,
    WORKSPACE_FIELDS,
    WORKSPACE_SYNC_ID,
    Field,
    now_iso,
)

ENGINE_MODES = {"scaffold", "auto", "attach", "start"}
SUPPORTED_CALCULATIONS = {"matrix_svd_summary", "linear_system_solve"}
MATLAB_IDENTIFIER_RE = re.compile(r"^[A-Za-z]\w*$")
MATLAB_ENGINE_SUPPORTED_PYTHON = {(3, 9), (3, 10), (3, 11), (3, 12)}


@dataclass(frozen=True)
class BridgeConfig:
    session_name: str | None = None
    artifact_root: Path = Path(".matlab-bridge-artifacts")
    scripts_root: Path | None = None
    matlab_root: Path | None = None
    engine_python_path: Path | None = None
    startup_script: str | None = None
    engine_mode: str = "scaffold"
    assume_running: bool = False
    preview_limit: int = 25
    live_execution_enabled: bool = False

    @staticmethod
    def from_env(env: dict[str, str] | None = None) -> "BridgeConfig":
        values = env if env is not None else os.environ
        artifact_root = Path(values.get("MATLAB_BRIDGE_ARTIFACT_ROOT") or ".matlab-bridge-artifacts")
        scripts_root = values.get("MATLAB_BRIDGE_SCRIPTS_ROOT") or values.get("MATLAB_CONNECTOR_SCRIPTS_ROOT")
        matlab_root = (
            values.get("MATLAB_BRIDGE_MATLAB_ROOT")
            or values.get("MATLAB_CONNECTOR_MATLAB_ROOT")
            or values.get("MATLABROOT")
            or values.get("MATLAB_ROOT")
        )
        engine_python_path = (
            values.get("MATLAB_BRIDGE_ENGINE_PYTHONPATH")
            or values.get("MATLAB_CONNECTOR_ENGINE_PYTHONPATH")
        )
        return BridgeConfig(
            session_name=values.get("MATLAB_BRIDGE_SESSION") or values.get("MATLAB_CONNECTOR_SESSION"),
            artifact_root=artifact_root,
            scripts_root=Path(scripts_root) if scripts_root else None,
            matlab_root=Path(matlab_root) if matlab_root else None,
            engine_python_path=Path(engine_python_path) if engine_python_path else None,
            startup_script=_optional_text(values.get("MATLAB_BRIDGE_STARTUP_SCRIPT") or values.get("MATLAB_CONNECTOR_STARTUP_SCRIPT")),
            engine_mode=_engine_mode(values.get("MATLAB_BRIDGE_ENGINE_MODE") or values.get("MATLAB_CONNECTOR_ENGINE_MODE")),
            assume_running=_truthy(values.get("MATLAB_BRIDGE_ASSUME_RUNNING") or values.get("MATLAB_CONNECTOR_ASSUME_RUNNING")),
            preview_limit=_positive_int(values.get("MATLAB_BRIDGE_PREVIEW_LIMIT"), 25),
            live_execution_enabled=_truthy(values.get("MATLAB_BRIDGE_ENABLE_LIVE_EXECUTION")),
        )


class EngineClient(Protocol):
    def status(self) -> dict[str, Any]:
        ...

    def workspace_rows(self) -> list[dict[str, Any]]:
        ...

    def variable_preview_rows(self, variable_name: str, limit: int) -> list[dict[str, Any]]:
        ...

    def write_workspace_variable(self, variable_name: str, value: Any, limit: int) -> list[dict[str, Any]]:
        ...

    def compute_workspace_result(
        self,
        input_variable_name: str,
        result_variable_name: str,
        value: Any,
        calculation: str,
        limit: int,
    ) -> list[dict[str, Any]]:
        ...


class MatlabEngineAdapter:
    def __init__(self, config: BridgeConfig, engine_module: Any | None = None, engine: Any | None = None):
        self.config = config
        self._engine_module = engine_module
        self._engine = engine
        self._status: dict[str, Any] | None = None

    def status(self) -> dict[str, Any]:
        if self._status is None:
            self._status = self._probe()
        return self._status

    def workspace_rows(self) -> list[dict[str, Any]]:
        status = self.status()
        if not status.get("connected") or self._engine is None:
            return []
        raw = self._engine.eval("jsonencode(evalin('base','whos'))", nargout=1)
        decoded = json.loads(raw or "[]")
        entries = decoded if isinstance(decoded, list) else [decoded]
        return [_workspace_row_from_whos(entry) for entry in entries if isinstance(entry, dict)]

    def variable_preview_rows(self, variable_name: str, limit: int) -> list[dict[str, Any]]:
        status = self.status()
        if not status.get("connected") or self._engine is None or not _is_matlab_identifier(variable_name):
            return []
        expression = (
            "jsonencode(struct("
            f"'class', class(evalin('base','{variable_name}')), "
            f"'size', size(evalin('base','{variable_name}')), "
            f"'value', evalin('base','{variable_name}')))"
        )
        raw = self._engine.eval(expression, nargout=1)
        decoded = json.loads(raw or "{}")
        if not isinstance(decoded, dict):
            return []
        return _preview_rows_from_engine_value(decoded, limit)

    def write_workspace_variable(self, variable_name: str, value: Any, limit: int) -> list[dict[str, Any]]:
        status = self.status()
        if not status.get("connected") or self._engine is None or not _is_matlab_identifier(variable_name):
            return []
        json_value = json.dumps(value, ensure_ascii=False)
        escaped = json_value.replace("'", "''")
        self._engine.eval(f"assignin('base','{variable_name}',jsondecode('{escaped}'))", nargout=0)
        return self.variable_preview_rows(variable_name, limit)

    def compute_workspace_result(
        self,
        input_variable_name: str,
        result_variable_name: str,
        value: Any,
        calculation: str,
        limit: int,
    ) -> list[dict[str, Any]]:
        status = self.status()
        if (
            not status.get("connected")
            or self._engine is None
            or calculation not in SUPPORTED_CALCULATIONS
            or not _is_matlab_identifier(input_variable_name)
            or not _is_matlab_identifier(result_variable_name)
        ):
            return []
        self.write_workspace_variable(input_variable_name, value, limit)
        script = _controlled_calculation_script(input_variable_name, result_variable_name, calculation)
        escaped = script.replace("'", "''")
        self._engine.eval(f"evalin('base','{escaped}')", nargout=0)
        return self.variable_preview_rows(result_variable_name, limit)

    def _probe(self) -> dict[str, Any]:
        mode = _engine_mode(self.config.engine_mode)
        if self._engine is not None:
            self._run_startup_script()
            return {
                "available": True,
                "connected": True,
                "mode": mode,
                "session": self.config.session_name,
                "sessions": [self.config.session_name] if self.config.session_name else [],
                "message": "MATLAB Engine client was provided by the bridge host.",
            }
        try:
            self._prepare_engine_import_path()
            engine_module = self._engine_module or import_module("matlab.engine")
        except Exception as exc:  # pragma: no cover - host-dependent
            guidance = _engine_install_guidance(self.config, exc)
            return {
                "available": False,
                "connected": False,
                "mode": mode,
                "session": self.config.session_name,
                "sessions": [],
                "message": guidance["message"],
                "python": guidance["python"],
                "matlabRoot": guidance.get("matlabRoot"),
                "engineSetup": guidance.get("engineSetup"),
                "installCommand": guidance.get("installCommand"),
            }

        self._engine_module = engine_module
        sessions = self._find_sessions(engine_module)
        if mode == "scaffold":
            return {
                "available": True,
                "connected": False,
                "mode": mode,
                "session": self.config.session_name,
                "sessions": sessions,
                "message": "matlab.engine is importable; engine attachment is disabled by engine_mode=scaffold.",
            }
        try:
            self._engine = self._connect(engine_module, mode, sessions)
            self._run_startup_script()
            selected_session = self.config.session_name or (sessions[0] if sessions else None)
            return {
                "available": True,
                "connected": self._engine is not None,
                "mode": mode,
                "session": selected_session,
                "sessions": sessions,
                "message": "MATLAB Engine connection established." if self._engine is not None else "No shared MATLAB Engine session was found.",
            }
        except Exception as exc:  # pragma: no cover - host-dependent
            return {
                "available": True,
                "connected": False,
                "mode": mode,
                "session": self.config.session_name,
                "sessions": sessions,
                "message": f"MATLAB Engine connection failed: {exc}",
            }

    def _connect(self, engine_module: Any, mode: str, sessions: list[str]) -> Any | None:
        if mode == "start":
            return engine_module.start_matlab()
        if self.config.session_name:
            return engine_module.connect_matlab(self.config.session_name)
        if sessions:
            return engine_module.connect_matlab(sessions[0])
        return None

    def _find_sessions(self, engine_module: Any) -> list[str]:
        try:
            return [str(session) for session in engine_module.find_matlab()]
        except Exception:
            return []

    def _prepare_engine_import_path(self) -> None:
        if not self.config.engine_python_path:
            return
        path = str(self.config.engine_python_path)
        if path not in sys.path:
            sys.path.insert(0, path)

    def _run_startup_script(self) -> None:
        if self._engine is None or not self.config.startup_script:
            return
        self._engine.eval(self.config.startup_script, nargout=0)


class MatlabBridgeProvider:
    def __init__(self, config: BridgeConfig, engine_client: EngineClient | None = None):
        self.config = config
        self._engine_client = engine_client or MatlabEngineAdapter(config)
        self._engine_status = self._engine_client.status()

    def health(self) -> dict[str, Any]:
        status = "ready" if self._engine_status["available"] or self.config.assume_running else "partial"
        return {
            "status": status,
            "summary": (
                "MATLAB Engine for Python is importable."
                if self._engine_status["available"]
                else "MATLAB bridge is running in scaffold mode; matlab.engine is not importable yet."
            ),
            "diagnostics": self._diagnostics(),
            "engine": self._engine_status,
        }

    def discover_sources(self, query: str | None = None, limit: int = 50) -> list[dict[str, Any]]:
        workspace_rows = self.workspace_rows()
        sources = [
            {
                "objectRef": "workspace:",
                "name": "Workspace variables",
                "type": "matlab_workspace",
                "description": "Variables visible in the attached MATLAB session.",
                "childCount": len(workspace_rows),
                "metadata": {
                    "session": self.config.session_name or "default",
                    "provider": "python-bridge",
                },
            },
            {
                "objectRef": "scripts:",
                "name": "MATLAB scripts",
                "type": "matlab_scripts",
                "path": str(self.config.scripts_root or "not configured"),
                "description": "Script and function inventory under the configured MATLAB project path.",
                "childCount": len(self.script_rows()),
                "metadata": {
                    "root": str(self.config.scripts_root or "unset"),
                    "provider": "python-bridge",
                },
            },
            {
                "objectRef": "computations:",
                "name": "Controlled computations",
                "type": "matlab_computations",
                "description": "Whitelisted MATLAB calculations that can write bounded workspace results.",
                "childCount": len(self.computation_rows()),
                "metadata": {
                    "governance": "whitelisted",
                    "provider": "python-bridge",
                },
            },
            {
                "objectRef": "results:",
                "name": "Result artifacts",
                "type": "matlab_results",
                "description": "Exported MATLAB result tables and simulation outputs.",
                "childCount": len(self.result_rows()),
                "metadata": {
                    "artifactRoot": str(self.config.artifact_root),
                    "provider": "python-bridge",
                },
            },
        ]
        sources.extend(_workspace_variable_sources(workspace_rows, self.config.session_name))
        needle = (query or "").strip().lower()
        if needle:
            sources = [
                source for source in sources
                if any(needle in str(value).lower() for value in _flatten_values(source))
            ]
        return sources[: max(1, min(limit, 200))]

    def schema(self, object_ref: str) -> list[Field]:
        variable_name = _workspace_variable_name(object_ref)
        if variable_name:
            return VARIABLE_PREVIEW_FIELDS
        if object_ref.startswith("workspace:"):
            return WORKSPACE_FIELDS
        if object_ref.startswith("scripts:"):
            return SCRIPT_FIELDS
        if object_ref.startswith("computations:"):
            return COMPUTATION_FIELDS
        if object_ref.startswith("results:"):
            return RESULT_FIELDS
        return []

    def preview(self, object_ref: str, field_names: list[str] | None = None, limit: int | None = None) -> tuple[list[Field], list[list[str]], int]:
        fields = self._selected_fields(self.schema(object_ref), field_names)
        rows = self.rows_for_object_ref(object_ref)
        bounded_limit = max(1, min(limit or self.config.preview_limit, 100))
        rendered = [
            [str(row.get(field.source_field, "")) for field in fields]
            for row in rows[:bounded_limit]
        ]
        return fields, rendered, len(rows)

    def plan_sync(self, object_refs: list[str], mode: str | None = None, target_folder: str | None = None) -> list[dict[str, Any]]:
        requested = {ref.strip() for ref in object_refs if ref.strip()}
        plans = [
            {
                "syncId": "sync-matlab-workspace-snapshot",
                "sourceId": "source-matlab-engine",
                "name": "MATLAB workspace snapshot",
                "mode": mode or "manual",
                "target": target_folder or "MATLAB workspace variables",
                "objectRefs": ["workspace:"],
                "blockers": [],
            },
            {
                "syncId": "sync-matlab-results-snapshot",
                "sourceId": "source-matlab-engine",
                "name": "MATLAB result artifact snapshot",
                "mode": mode or "manual",
                "target": target_folder or "MATLAB result artifacts",
                "objectRefs": ["results:"],
                "blockers": [],
            },
        ]
        if not requested:
            return plans
        return [
            plan for plan in plans
            if plan["syncId"] in requested or any(ref in requested for ref in plan["objectRefs"])
        ]

    def run_sync(self, sync_ids: list[str], dry_run: bool = True) -> tuple[bool, list[dict[str, Any]], list[dict[str, Any]]]:
        requested = sync_ids or [WORKSPACE_SYNC_ID]
        known_sync_ids = {WORKSPACE_SYNC_ID, RESULTS_SYNC_ID}
        selected = [sync_id for sync_id in requested if sync_id in known_sync_ids]
        unknown = [sync_id for sync_id in requested if sync_id not in known_sync_ids]
        live_blocked = not dry_run and not self.config.live_execution_enabled
        runs = [
            self._sync_run(sync_id, dry_run=dry_run, blocked=live_blocked)
            for sync_id in selected
        ]
        diagnostics = self._diagnostics()
        diagnostics.extend({
            "severity": "warning",
            "code": "matlab.sync.unknown_sync_id",
            "message": f"Unknown MATLAB sync id was ignored: {sync_id}.",
            "target": sync_id,
        } for sync_id in unknown)
        if live_blocked:
            diagnostics.append({
                "severity": "warning",
                "code": "matlab.live_execution.disabled",
                "message": "Live MATLAB execution is disabled; use dryRun or enable governed execution explicitly.",
            })
        return bool(runs) and not live_blocked, runs, diagnostics

    def write_back_records(
        self,
        object_ref: str,
        action: str,
        records: list[dict[str, Any]],
        dry_run: bool = True,
    ) -> tuple[bool, list[dict[str, Any]], list[dict[str, Any]]]:
        writes = [
            self._write_back_record(object_ref, action, record, dry_run=dry_run)
            for record in records
            if isinstance(record, dict)
        ]
        return bool(writes) and all(write["status"] == "completed" for write in writes), writes, self._diagnostics()

    def export_result(self, name: str, rows: list[dict[str, Any]]) -> dict[str, Any]:
        self.config.artifact_root.mkdir(parents=True, exist_ok=True)
        safe_name = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in name).strip("_") or "matlab-result"
        path = self.config.artifact_root / f"{safe_name}-{now_iso().replace(':', '').replace('.', '')}.json"
        payload = {
            "kind": "matlab_bridge_artifact",
            "generatedAt": now_iso(),
            "name": name,
            "rows": rows,
        }
        path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        return {
            "artifactId": f"matlab:artifact:{path.stem}",
            "uri": str(path),
            "contentType": "application/json",
            "rowCount": len(rows),
            "generatedAt": payload["generatedAt"],
        }

    def _write_back_record(self, object_ref: str, action: str, record: dict[str, Any], dry_run: bool) -> dict[str, Any]:
        fields = record.get("fields") if isinstance(record.get("fields"), dict) else {}
        variable_name = _writeback_variable_name(object_ref, record)
        calculation = str(fields.get("calculation") or fields.get("compute") or "").strip()
        is_computation = calculation != ""
        result_variable_name = _writeback_result_variable_name(record, variable_name)
        value_present = "value" in fields
        blockers = []
        if not variable_name:
            blockers.append("MATLAB workspace writeback requires a valid variableName/name field, recordId, or workspace:<name> objectRef.")
        if is_computation and calculation not in SUPPORTED_CALCULATIONS:
            blockers.append(f"Unsupported MATLAB calculation: {calculation}.")
        if is_computation and not result_variable_name:
            blockers.append("MATLAB calculation writeback requires a valid resultVariableName/resultName field.")
        if not value_present:
            blockers.append("MATLAB workspace writeback requires a value field.")
        if not dry_run and not self.config.live_execution_enabled:
            blockers.append("MATLAB_BRIDGE_ENABLE_LIVE_EXECUTION=true is required for live MATLAB workspace writes.")
        if not dry_run and not self._engine_status.get("connected"):
            blockers.append("A connected MATLAB Engine session is required for live MATLAB workspace writes.")

        target_name = result_variable_name if is_computation else variable_name
        target = f"workspace:{target_name}" if target_name else object_ref
        if blockers:
            return _writeback_result(record, target, dry_run, "blocked", blockers[0], blockers)
        if dry_run:
            if is_computation:
                detail = f"Dry-run MATLAB {calculation} prepared from workspace:{variable_name} into {target}."
            else:
                detail = f"Dry-run MATLAB {action} prepared for {target}."
            return _writeback_result(record, target, True, "completed", detail, [])

        assert variable_name is not None
        if is_computation:
            assert result_variable_name is not None
            rows = self._engine_client.compute_workspace_result(
                variable_name,
                result_variable_name,
                fields.get("value"),
                calculation,
                self.config.preview_limit,
            )
            artifact = self.export_result(f"MATLAB computation {result_variable_name}", rows)
            detail = f"MATLAB {calculation} computed {target}; result artifact exported to {artifact['uri']}."
        else:
            rows = self._engine_client.write_workspace_variable(variable_name, fields.get("value"), self.config.preview_limit)
            artifact = self.export_result(f"MATLAB writeback {variable_name}", rows)
            detail = f"MATLAB {action} wrote {target}; result artifact exported to {artifact['uri']}."
        return _writeback_result(record, target, False, "completed", detail, [])

    def rows_for_object_ref(self, object_ref: str) -> list[dict[str, Any]]:
        variable_name = _workspace_variable_name(object_ref)
        if variable_name:
            return self.variable_preview_rows(variable_name)
        if object_ref.startswith("workspace:"):
            return self.workspace_rows()
        if object_ref.startswith("scripts:"):
            return self.script_rows()
        if object_ref.startswith("computations:"):
            return self.computation_rows()
        if object_ref.startswith("results:"):
            return self.result_rows()
        return []

    def workspace_rows(self) -> list[dict[str, Any]]:
        if self._engine_status.get("connected"):
            try:
                return self._engine_client.workspace_rows()
            except Exception:
                return []
        return _sample_workspace_rows()

    def variable_preview_rows(self, variable_name: str) -> list[dict[str, Any]]:
        if self._engine_status.get("connected"):
            try:
                return self._engine_client.variable_preview_rows(variable_name, self.config.preview_limit)
            except Exception:
                return []
        return _sample_variable_preview_rows(variable_name)

    def script_rows(self) -> list[dict[str, Any]]:
        if self.config.scripts_root and self.config.scripts_root.exists():
            scripts = sorted(self.config.scripts_root.glob("*.m"))
            return [
                {
                    "script": path.name,
                    "kind": "script",
                    "path": str(path),
                    "entrypoint": "false",
                }
                for path in scripts[:100]
            ]
        return [
            {"script": "prepare_simulation.m", "kind": "script", "path": "scripts/prepare_simulation.m", "entrypoint": "true"},
            {"script": "postprocess_results.m", "kind": "function", "path": "scripts/postprocess_results.m", "entrypoint": "false"},
        ]

    def computation_rows(self) -> list[dict[str, Any]]:
        return [
            {
                "calculation": "matrix_svd_summary",
                "name": "Matrix SVD summary",
                "inputContract": "value: numeric matrix",
                "outputContract": "inputSize, rank, trace, determinant, singularValues, eigenValues.real/eigenValues.imag",
                "resultObjectRef": "workspace:<resultVariableName>",
            },
            {
                "calculation": "linear_system_solve",
                "name": "Linear system solve",
                "inputContract": "value: { A: numeric matrix, b: numeric vector }",
                "outputContract": "inputSize, rank, conditionNumber, solution, residualNorm",
                "resultObjectRef": "workspace:<resultVariableName>",
            },
        ]

    def result_rows(self) -> list[dict[str, Any]]:
        if not self.config.artifact_root.exists():
            return []
        artifacts = sorted(
            self.config.artifact_root.glob("*.json"),
            key=lambda path: path.stat().st_mtime,
            reverse=True,
        )
        rows: list[dict[str, Any]] = []
        for path in artifacts[:100]:
            row = _result_row_from_artifact(path)
            if row:
                rows.append(row)
        return rows

    def _sync_run(self, sync_id: str, dry_run: bool, blocked: bool) -> dict[str, Any]:
        generated_at = now_iso()
        workspace = sync_id == WORKSPACE_SYNC_ID
        object_ref = "workspace:" if workspace else "results:"
        fields, rows, row_count = self.preview(object_ref, limit=self.config.preview_limit)
        artifact = {
            "artifactId": f"matlab:{sync_id}:{object_ref}:{generated_at}",
            "kind": "sample_table",
            "name": "MATLAB workspace variable sample" if workspace else "MATLAB result artifact sample",
            "entityRef": object_ref,
            "fields": [field.to_json() for field in fields],
            "rows": rows,
            "rowCount": row_count,
            "truncated": row_count > len(rows),
            "generatedAt": generated_at,
            "metadata": {"provider": "python-bridge"},
        }
        if not blocked:
            artifact.update(self.export_result(
                str(artifact["name"]),
                _rows_from_rendered_preview(fields, rows),
            ))
        return {
            "runId": f"matlab-python-{sync_id}-{generated_at}",
            "syncId": sync_id,
            "syncName": "MATLAB workspace snapshot" if workspace else "MATLAB result artifact snapshot",
            "sourceId": "source-matlab-engine",
            "sourceName": "MATLAB Python bridge",
            "status": "blocked" if blocked else "completed",
            "mode": "manual",
            "target": "MATLAB workspace variables" if workspace else "MATLAB result artifacts",
            "dryRun": dry_run,
            "rows": row_count,
            "startedAt": generated_at,
            "finishedAt": generated_at,
            "detail": "Dry-run MATLAB bridge sync produced a sample artifact." if not blocked else "Live MATLAB execution is disabled.",
            "blockers": ["Live MATLAB execution is disabled."] if blocked else [],
            "toolNames": ["matlab.engine", "matlab.workspace", "matlab.artifact"],
            "artifacts": [artifact],
        }

    def _selected_fields(self, fields: list[Field], requested: list[str] | None) -> list[Field]:
        names = {value.strip() for value in requested or [] if value.strip()}
        if not names:
            return fields
        return [
            field for field in fields
            if field.name in names or field.source_field in names
        ]

    def _diagnostics(self) -> list[dict[str, str]]:
        if self._engine_status.get("connected"):
            return [{"severity": "info", "code": "matlab.engine.connected", "message": self._engine_status["message"]}]
        if self._engine_status["available"]:
            return [{"severity": "info", "code": "matlab.engine.available", "message": self._engine_status["message"]}]
        if self.config.assume_running:
            return [{"severity": "info", "code": "matlab.runtime.assumed_running", "message": "MATLAB runtime is marked as running by configuration."}]
        return [{"severity": "warning", "code": "matlab.engine.unavailable", "message": self._engine_status["message"]}]


def _truthy(value: str | None) -> bool:
    return (value or "").strip().lower() in {"1", "true", "yes", "on"}


def _optional_text(value: str | None) -> str | None:
    text = (value or "").strip()
    return text or None


def _engine_mode(value: str | None) -> str:
    mode = (value or "scaffold").strip().lower()
    return mode if mode in ENGINE_MODES else "scaffold"


def _positive_int(value: str | None, fallback: int) -> int:
    try:
        parsed = int(value or "")
        return parsed if parsed > 0 else fallback
    except ValueError:
        return fallback


def _engine_install_guidance(config: BridgeConfig, exc: Exception) -> dict[str, Any]:
    python_version = f"{sys.version_info.major}.{sys.version_info.minor}"
    supported_python = (sys.version_info.major, sys.version_info.minor) in MATLAB_ENGINE_SUPPORTED_PYTHON
    matlab_root = config.matlab_root or _discover_matlab_root()
    engine_setup = _engine_setup_path(matlab_root)
    install_command = None
    if engine_setup:
        install_command = f'"{sys.executable}" -m pip install "{engine_setup}"'
    message_parts = [f"matlab.engine import failed: {exc}"]
    if not supported_python:
        message_parts.append(
            f"Python {python_version} is outside the MATLAB Engine supported range 3.9-3.12."
        )
    if engine_setup:
        message_parts.append(f"Install MATLAB Engine into this Python environment with: {install_command}")
    elif matlab_root:
        message_parts.append(f"MATLAB root was found at {matlab_root}, but extern/engines/python was not found.")
    else:
        message_parts.append("Set MATLAB_BRIDGE_MATLAB_ROOT or install MATLAB Engine for Python.")
    return {
        "message": " ".join(message_parts),
        "python": {
            "executable": sys.executable,
            "version": python_version,
            "supportedByMatlabEngine": supported_python,
            "supportedRange": "3.9-3.12",
        },
        **({"matlabRoot": str(matlab_root)} if matlab_root else {}),
        **({"engineSetup": str(engine_setup)} if engine_setup else {}),
        **({"installCommand": install_command} if install_command else {}),
    }


def _engine_setup_path(matlab_root: Path | None) -> Path | None:
    if not matlab_root:
        return None
    candidate = matlab_root / "extern" / "engines" / "python"
    return candidate if candidate.exists() else None


def _discover_matlab_root() -> Path | None:
    candidates: list[Path] = []
    for root in (Path("C:/Program Files/MATLAB"), Path("D:/Program Files/MATLAB")):
        if root.exists():
            candidates.extend(path for path in root.iterdir() if path.is_dir() and path.name.startswith("R"))
    if not candidates:
        return None
    return sorted(candidates, key=lambda path: path.name, reverse=True)[0]


def _flatten_values(value: Any) -> list[Any]:
    if isinstance(value, dict):
        output: list[Any] = []
        for item in value.values():
            output.extend(_flatten_values(item))
        return output
    if isinstance(value, list):
        output: list[Any] = []
        for item in value:
            output.extend(_flatten_values(item))
        return output
    return [value]


def _sample_workspace_rows() -> list[dict[str, Any]]:
    return [
        {"name": "simInput", "class": "Simulink.SimulationInput", "size": "1x1", "bytes": "1840", "scope": "base"},
        {"name": "timetableResults", "class": "timetable", "size": "240x6", "bytes": "11840", "scope": "base"},
        {"name": "controllerGain", "class": "double", "size": "1x3", "bytes": "24", "scope": "base"},
    ]


def _sample_variable_preview_rows(variable_name: str) -> list[dict[str, Any]]:
    samples = {
        "simInput": [
            {"index": "1", "value": "Simulink.SimulationInput object", "class": "Simulink.SimulationInput", "size": "1x1"},
        ],
        "timetableResults": [
            {"index": "1", "value": "time=0.00, output=0.00", "class": "timetable", "size": "240x6"},
            {"index": "2", "value": "time=0.05, output=0.12", "class": "timetable", "size": "240x6"},
            {"index": "3", "value": "time=0.10, output=0.24", "class": "timetable", "size": "240x6"},
        ],
        "controllerGain": [
            {"index": "1", "value": "1.25", "class": "double", "size": "1x3"},
            {"index": "2", "value": "0.80", "class": "double", "size": "1x3"},
            {"index": "3", "value": "0.05", "class": "double", "size": "1x3"},
        ],
    }
    return samples.get(variable_name, [{
        "index": "1",
        "value": f"Sample preview for {variable_name}",
        "class": "unknown",
        "size": "1x1",
    }])


def _workspace_variable_sources(rows: list[dict[str, Any]], session_name: str | None) -> list[dict[str, Any]]:
    return [
        {
            "objectRef": f"workspace:{row.get('name')}",
            "name": str(row.get("name") or ""),
            "type": "matlab_workspace_variable",
            "description": f"Preview MATLAB workspace variable {row.get('name')}.",
            "childCount": 0,
            "metadata": {
                "class": str(row.get("class") or ""),
                "size": str(row.get("size") or ""),
                "session": session_name or "default",
                "provider": "python-bridge",
            },
        }
        for row in rows
        if _is_matlab_identifier(str(row.get("name") or ""))
    ]


def _workspace_row_from_whos(entry: dict[str, Any]) -> dict[str, Any]:
    return {
        "name": str(entry.get("name") or ""),
        "class": str(entry.get("class") or ""),
        "size": _render_matlab_size(entry.get("size")),
        "bytes": str(entry.get("bytes") or "0"),
        "scope": "global" if entry.get("global") else "base",
    }


def _render_matlab_size(value: Any) -> str:
    if isinstance(value, list):
        return "x".join(str(int(part)) if isinstance(part, float) and part.is_integer() else str(part) for part in value)
    if isinstance(value, tuple):
        return "x".join(str(part) for part in value)
    return str(value or "")


def _workspace_variable_name(object_ref: str) -> str | None:
    if not object_ref.startswith("workspace:"):
        return None
    variable_name = object_ref.removeprefix("workspace:").strip()
    return variable_name if _is_matlab_identifier(variable_name) else None


def _writeback_variable_name(object_ref: str, record: dict[str, Any]) -> str | None:
    fields = record.get("fields") if isinstance(record.get("fields"), dict) else {}
    candidates = [
        record.get("recordId"),
        fields.get("variableName"),
        fields.get("name"),
        fields.get("target"),
        _workspace_variable_name(object_ref),
    ]
    for candidate in candidates:
        text = str(candidate or "").strip()
        if _is_matlab_identifier(text):
            return text
    return None


def _writeback_result_variable_name(record: dict[str, Any], fallback: str | None) -> str | None:
    fields = record.get("fields") if isinstance(record.get("fields"), dict) else {}
    candidates = [
        fields.get("resultVariableName"),
        fields.get("resultName"),
        fields.get("outputVariableName"),
        fallback,
    ]
    for candidate in candidates:
        text = str(candidate or "").strip()
        if _is_matlab_identifier(text):
            return text
    return None


def _controlled_calculation_script(input_variable_name: str, result_variable_name: str, calculation: str) -> str:
    if calculation == "linear_system_solve":
        return (
            f"foundryTmpA={input_variable_name}.A;"
            f"foundryTmpB={input_variable_name}.b(:);"
            "foundryTmpX=foundryTmpA\\foundryTmpB;"
            f"{result_variable_name}=struct("
            "'inputSize',size(foundryTmpA),"
            "'rank',rank(foundryTmpA),"
            "'conditionNumber',cond(foundryTmpA),"
            "'solution',foundryTmpX,"
            "'residualNorm',norm(foundryTmpA*foundryTmpX-foundryTmpB));"
            "clear foundryTmpA foundryTmpB foundryTmpX;"
        )
    return (
        f"foundryTmpEig=eig({input_variable_name});"
        f"{result_variable_name}=struct("
        f"'inputSize',size({input_variable_name}),"
        f"'rank',rank({input_variable_name}),"
        f"'trace',trace({input_variable_name}),"
        f"'determinant',det({input_variable_name}),"
        f"'singularValues',svd({input_variable_name}),"
        "'eigenValues',struct('real',real(foundryTmpEig),'imag',imag(foundryTmpEig)));"
        "clear foundryTmpEig;"
    )


def _writeback_result(
    record: dict[str, Any],
    object_ref: str,
    dry_run: bool,
    status: str,
    detail: str,
    blockers: list[str],
) -> dict[str, Any]:
    record_id = str(record.get("recordId") or "").strip()
    return {
        **({"recordId": record_id} if record_id else {}),
        "objectRef": object_ref,
        **({"expectedRevision": record.get("expectedRevision")} if record.get("expectedRevision") is not None else {}),
        "status": status,
        "dryRun": dry_run,
        "detail": detail,
        "blockers": blockers,
    }


def _is_matlab_identifier(value: str) -> bool:
    return bool(MATLAB_IDENTIFIER_RE.match(value))


def _preview_rows_from_engine_value(payload: dict[str, Any], limit: int) -> list[dict[str, Any]]:
    matlab_class = str(payload.get("class") or "")
    matlab_size = _render_matlab_size(payload.get("size"))
    rows = _flatten_preview_value(payload.get("value"))
    return [
        {
            "index": str(index + 1),
            "value": _render_preview_value(value),
            "class": matlab_class,
            "size": matlab_size,
        }
        for index, value in enumerate(rows[: max(1, min(limit, 100))])
    ]


def _flatten_preview_value(value: Any) -> list[Any]:
    if isinstance(value, list):
        flattened: list[Any] = []
        for item in value:
            if isinstance(item, list):
                flattened.extend(item)
            else:
                flattened.append(item)
        return flattened
    if isinstance(value, dict):
        return [value]
    return [value]


def _render_preview_value(value: Any) -> str:
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False, sort_keys=True)
    return str(value)


def _rows_from_rendered_preview(fields: list[Field], rows: list[list[str]]) -> list[dict[str, Any]]:
    return [
        {
            field.source_field: values[index] if index < len(values) else ""
            for index, field in enumerate(fields)
        }
        for values in rows
    ]


def _result_row_from_artifact(path: Path) -> dict[str, Any] | None:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if not isinstance(payload, dict) or payload.get("kind") != "matlab_bridge_artifact":
        return None
    rows = payload.get("rows")
    return {
        "resultId": f"matlab:artifact:{path.stem}",
        "name": str(payload.get("name") or path.stem),
        "kind": "artifact",
        "rows": str(len(rows) if isinstance(rows, list) else 0),
        "generatedAt": str(payload.get("generatedAt") or ""),
        "uri": str(path),
    }
