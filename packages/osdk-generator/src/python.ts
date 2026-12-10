import { createHash } from "node:crypto";
import type { OsdkResourceManifest } from "#shared/developer-applications";

export interface GeneratedPythonOsdkFile {
  path: string;
  content: Buffer;
}

export interface GeneratedPythonOsdkPackage {
  artifact: Buffer;
  artifactSha256: string;
  fileName: string;
  files: GeneratedPythonOsdkFile[];
  manifestSha256: string;
  packageName: string;
  packageVersion: string;
}

export function generatePythonOsdkPackage(manifest: OsdkResourceManifest): GeneratedPythonOsdkPackage {
  const distribution = pythonDistributionName(manifest.packageName);
  const moduleName = distribution;
  const distInfo = `${distribution}-${manifest.packageVersion}.dist-info`;
  const manifestSha256 = sha256(canonicalJson(manifest));
  const packageFiles: GeneratedPythonOsdkFile[] = [
    textFile(`${moduleName}/__init__.py`, generatedInit(manifest)),
    textFile(`${moduleName}/client.py`, generatedClient(manifest)),
    textFile(`${moduleName}/manifest.json`, `${canonicalJson(manifest)}\n`),
    textFile(`${moduleName}/resources.json`, `${canonicalJson({ applicationId: manifest.applicationId, projectId: manifest.projectId,
      manifestSha256, operationBindings: manifest.selection.operationBindings ?? [], objectTypes: manifest.objectTypes,
      interfaceTypes: manifest.interfaceTypes, links: manifest.links, actionTypes: manifest.actionTypes, logicFunctions: manifest.logicFunctions })}\n`),
    textFile(`${moduleName}/README.md`, operationDocumentation(manifest)),
    textFile(`${distInfo}/METADATA`, generatedMetadata(manifest, distribution)),
    textFile(`${distInfo}/WHEEL`, "Wheel-Version: 1.0\nGenerator: foundry-platform-osdk-generator\nRoot-Is-Purelib: true\nTag: py3-none-any\n"),
    textFile(`${distInfo}/top_level.txt`, `${moduleName}\n`)
  ].sort((left, right) => left.path.localeCompare(right.path));
  const recordPath = `${distInfo}/RECORD`;
  const record = packageFiles.map((file) =>
    `${file.path},sha256=${base64Url(createHash("sha256").update(file.content).digest())},${file.content.length}`
  ).concat(`${recordPath},,`).join("\n") + "\n";
  const files = [...packageFiles, textFile(recordPath, record)].sort((left, right) => left.path.localeCompare(right.path));
  const artifact = createStoredZip(files);
  return {
    artifact,
    artifactSha256: sha256(artifact),
    fileName: `${distribution}-${manifest.packageVersion}-py3-none-any.whl`,
    files,
    manifestSha256,
    packageName: distribution.replace(/_/g, "-"),
    packageVersion: manifest.packageVersion
  };
}

function generatedInit(manifest: OsdkResourceManifest): string {
  const className = pythonClassName(manifest.packageName);
  return `"""Generated OSDK for ${manifest.applicationId}."""\n` +
    `from .client import ${className}, FoundryApiError\n\n` +
    `APPLICATION_ID = ${pythonString(manifest.applicationId)}\n` +
    `PROJECT_ID = ${pythonString(manifest.projectId)}\n` +
    `SDK_VERSION = ${pythonString(manifest.packageVersion)}\n\n` +
    `__all__ = ["${className}", "FoundryApiError", "APPLICATION_ID", "PROJECT_ID", "SDK_VERSION"]\n`;
}

