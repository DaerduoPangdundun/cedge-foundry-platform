from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any


CONNECTOR_ID = "platform.matlab"
SOURCE_TYPE_ID = "matlab-engine"
SOURCE_ID = "source-matlab-engine"
WORKSPACE_SYNC_ID = "sync-matlab-workspace-snapshot"
RESULTS_SYNC_ID = "sync-matlab-results-snapshot"


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


@dataclass(frozen=True)
class Field:
    name: str
    type: str
    origin: str
    linked: int
    source_field: str
    nullable: bool = False

    def to_json(self) -> dict[str, Any]:
        body: dict[str, Any] = {
            "name": self.name,
            "type": self.type,
            "origin": self.origin,
            "linked": self.linked,
            "sourceField": self.source_field,
        }
        if self.nullable:
            body["nullable"] = True
        return body


WORKSPACE_FIELDS = [
    Field("Name", "CHAR", "MATLAB workspace", 4, "name"),
    Field("Class", "CHAR", "MATLAB workspace", 3, "class"),
    Field("Size", "CHAR", "MATLAB workspace", 2, "size"),
    Field("Bytes", "DOUBLE", "MATLAB workspace", 2, "bytes"),
    Field("Scope", "CHAR", "MATLAB workspace", 1, "scope"),
]

VARIABLE_PREVIEW_FIELDS = [
    Field("Index", "CHAR", "MATLAB variable preview", 4, "index"),
    Field("Value", "CHAR", "MATLAB variable preview", 4, "value"),
    Field("Class", "CHAR", "MATLAB variable preview", 2, "class"),
    Field("Size", "CHAR", "MATLAB variable preview", 2, "size"),
]

SCRIPT_FIELDS = [
    Field("Script", "CHAR", "MATLAB script inventory", 4, "script"),
    Field("Kind", "CHAR", "MATLAB script inventory", 2, "kind"),
    Field("Path", "CHAR", "MATLAB script inventory", 2, "path"),
    Field("Entrypoint", "BOOLEAN", "MATLAB script inventory", 1, "entrypoint"),
]

RESULT_FIELDS = [
    Field("Result ID", "CHAR", "MATLAB results", 4, "resultId"),
    Field("Name", "CHAR", "MATLAB results", 3, "name"),
    Field("Kind", "CHAR", "MATLAB results", 2, "kind"),
    Field("Rows", "DOUBLE", "MATLAB results", 2, "rows"),
    Field("Generated At", "DATETIME", "MATLAB results", 1, "generatedAt"),
    Field("URI", "CHAR", "MATLAB results", 1, "uri"),
]

COMPUTATION_FIELDS = [
    Field("Calculation", "CHAR", "MATLAB controlled computations", 4, "calculation"),
    Field("Name", "CHAR", "MATLAB controlled computations", 3, "name"),
    Field("Input Contract", "CHAR", "MATLAB controlled computations", 3, "inputContract"),
    Field("Output Contract", "CHAR", "MATLAB controlled computations", 2, "outputContract"),
    Field("Result Object Ref", "CHAR", "MATLAB controlled computations", 1, "resultObjectRef"),
]


def manifest() -> dict[str, Any]:
    operations = [
        "testConnection",
        "discoverSources",
        "inspectSchema",
        "previewRecords",
        "planSync",
        "runSync",
        "writeBackRecords",
    ]
    return {
        "id": CONNECTOR_ID,
        "sourceTypeId": SOURCE_TYPE_ID,
        "name": "MATLAB Engine",
        "vendor": "MathWorks",
        "family": "Scientific computing",
        "protocol": "MATLAB Engine / Python bridge",
        "version": "0.1.0",
        "status": "experimental",
        "capabilities": [
            "test_connection",
            "discover_sources",
            "inspect_schema",
            "preview_records",
            "plan_sync",
            "run_sync",
            "governed_writeback",
            "controlled_computation",
            "artifact_export",
        ],
        "operations": operations,
        "auth": {
            "mode": "local_runtime",
            "secretRefRequired": False,
            "fields": [
                {
                    "name": "sessionName",
                    "label": "MATLAB session name",
                    "secret": False,
                    "required": False,
                    "description": "Optional MATLAB Engine shared session name.",
                }
            ],
        },
        "runtime": {
            "placement": "external_runtime",
            "adapterId": CONNECTOR_ID,
            "serviceName": "matlab-python-bridge",
            "notes": [
                "Python owns MATLAB Engine attachment and data conversion.",
                "Large results are exported as artifacts and referenced by URI.",
                "Dry-run workspace writes are always available; live writes and controlled computations require explicit bridge enablement.",
            ],
        },
        "tags": ["matlab", "python", "simulation", "scientific-computing"],
        "governance": {
            "dataClassification": ["engineering", "simulation", "scientific-computing"],
            "networkPolicy": "Run on an approved workstation or LAN service with MATLAB license access.",
            "writebackPolicy": "Dry-run MATLAB workspace writeback is available. Live writes and controlled computations require MATLAB_BRIDGE_ENABLE_LIVE_EXECUTION=true.",
            "auditEvents": [f"connector.{operation}" for operation in operations],
        },
    }


def connector_response(request: dict[str, Any], operation: str, ok: bool, **extra: Any) -> dict[str, Any]:
    return {
        "ok": ok,
        "kind": "data_connection_connector_response",
        "generatedAt": now_iso(),
        "connectorId": str(request.get("connectorId") or CONNECTOR_ID),
        "sourceTypeId": str(request.get("sourceTypeId") or SOURCE_TYPE_ID),
        "operation": operation,
        **extra,
    }