function generatedClient(manifest: OsdkResourceManifest): string {
  const className = pythonClassName(manifest.packageName);
  const objectEntries = manifest.objectTypes.map((resource) =>
    `            ${pythonString(pythonIdentifier(resource.id))}: _ObjectApi(self, ${pythonString(resource.id)})`
  ).join(",\n");
  const interfaceEntries = manifest.interfaceTypes.map((resource) =>
    `            ${pythonString(pythonIdentifier(resource.id))}: _InterfaceApi(self, ${JSON.stringify(resource.implementedBy)})`
  ).join(",\n");
  const actionEntries = manifest.actionTypes.map((resource) =>
    `            ${pythonString(pythonIdentifier(resource.id))}: _ActionApi(self, ${pythonString(resource.id)}, ${pythonString(documentationText(resource.title))})`
  ).join(",\n");
  const functionEntries = manifest.logicFunctions.map((resource) =>
    `            ${pythonString(pythonIdentifier(resource.id))}: _FunctionApi(self, ${pythonString(resource.id)})`
  ).join(",\n");
  const queryEntries = manifest.logicFunctions
    .filter((resource) =>
      Boolean(resource.apiName)
      && Boolean(resource.publication?.ontologySpaceId)
      && resource.publication?.surfaces.includes("api")
    )
    .map((resource) =>
      `            ${pythonString(pythonIdentifier(resource.apiName!))}: ${resource.streaming ? "_StreamingQueryApi" : "_QueryApi"}(self, ${pythonString(resource.publication!.ontologySpaceId)}, ${pythonString(resource.apiName!)})`
    ).join(",\n");
  return `# Generated from immutable OSDK manifest ${sha256(canonicalJson(manifest))}.\n` +
`from __future__ import annotations

import json
import re
from types import SimpleNamespace, MappingProxyType
from typing import Any, Callable, Iterator, Mapping
from urllib.error import HTTPError
from urllib.parse import quote, urlencode, urlparse
from urllib.request import Request, urlopen


class FoundryApiError(RuntimeError):
    def __init__(self, status: int, message: str, body: Any = None) -> None:
        super().__init__(f"Foundry API request failed ({status}): {message}")
        self.status = status
        self.body = body


TokenSource = str | Callable[[], str]


def _freeze_binding(value: Any) -> Any:
    if isinstance(value, dict):
        return MappingProxyType({key: _freeze_binding(item) for key, item in value.items()})
    if isinstance(value, list):
        return tuple(_freeze_binding(item) for item in value)
    return value


class _OperationApi:
    def __init__(self, client: "${className}", binding: dict[str, Any]) -> None:
        self._client = client
        self._binding = _freeze_binding(binding)

    @property
    def binding(self) -> Mapping[str, Any]:
        return self._binding

    def call(self, input: Mapping[str, Any] | None = None) -> dict[str, Any]:
        if input is not None and not isinstance(input, Mapping):
            raise TypeError("Operation input must be an object")
        args = dict(input or {})
        if any(key in args for key in ("projectId", "resourceId", "resourceType", "actor", "organizationId", "spaceId", "applicationBinding", "operationBinding")):
            raise ValueError("Operation scope cannot be overridden")
        target = self._binding["target"]
        if self._binding.get("authoritySnapshot"):
            if "requestPins" not in self._binding:
                raise ValueError("Explicit SDK request pins are required")
            for key, value in self._binding["requestPins"].items():
                if key in args and (type(args[key]) is not type(value) or args[key] != value):
                    raise ValueError("Operation request pin does not match its binding")
                args[key] = value
        elif target["kind"] == "data_connection_source":
            if "sourceId" in args and args["sourceId"] != target["sourceId"]:
                raise ValueError("Operation source does not match its binding")
            args["sourceId"] = target["sourceId"]
        publication = None if self._binding.get("authoritySnapshot") else self._binding.get("publication")
        if publication and publication.get("kind") == "workshop":
            for key in ("draftId", "version", "payloadSha256"):
                if key in args and args[key] != publication[key]:
                    raise ValueError("Workshop publication does not match its binding")
                args[key] = publication[key]
        elif publication:
            for key in ("expectedVersion", "expectedApplicationVersion"):
                if key in args and args[key] != publication["version"]:
                    raise ValueError("Operation publication version does not match its binding")
            if "expectedArtifactSha256" in args and args["expectedArtifactSha256"] != publication["artifactSha256"]:
                raise ValueError("Operation publication artifact does not match its binding")
        return self._client._request("POST", "/api/tools/run", {"name": self._binding["operation"]["apiName"], "input": args},
            self._scope())

    def read_result(self, result_id: str) -> dict[str, Any]:
        if not isinstance(result_id, str) or re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,511}", result_id) is None:
            raise ValueError("Invalid operation result ID")
        target = self._binding["target"]
        return self._client._request("GET", f"/api/tool-results/{quote(result_id, safe='')}", None,
            self._scope())

    def _scope(self) -> dict[str, Any]:
        target = self._binding["target"]
        scope = {"projectId": self._client.project_id}
        if target["kind"] in ("project_resource", "data_connection_source"):
            scope.update({"resourceId": target["resourceId"], "resourceType": target["resourceType"]})
        return scope


class _ObjectApi:
    def __init__(self, client: "${className}", object_type_id: str) -> None:
        self._client = client
        self.object_type_id = object_type_id

    def query(self, **request: Any) -> dict[str, Any]:
        body = {**request, "objectTypeId": self.object_type_id, "projectId": self._client.project_id, "scope": "project"}
        return self._client._request("POST", "/api/objects/query", body, {"projectId": self._client.project_id, "scope": "project"})

    def get(self, object_id: str, **scope: Any) -> dict[str, Any]:
        return self._client._request("GET", f"/api/objects/{quote(self.object_type_id, safe='')}/{quote(object_id, safe='')}", None, {"projectId": self._client.project_id, "scope": "project", **scope})


class _InterfaceApi:
    def __init__(self, client: "${className}", object_type_ids: list[str]) -> None:
        self._client = client
        self.object_type_ids = object_type_ids

    def query(self, **request: Any) -> dict[str, Any]:
        responses = [_ObjectApi(self._client, object_type_id).query(**request) for object_type_id in self.object_type_ids]
        records = [record for response in responses for record in response.get("records", [])]
        return {**(responses[0] if responses else {"ok": True, "kind": "object_query"}), "objectTypeId": None, "total": sum(response.get("total", 0) for response in responses), "records": records}


class _ActionApi:
    def __init__(self, client: "${className}", action_type_id: str, title: str) -> None:
        self._client = client
        self.action_type_id = action_type_id
        self.title = title

    def validate(self, parameters: Mapping[str, Any], **request: Any) -> dict[str, Any]:
        body = {**request, "actionTypeId": self.action_type_id, "parameters": dict(parameters)}
        return self._client._request("POST", f"/api/action-types/{quote(self.action_type_id, safe='')}/validate", body, {"projectId": self._client.project_id})

    def propose(self, parameters: Mapping[str, Any], question: str | None = None, **request: Any) -> dict[str, Any]:
        body = {**request, "question": question or f"Apply {self.title}", "projectId": self._client.project_id, "actionTypeId": self.action_type_id, "parameters": dict(parameters)}
        return self._client._request("POST", "/api/proposals", body, {"projectId": self._client.project_id})


class _FunctionApi:
    def __init__(self, client: "${className}", function_id: str) -> None:
        self._client = client
        self.function_id = function_id

    def run(self, input: Mapping[str, Any], **request: Any) -> dict[str, Any]:
        body = {**request, "functionId": self.function_id, "input": dict(input)}
        return self._client._request("POST", "/api/logic/runs", body, {"projectId": self._client.project_id})


class _QueryApi:
    def __init__(self, client: "${className}", ontology_space_id: str, api_name: str) -> None:
        self._client = client
        self.ontology_space_id = ontology_space_id
        self.api_name = api_name

    def execute(self, **parameters: Any) -> Any:
        response = self._client._request(
            "POST",
            f"/api/v2/ontologies/{quote(self.ontology_space_id, safe='')}/queries/{quote(self.api_name, safe='')}/execute",
            {"parameters": parameters},
            {"projectId": self._client.project_id},
        )
        return response.get("value")


class _StreamingQueryApi:
    def __init__(self, client: "${className}", ontology_space_id: str, api_name: str) -> None:
        self._client = client
        self.ontology_space_id = ontology_space_id
        self.api_name = api_name

    def stream(self, **parameters: Any) -> Iterator[Any]:
        return self._client._stream_query(self.ontology_space_id, self.api_name, parameters)


class ${className}:
    application_id = ${pythonString(manifest.applicationId)}
    project_id = ${pythonString(manifest.projectId)}
    sdk_version = ${pythonString(manifest.packageVersion)}

    def __init__(
        self,
        base_url: str,
        access_token: TokenSource | None = None,
        application_token: TokenSource | None = None,
        default_headers: Mapping[str, str] | None = None,
        timeout_seconds: float = 30.0,
    ) -> None:
        parsed_base_url = urlparse(base_url)
        if parsed_base_url.scheme not in {"http", "https"} or not parsed_base_url.netloc or parsed_base_url.username or parsed_base_url.password or parsed_base_url.query or parsed_base_url.fragment:
            raise ValueError("base_url must be an absolute HTTP(S) URL without credentials, query, or fragment")
        self.base_url = base_url.rstrip("/")
        self.access_token = access_token
        self.application_token = application_token
        self.default_headers = dict(default_headers or {})
        self.timeout_seconds = timeout_seconds
        self.operations = tuple(_OperationApi(self, binding) for binding in json.loads(${pythonString(canonicalJson(manifest.selection.operationBindings ?? []))}))
        self.objects = SimpleNamespace(**{
${objectEntries}
        })
        self.interfaces = SimpleNamespace(**{
${interfaceEntries}
        })
        self.actions = SimpleNamespace(**{
${actionEntries}
        })
        self.functions = SimpleNamespace(**{
${functionEntries}
        })
        self.queries = SimpleNamespace(**{
${queryEntries}
        })

    @staticmethod
    def _token(source: TokenSource | None) -> str | None:
        return source() if callable(source) else source

    def _request(self, method: str, path: str, body: Any = None, query: Mapping[str, Any] | None = None) -> dict[str, Any]:
        params = {key: value for key, value in (query or {}).items() if value is not None}
        url = f"{self.base_url}{path}" + (f"?{urlencode(params)}" if params else "")
        headers = {"Accept": "application/json", **self.default_headers}
        access_token = self._token(self.access_token)
        application_token = self._token(self.application_token)
        if access_token and "Authorization" not in headers:
            headers["Authorization"] = f"Bearer {access_token}"
        if application_token and "X-Foundry-Application-Token" not in headers:
            headers["X-Foundry-Application-Token"] = application_token
        data = None
        if body is not None:
            headers.setdefault("Content-Type", "application/json")
            data = json.dumps(body, separators=(",", ":")).encode("utf-8")
        request = Request(url, data=data, headers=headers, method=method)
        try:
            with urlopen(request, timeout=self.timeout_seconds) as response:
                payload = response.read()
                return json.loads(payload) if payload else {}
        except HTTPError as error:
            payload = error.read()
            try:
                parsed = json.loads(payload) if payload else None
            except json.JSONDecodeError:
                parsed = payload.decode("utf-8", errors="replace")
            message = parsed.get("error", error.reason) if isinstance(parsed, dict) else str(error.reason)
            raise FoundryApiError(error.code, str(message), parsed) from error

    def _stream_query(self, ontology_space_id: str, api_name: str, parameters: Mapping[str, Any]) -> Iterator[Any]:
        path = f"/api/v2/ontologies/{quote(ontology_space_id, safe='')}/queries/{quote(api_name, safe='')}/executeStreaming"
        url = f"{self.base_url}{path}?{urlencode({'projectId': self.project_id})}"
        headers = {"Accept": "text/event-stream", "Content-Type": "application/json", **self.default_headers}
        access_token = self._token(self.access_token)
        application_token = self._token(self.application_token)
        if access_token and "Authorization" not in headers:
            headers["Authorization"] = f"Bearer {access_token}"
        if application_token and "X-Foundry-Application-Token" not in headers:
            headers["X-Foundry-Application-Token"] = application_token
        request = Request(
            url,
            data=json.dumps({"parameters": dict(parameters)}, separators=(",", ":")).encode("utf-8"),
            headers=headers,
            method="POST",
        )
        completed = False
        try:
            with urlopen(request, timeout=self.timeout_seconds) as response:
                event = "message"
                data: list[str] = []
                for raw_line in response:
                    line = raw_line.decode("utf-8").rstrip("\\r\\n")
                    if line == "":
                        payload = json.loads("\\n".join(data)) if data else None
                        if event == "chunk" and isinstance(payload, dict):
                            yield payload.get("value")
                        elif event == "complete":
                            completed = True
                        elif event == "error":
                            message = payload.get("error", "Streaming Ontology query failed") if isinstance(payload, dict) else "Streaming Ontology query failed"
                            raise RuntimeError(str(message))
                        event = "message"
                        data = []
                    elif line.startswith("event:"):
                        event = line[6:].strip()
                    elif line.startswith("data:"):
                        data.append(line[5:].lstrip())
        except HTTPError as error:
            payload = error.read()
            try:
                parsed = json.loads(payload) if payload else None
            except json.JSONDecodeError:
                parsed = payload.decode("utf-8", errors="replace")
            message = parsed.get("error", error.reason) if isinstance(parsed, dict) else str(error.reason)
            raise FoundryApiError(error.code, str(message), parsed) from error
        if not completed:
            raise RuntimeError("Platform streaming Ontology query ended without completion evidence")
`;
}

function operationDocumentation(manifest: OsdkResourceManifest): string {
  return `# ${manifest.packageName} Python OSDK\n\nUse \`operation = client.operations[index]\`, then \`receipt = operation.call(input)\`. Call returns the public ToolRunResponse dictionary. When receipt.get("resultRetention") is "ephemeral", use receipt["result"] directly; there is no saved result or preview. Otherwise, when resultRef is present, read_result(receipt["resultRef"]["resultId"]) fetches the full ToolResultResponse dictionary under the same fixed scope and credentials. Each immutable binding retains the exact operation identity, target and optional publication. Multiple targets of the same API remain separate entries. Source IDs are fixed; supplied publication pins must match. The platform identity and application token are both required; the server performs final current ACL, manifest and publication authorization, including every result read.\n\n\`\`\`json\n${canonicalJson(manifest.selection.operationBindings ?? [])}\n\`\`\`\n`;
}

function generatedMetadata(manifest: OsdkResourceManifest, distribution: string): string {
  return `Metadata-Version: 2.1\n` +
    `Name: ${distribution.replace(/_/g, "-")}\n` +
    `Version: ${manifest.packageVersion}\n` +
    `Summary: Generated governed OSDK for ${manifest.applicationId}\n` +
    `Requires-Python: >=3.10\n` +
    `Provides-Extra: manifest-${sha256(canonicalJson(manifest)).slice(0, 12)}\n\n` +
    `This wheel exposes only the resources selected by developer application ${manifest.applicationId}.\n`;
}

function documentationText(value: unknown): string {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const localized = value as Record<string, unknown>;
  for (const key of ["default", "en", "zh", "zh-CN"]) {
    if (typeof localized[key] === "string" && localized[key]) return localized[key];
  }
  return "";
}

function pythonDistributionName(packageName: string): string {
  const normalized = packageName.replace(/^@/, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase();
  return normalized.startsWith("foundry_platform_") ? normalized : `foundry_platform_${normalized}`;
}

function pythonClassName(packageName: string): string {
  const words = packageName.replace(/^@[^/]+\//, "").split(/[^A-Za-z0-9]+/).filter(Boolean);
  const name = words.map((word) => `${word[0]?.toUpperCase() ?? ""}${word.slice(1)}`).join("") || "Application";
  return `${/^\d/.test(name) ? `Application${name}` : name}Client`;
}

function pythonIdentifier(value: string): string {
  const words = value.replace(/([a-z0-9])([A-Z])/g, "$1_$2").split(/[^A-Za-z0-9]+/).filter(Boolean);
  let identifier = words.join("_").toLowerCase() || "resource";
  if (/^\d/.test(identifier)) identifier = `resource_${identifier}`;
  if (PYTHON_RESERVED.has(identifier)) identifier = `${identifier}_resource`;
  return identifier;
}

const PYTHON_RESERVED = new Set([
  "and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del", "elif", "else",
  "except", "false", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "none",
  "nonlocal", "not", "or", "pass", "raise", "return", "true", "try", "while", "with", "yield"
]);

function pythonString(value: string): string {
  return JSON.stringify(value);
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalValue(value), null, 2);
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, entry]) => [key, canonicalValue(entry)]));
}

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function base64Url(value: Buffer): string {
  return value.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function textFile(path: string, content: string): GeneratedPythonOsdkFile {
  return { path, content: Buffer.from(content, "utf8") };
}

function createStoredZip(files: GeneratedPythonOsdkFile[]): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.path, "utf8");
    const checksum = crc32(file.content);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(33, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(file.content.length, 18);
    local.writeUInt32LE(file.content.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    localChunks.push(local, file.content);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(33, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(file.content.length, 20);
    central.writeUInt32LE(file.content.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centralChunks.push(central);
    offset += local.length + file.content.length;
  }
  const central = Buffer.concat(centralChunks);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localChunks, central, end]);
}

function crc32(content: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of content) {
    crc = CRC32_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const CRC32_TABLE = Array.from({ length: 256 }, (_, value) => {
  let entry = value;
  for (let bit = 0; bit < 8; bit += 1) entry = (entry & 1) ? 0xedb88320 ^ (entry >>> 1) : entry >>> 1;
  return entry >>> 0;
});
