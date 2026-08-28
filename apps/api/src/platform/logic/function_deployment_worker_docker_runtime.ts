import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import type { CodeBuildExecutionResponse } from "#shared/code";
import type { LogicDeployedArtifactExecutionRequest } from "./platform_logic_isolated_execution.js";
import type {
  FunctionDeploymentReplica,
  FunctionDeploymentReplicaRuntime,
  FunctionDeploymentReplicaSpec
} from "./function_deployment_worker_fleet.js";

const CONTAINER_WORKSPACE = "/workspace";
const CONTAINER_RUNTIME = "/foundry-runtime";
const MAX_COMMAND_OUTPUT_BYTES = 1024 * 1024;
const MAX_EXECUTION_RESPONSE_BYTES = 4 * 1024 * 1024;

const NODE_SERVER = String.raw`
"use strict";
const http = require("node:http");
const path = require("node:path");
const { once } = require("node:events");
const workspace = path.resolve(process.env.FOUNDRY_FUNCTION_WORKSPACE);
const allowed = new Set(JSON.parse(process.env.FOUNDRY_FUNCTION_ENTRYPOINTS));
const functions = new Map();
const resolveFunction = (entrypoint, functionName) => {
  if (!allowed.has(entrypoint)) throw new Error("Entrypoint is not part of the deployed artifact.");
  const key = entrypoint + "#" + (functionName || "default");
  if (functions.has(key)) return functions.get(key);
  const target = path.resolve(workspace, entrypoint);
  if (!target.startsWith(workspace + path.sep)) throw new Error("Entrypoint escaped the artifact workspace.");
  const exported = require(target);
  let fn;
  if (functionName && functionName !== "default" && functionName.includes(".")) {
    const [className, methodName] = functionName.split(".", 2);
    const Type = exported[className];
    if (typeof Type !== "function") throw new Error("Configured Function class export was not found.");
    const instance = new Type();
    fn = instance[methodName];
    if (typeof fn === "function") fn = fn.bind(instance);
  } else if (functionName && functionName !== "default") {
    fn = exported[functionName];
    if (typeof fn !== "function" && exported.default && exported.default.name === functionName) fn = exported.default;
  } else {
    fn = typeof exported === "function" ? exported : exported.main || exported.default;
  }
  if (typeof fn !== "function") throw new Error("Configured Function export was not found.");
  functions.set(key, fn);
  return fn;
};
let tail = Promise.resolve();
const json = (res, status, body) => {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {"content-type":"application/json","content-length":String(data.length)});
  res.end(data);
};
const streamEvent = async (res, event) => {
  if (!res.write(JSON.stringify(event) + "\n")) await once(res, "drain");
};
const platformClient = configuration => {
  if (!configuration) return undefined;
  const base = new URL(configuration.baseUrl);
  const request = async (path, init = {}) => {
    const target = new URL(path, base);
    if (target.origin !== base.origin || !target.pathname.startsWith("/api/v1/")) {
      throw new Error("Platform SDK request must target the configured platform API.");
    }
    const headers = new Headers(init.headers || {});
    headers.set("authorization", "Bearer " + configuration.accessToken);
    headers.set("accept", headers.get("accept") || "application/json");
    const response = await fetch(target, {...init, headers, redirect:"error"});
    const contentType = response.headers.get("content-type") || "";
    const value = contentType.includes("application/json")
      ? await response.json()
      : await response.text();
    if (!response.ok) {
      const detail = value && typeof value === "object" && typeof value.error === "string"
        ? value.error : "HTTP " + response.status;
      throw new Error("Platform SDK request failed: " + detail);
    }
    return value;
  };
  return Object.freeze({
    baseUrl: base.origin,
    scopes: Object.freeze([...configuration.scopes]),
    request,
    executeOntologyQuery: ({ontologySpaceId, apiName, parameters, projectId}) =>
      request("/api/v1/v2/ontologies/" + encodeURIComponent(ontologySpaceId)
        + "/queries/" + encodeURIComponent(apiName) + "/execute"
        + (projectId ? "?projectId=" + encodeURIComponent(projectId) : ""), {
          method:"POST",
          headers:{"content-type":"application/json"},
          body:JSON.stringify({parameters})
        })
  });
};
const runtimeBroker = configuration => {
  if (!configuration) return undefined;
  const base = new URL(configuration.baseUrl);
  return async (kind, values) => {
    const target = new URL("/api/v1/logic/runtime-broker", base);
    const response = await fetch(target, {
      method:"POST",
      headers:{
        "authorization":"Bearer " + configuration.accessToken,
        "content-type":"application/json",
        "accept":"application/json"
      },
      body:JSON.stringify({
        functionId:configuration.functionId,
        buildId:configuration.buildId,
        artifactSha256:configuration.artifactSha256,
        kind,
        ...values
      }),
      redirect:"error"
    });
    const value = await response.json();
    if (!response.ok || value.ok !== true) {
      throw new Error(value && typeof value.error === "string"
        ? value.error : "Function runtime broker HTTP " + response.status);
    }
    return value.value;
  };
};
const server = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") return json(res, 200, {ok:true});
  if (req.method !== "POST" || req.url !== "/execute") return json(res, 404, {ok:false,error:"not found"});
  let raw = "";
  req.setEncoding("utf8");
  req.on("data", chunk => {
    raw += chunk;
    if (Buffer.byteLength(raw) > 4 * 1024 * 1024) req.destroy();
  });
  req.on("end", () => {
    const run = async () => {
      const logs = [];
      const render = values => values.map(value => typeof value === "string" ? value : JSON.stringify(value)).join(" ");
      const original = {log:console.log,info:console.info,warn:console.warn,error:console.error};
      const brokerNames = [
        "__foundryWebhookCall",
        "__foundrySourceFetch",
        "__foundryModelCall",
        "__foundryObjectAggregate",
        "__foundryObjectQuery",
        "__foundryObjectTraverse"
      ];
      const originalBrokers = Object.fromEntries(brokerNames.map(name => [name, globalThis[name]]));
      console.log = (...values) => logs.push(render(values));
      console.info = (...values) => logs.push(render(values));
      console.warn = (...values) => logs.push(render(values));
      console.error = (...values) => logs.push(render(values));
      try {
        const payload = JSON.parse(raw);
        const fn = resolveFunction(payload.entrypoint, payload.functionName);
        const client = platformClient(payload.platformClient);
        const broker = runtimeBroker(payload.brokerClient);
        if (broker) {
          globalThis.__foundryWebhookCall = (webhookId, input) =>
            broker("webhook", {webhookId,input});
          globalThis.__foundrySourceFetch = (sourceId, url, init = {}) =>
            broker("sourceHttp", {
              sourceId,
              request:{
                url:String(url),
                method:init.method,
                headers:Object.fromEntries(new Headers(init.headers || {}).entries()),
                body:init.body
              }
            });
          globalThis.__foundryModelCall = (modelId, operation, request) =>
            broker("model", {modelId,operation,request});
          globalThis.__foundryObjectAggregate = (objectTypeId, aggregation) =>
            broker("objectAggregate", {objectTypeId,aggregation});
          globalThis.__foundryObjectQuery = (objectTypeId, request) =>
            broker("objectQuery", {objectTypeId,request});
          globalThis.__foundryObjectTraverse = (objectTypeId, objectId, linkTypeId, direction, limit = 100) =>
            broker("objectTraverse", {objectTypeId,objectId,linkTypeId,direction,limit});
        }
        const output = client
          ? fn(client, ...(Array.isArray(payload.arguments) ? payload.arguments : []))
          : Array.isArray(payload.arguments)
            ? fn(...payload.arguments)
            : fn(payload.input);
        if (payload.streaming) {
          if (!output || typeof output[Symbol.asyncIterator] !== "function") {
            throw new Error("Streaming TypeScript v2 Function must return an AsyncIterable.");
          }
          res.writeHead(200, {"content-type":"application/x-ndjson","cache-control":"no-store"});
          let index = 0;
          for await (const value of output) {
            await streamEvent(res, {type:"chunk",index,value});
            index += 1;
          }
          await streamEvent(res, {type:"result",ok:true,logs});
          res.end();
        } else {
          json(res, 200, {ok:true,output:await output,logs});
        }
      } catch (error) {
        const failure = {ok:false,error:error instanceof Error ? error.message : String(error),logs};
        if (res.headersSent) {
          await streamEvent(res, {type:"result",...failure});
          res.end();
        } else {
          json(res, 200, failure);
        }
      } finally {
        Object.assign(console, original);
        for (const name of brokerNames) {
          if (originalBrokers[name] === undefined) delete globalThis[name];
          else globalThis[name] = originalBrokers[name];
        }
      }
    };
    tail = tail.then(run, run);
  });
});
server.listen(8080, "0.0.0.0");`;

const PYTHON_SERVER = String.raw`
import contextlib
import asyncio
import dataclasses
import importlib.util
import inspect
import io
import json
import os
import pathlib
import sys
import builtins
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer

workspace = pathlib.Path(os.environ["FOUNDRY_FUNCTION_WORKSPACE"]).resolve()
sys.path.insert(0, str(workspace))
allowed = set(json.loads(os.environ["FOUNDRY_FUNCTION_ENTRYPOINTS"]))
functions = {}

def hydrate_value(annotation, value):
    if annotation is inspect.Parameter.empty:
        return value
    if isinstance(value, dict) and hasattr(annotation, "object_type_id"):
        properties = dict(value.get("properties") or value)
        properties["object_id"] = value.get("objectId", value.get("$primaryKey", value.get("id")))
        return annotation(**properties)
    if isinstance(value, list) and hasattr(annotation, "__mro__") and any(base.__name__ == "_ObjectSet" for base in annotation.__mro__):
        object_name = annotation.__name__.removesuffix("ObjectSet")
        from ontology_sdk.ontology.objects import object_type
        item_type = object_type(object_name)
        return annotation([hydrate_value(item_type, item) for item in value])
    return value

def hydrate_arguments(fn, values):
    parameters = list(inspect.signature(fn).parameters.values())
    return [hydrate_value(parameters[index].annotation, value) if index < len(parameters) else value for index, value in enumerate(values)]

def json_value(value):
    if dataclasses.is_dataclass(value):
        return json_value(dataclasses.asdict(value))
    if hasattr(value, "object_type_id") and hasattr(value, "object_id"):
        result = {"$objectType": value.object_type_id, "$primaryKey": value.object_id}
        result.update({name: json_value(item) for name, item in vars(value).items() if name != "object_id" and not name.startswith("_")})
        return result
    if value.__class__.__name__.endswith("ObjectSet") and hasattr(value, "__iter__"):
        return [json_value(item) for item in value]
    if isinstance(value, dict):
        return {
            (key.object_id if hasattr(key, "object_id") else str(key)): json_value(item)
            for key, item in value.items()
        }
    if isinstance(value, (list, tuple)):
        return [json_value(item) for item in value]
    return value

def resolve_function(entrypoint, function_name):
    if entrypoint not in allowed:
        raise RuntimeError("Entrypoint is not part of the deployed artifact.")
    key = entrypoint + "#" + (function_name or "main")
    if key in functions:
        return functions[key]
    target = (workspace / entrypoint).resolve()
    if workspace not in target.parents:
        raise RuntimeError("Entrypoint escaped the artifact workspace.")
    spec = importlib.util.spec_from_file_location("foundry_deployed_function_" + str(len(functions)), target)
    if spec is None or spec.loader is None:
        raise RuntimeError("Entrypoint could not be loaded.")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    fn = getattr(module, function_name or "main", None)
    if not callable(fn):
        raise RuntimeError("Configured Function export was not found.")
    functions[key] = fn
    return fn

def runtime_broker(configuration):
    if not configuration:
        return None
    def call(kind, values):
        payload = {
            "functionId": configuration["functionId"],
            "buildId": configuration["buildId"],
            "artifactSha256": configuration["artifactSha256"],
            "kind": kind,
            **values
        }
        if kind == "model" and "modelRequest" in payload:
            payload["request"] = payload.pop("modelRequest")
        target = configuration["baseUrl"].rstrip("/") + "/api/v1/logic/runtime-broker"
        request = urllib.request.Request(
            target,
            data=json.dumps(payload, separators=(",", ":")).encode("utf-8"),
            headers={
                "authorization": "Bearer " + configuration["accessToken"],
                "content-type": "application/json",
                "accept": "application/json"
            },
            method="POST"
        )
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                result = json.loads(response.read(4 * 1024 * 1024))
        except urllib.error.HTTPError as error:
            try:
                failure = json.loads(error.read(1024 * 1024))
                detail = failure.get("error")
            except Exception:
                detail = None
            raise RuntimeError(detail or "Function runtime broker HTTP " + str(error.code))
        if result.get("ok") is not True:
            raise RuntimeError(result.get("error") or "Function runtime broker failed")
        return result.get("value")
    return call

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass
    def send_json(self, status, payload):
        body = json.dumps(json_value(payload), separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def do_GET(self):
        self.send_json(200, {"ok": True}) if self.path == "/health" else self.send_json(404, {"ok": False, "error": "not found"})
    def do_POST(self):
        if self.path != "/execute":
            return self.send_json(404, {"ok": False, "error": "not found"})
        length = int(self.headers.get("content-length", "0"))
        if length <= 0 or length > 4 * 1024 * 1024:
            return self.send_json(413, {"ok": False, "error": "request too large"})
        logs = io.StringIO()
        streaming_started = False
        try:
            payload = json.loads(self.rfile.read(length))
            fn = resolve_function(payload.get("entrypoint"), payload.get("functionName"))
            platform_client = payload.get("platformClient")
            broker = runtime_broker(payload.get("brokerClient"))
            previous_broker = getattr(builtins, "_foundry_broker_call", None)
            if broker:
                builtins._foundry_broker_call = broker
            previous_platform_env = {
                "FOUNDRY_HOSTNAME": os.environ.get("FOUNDRY_HOSTNAME"),
                "FOUNDRY_TOKEN": os.environ.get("FOUNDRY_TOKEN")
            }
            if platform_client:
                os.environ["FOUNDRY_HOSTNAME"] = platform_client["baseUrl"]
                os.environ["FOUNDRY_TOKEN"] = platform_client["accessToken"]
            with contextlib.redirect_stdout(logs), contextlib.redirect_stderr(logs):
                output = fn(*hydrate_arguments(fn, payload["arguments"])) if isinstance(payload.get("arguments"), list) else fn(payload.get("input"))
                if payload.get("streaming") is True:
                    self.send_response(200)
                    self.send_header("content-type", "application/x-ndjson")
                    self.send_header("cache-control", "no-store")
                    self.end_headers()
                    streaming_started = True
                    def emit(event):
                        self.wfile.write((json.dumps(event, separators=(",", ":")) + "\n").encode("utf-8"))
                        self.wfile.flush()
                    if inspect.isasyncgen(output):
                        async def consume():
                            index = 0
                            async for value in output:
                                emit({"type": "chunk", "index": index, "value": json_value(value)})
                                index += 1
                        asyncio.run(consume())
                    elif inspect.isgenerator(output):
                        for index, value in enumerate(output):
                            emit({"type": "chunk", "index": index, "value": json_value(value)})
                    else:
                        raise RuntimeError("Streaming Python Function must yield an Iterable.")
                    emit({"type": "result", "ok": True, "logs": logs.getvalue().splitlines()})
                else:
                    self.send_json(200, {"ok": True, "output": output, "logs": logs.getvalue().splitlines()})
        except Exception as exc:
            failure = {"ok": False, "error": str(exc), "logs": logs.getvalue().splitlines()}
            if streaming_started:
                self.wfile.write((json.dumps(dict({"type": "result"}, **failure), separators=(",", ":")) + "\n").encode("utf-8"))
                self.wfile.flush()
            else:
                self.send_json(200, failure)
        finally:
            if "previous_broker" in locals():
                if previous_broker is None:
                    try:
                        delattr(builtins, "_foundry_broker_call")
                    except AttributeError:
                        pass
                else:
                    builtins._foundry_broker_call = previous_broker
            if "previous_platform_env" in locals():
                for name, value in previous_platform_env.items():
                    if value is None:
                        os.environ.pop(name, None)
                    else:
                        os.environ[name] = value

HTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
`;

export interface DockerFunctionDeploymentReplicaRuntimeOptions {
  command?: string;
  nodeImage?: string;
  pythonImage?: string;
  startupTimeoutMs?: number;
  workRoot?: string;
  volumesFrom?: string;
}

export function createDockerFunctionDeploymentReplicaRuntime(
  options: DockerFunctionDeploymentReplicaRuntimeOptions = {}
): FunctionDeploymentReplicaRuntime {
  const command = options.command?.trim() || process.env.FOUNDRY_FUNCTIONS_CONTAINER_COMMAND?.trim() || "docker";
  const nodeImage = options.nodeImage?.trim() || process.env.FOUNDRY_FUNCTIONS_NODE_IMAGE?.trim();
  const pythonImage = options.pythonImage?.trim() || process.env.FOUNDRY_FUNCTIONS_PYTHON_IMAGE?.trim();
  const startupTimeoutMs = boundedTimeout(options.startupTimeoutMs ?? 30_000);
  const workRoot = resolve(options.workRoot?.trim() || process.env.FOUNDRY_FUNCTIONS_DEPLOYMENT_WORK_ROOT?.trim() || tmpdir());
  const volumesFrom = options.volumesFrom?.trim() || process.env.FOUNDRY_FUNCTIONS_DEPLOYMENT_VOLUMES_FROM?.trim();
  return {
    async start(spec) {
      const runtime = spec.runtimeKind === "python" ? "python" : "node";
      const image = runtime === "python" ? pythonImage : nodeImage;
      if (!image || !/@sha256:[a-f0-9]{64}$/i.test(image)) {
        throw new Error(`Functions ${runtime} deployment image must be configured and pinned by sha256 digest`);
      }
      return startDockerReplica(command, image, runtime, spec, startupTimeoutMs, workRoot, volumesFrom);
    }
  };
}

async function startDockerReplica(
  command: string,
  image: string,
  runtime: "node" | "python",
  spec: FunctionDeploymentReplicaSpec,
  startupTimeoutMs: number,
  workRoot: string,
  volumesFrom?: string
): Promise<FunctionDeploymentReplica> {
  await mkdir(workRoot, { recursive: true });
  const runtimeRoot = await mkdtemp(join(workRoot, "foundry-function-replica-"));
  const runnerName = runtime === "python" ? "server.py" : "server.cjs";
  const envPath = join(runtimeRoot, "runtime.env");
  const runnerPath = join(runtimeRoot, runnerName);
  const containerName = `foundry-deployed-function-${randomUUID()}`;
  try {
    const containerWorkspace = volumesFrom ? spec.workspace : CONTAINER_WORKSPACE;
    const containerRuntime = volumesFrom ? runtimeRoot : CONTAINER_RUNTIME;
    await writeFile(runnerPath, runtime === "python" ? PYTHON_SERVER : NODE_SERVER, { encoding: "utf8", flag: "wx" });
    await writeFile(envPath, dockerEnvFile({
      ...spec.environment,
      FOUNDRY_FUNCTION_ENTRYPOINTS: JSON.stringify(spec.entrypoints),
      FOUNDRY_FUNCTION_WORKSPACE: containerWorkspace,
      FOUNDRY_FUNCTION_RUNTIME_KIND: spec.runtimeKind,
      FOUNDRY_FUNCTION_DEPLOYMENT: "deployed"
    }), { encoding: "utf8", flag: "wx", mode: 0o600 });
    await chmod(envPath, 0o600).catch(() => undefined);
    const memory = `${spec.memoryMb}m`;
    const args = [
      "run", "--detach", "--name", containerName,
      "--label", `foundry.function.deployment=${safeLabel(spec.deploymentId)}`,
      "--label", `foundry.function.replica=${safeLabel(spec.replicaId)}`,
      "--read-only",
      "--memory", memory,
      "--memory-swap", memory,
      "--cpus", String(spec.cpuCores),
      "--pids-limit", "128",
      "--cap-drop", "ALL",
      "--security-opt", "no-new-privileges:true",
      "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=64m",
      ...(volumesFrom
        ? ["--volumes-from", `${safeContainerName(volumesFrom)}:ro`]
        : [
            "--mount", `type=bind,source=${spec.workspace},target=${CONTAINER_WORKSPACE},readonly`,
            "--mount", `type=bind,source=${runtimeRoot},target=${CONTAINER_RUNTIME},readonly`
          ]),
      "--env-file", envPath,
      "--publish", "127.0.0.1::8080",
      ...(spec.gpuCount > 0 ? ["--gpus", String(spec.gpuCount)] : []),
      "--entrypoint", runtime === "python" ? "python" : "node",
      image,
      `${containerRuntime}/${runnerName}`
    ];
    await runCommand(command, args, startupTimeoutMs);
    await rm(envPath, { force: true });
    const portOutput = await runCommand(command, ["port", containerName, "8080/tcp"], 10_000);
    const port = parseLoopbackPort(portOutput.stdout);
    const endpoint = `http://127.0.0.1:${port}`;
    await waitForHealth(endpoint, startupTimeoutMs);
    return dockerReplica(command, containerName, runtimeRoot, workRoot, endpoint, spec);
  } catch (error) {
    await removeContainer(command, containerName);
    await removeReplicaRoot(runtimeRoot, workRoot);
    throw error;
  }
}

function dockerReplica(
  command: string,
  containerName: string,
  runtimeRoot: string,
  workRoot: string,
  endpoint: string,
  spec: FunctionDeploymentReplicaSpec
): FunctionDeploymentReplica {
  let stopped = false;
  return {
    replicaId: spec.replicaId,
    async health() {
      if (stopped) return false;
      try {
        const response = await fetch(`${endpoint}/health`, { signal: AbortSignal.timeout(2_000) });
        return response.ok && (await response.json() as { ok?: unknown }).ok === true;
      } catch {
        return false;
      }
    },
    async execute(request) {
      if (stopped) throw new Error("Function replica is stopped");
      const startedAt = new Date().toISOString();
      const started = Date.now();
      const response = await fetch(`${endpoint}/execute`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          entrypoint: request.entrypoint,
          functionName: request.functionName,
          input: request.input,
          ...(request.arguments ? { arguments: request.arguments } : {}),
          ...(request.platformClient ? { platformClient: request.platformClient } : {}),
          ...(request.brokerClient ? { brokerClient: request.brokerClient } : {}),
          streaming: request.streaming === true
        }),
        signal: request.signal
          ? AbortSignal.any([request.signal, AbortSignal.timeout(boundedTimeout(request.timeoutMs))])
          : AbortSignal.timeout(boundedTimeout(request.timeoutMs))
      });
      const payload = request.streaming
        ? await readReplicaStream(response, request.onStreamChunk)
        : await readReplicaJson(response);
      const completedAt = new Date().toISOString();
      const logs = Array.isArray(payload.logs)
        ? payload.logs.filter((value): value is string => typeof value === "string")
        : [];
      return {
        ok: true,
        buildId: request.buildId,
        artifactSha256: request.artifactSha256,
        entrypoint: request.entrypoint,
        ...(request.functionName ? { functionName: request.functionName } : {}),
        runtime: spec.runtimeKind === "python" ? "python" : "node",
        status: response.ok && payload.ok === true ? "succeeded" : "failed",
        startedAt,
        completedAt,
        durationMs: Math.max(0, Date.now() - started),
        ...(payload.ok === true ? { output: payload.output } : {
          error: typeof payload.error === "string" ? payload.error : `Function replica HTTP ${response.status}`
        }),
        ...(request.streaming ? {
          streamed: true,
          streamChunkCount: Array.isArray(payload.output) ? payload.output.length : 0
        } : {}),
        logs
      } satisfies CodeBuildExecutionResponse;
    },
    async stop() {
      if (stopped) return;
      stopped = true;
      await removeContainer(command, containerName);
      await removeReplicaRoot(runtimeRoot, workRoot);
    }
  };
}

async function readReplicaJson(response: Response): Promise<{
  ok?: unknown;
  output?: unknown;
  error?: unknown;
  logs?: unknown;
}> {
  const raw = Buffer.from(await response.arrayBuffer());
  if (raw.length > MAX_EXECUTION_RESPONSE_BYTES) {
    throw new Error("Function replica response exceeded the permitted size");
  }
  return JSON.parse(raw.toString("utf8")) as {
    ok?: unknown;
    output?: unknown;
    error?: unknown;
    logs?: unknown;
  };
}

async function readReplicaStream(
  response: Response,
  onChunk?: (value: unknown, index: number) => void | Promise<void>
): Promise<{ ok?: unknown; output?: unknown; error?: unknown; logs?: unknown }> {
  if (!response.body) throw new Error("Function replica returned an empty stream");
  if (!response.headers.get("content-type")?.includes("application/x-ndjson")) {
    return readReplicaJson(response);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks: unknown[] = [];
  let buffer = "";
  let size = 0;
  let result: { ok?: unknown; error?: unknown; logs?: unknown } | undefined;
  while (true) {
    const item = await reader.read();
    if (item.done) break;
    size += item.value.byteLength;
    if (size > MAX_EXECUTION_RESPONSE_BYTES) {
      await reader.cancel();
      throw new Error("Function replica response exceeded the permitted size");
    }
    buffer += decoder.decode(item.value, { stream: true });
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      if (line.trim()) {
        const event = JSON.parse(line) as {
          type?: unknown;
          index?: unknown;
          value?: unknown;
          ok?: unknown;
          error?: unknown;
          logs?: unknown;
        };
        if (event.type === "chunk" && Number.isInteger(event.index)) {
          const index = event.index as number;
          if (index !== chunks.length) throw new Error("Function replica returned an invalid stream sequence");
          chunks.push(event.value);
          await onChunk?.(event.value, index);
        } else if (event.type === "result" && typeof event.ok === "boolean") {
          result = event;
        } else {
          throw new Error("Function replica returned an invalid stream event");
        }
      }
      newline = buffer.indexOf("\n");
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) throw new Error("Function replica returned a truncated stream event");
  if (!result) throw new Error("Function replica returned no stream completion event");
  return { ...result, output: chunks };
}

async function waitForHealth(endpoint: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${endpoint}/health`, { signal: AbortSignal.timeout(1_000) });
      if (response.ok && (await response.json() as { ok?: unknown }).ok === true) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Function replica failed to become healthy${lastError instanceof Error ? `: ${lastError.message}` : ""}`);
}

function runCommand(
  command: string,
  args: string[],
  timeoutMs: number
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolveCommand, reject) => {
    const child = spawn(command, args, {
      env: containerClientEnvironment(),
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolveCommand({ stdout, stderr });
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(new Error(`container command exceeded ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
      if (Buffer.byteLength(stdout) > MAX_COMMAND_OUTPUT_BYTES) {
        child.kill();
        finish(new Error("container command output exceeded the permitted size"));
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
      if (Buffer.byteLength(stderr) > MAX_COMMAND_OUTPUT_BYTES) {
        child.kill();
        finish(new Error("container command error output exceeded the permitted size"));
      }
    });
    child.on("error", (error) => finish(error));
    child.on("close", (code) => {
      if (code !== 0) finish(new Error(stderr.trim() || `container command exited with ${code}`));
      else finish();
    });
  });
}

async function removeContainer(command: string, containerName: string): Promise<void> {
  await runCommand(command, ["rm", "--force", containerName], 10_000).catch(() => undefined);
}

async function removeReplicaRoot(path: string, workRoot: string): Promise<void> {
  const target = resolve(path);
  const temp = resolve(workRoot);
  if (
    !target.startsWith(`${temp}${sep}`)
    || !target.slice(temp.length + 1).startsWith("foundry-function-replica-")
  ) {
    throw new Error("refusing to remove an unverified Function replica directory");
  }
  await rm(target, { recursive: true, force: true });
}

function dockerEnvFile(environment: Record<string, string>): string {
  return Object.entries(environment).map(([name, value]) => {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || /[\0\r\n]/.test(value)) {
      throw new Error(`Function deployment environment ${name} is invalid for the container runtime`);
    }
    return `${name}=${value}`;
  }).join("\n");
}

function parseLoopbackPort(value: string): number {
  const matches = [...value.matchAll(/127\.0\.0\.1:(\d+)/g)];
  const port = Number(matches[0]?.[1]);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("Function replica did not publish a loopback execution port");
  }
  return port;
}

function safeLabel(value: string): string {
  const normalized = value.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 120);
  if (!normalized) throw new Error("Function deployment label is invalid");
  return normalized;
}

function safeContainerName(value: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(value)) {
    throw new Error("Functions deployment volumes-from container name is invalid");
  }
  return value;
}

function boundedTimeout(value: number): number {
  if (!Number.isInteger(value) || value < 100 || value > 3_610_000) {
    throw new Error("Function replica timeout is invalid");
  }
  return value;
}

function containerClientEnvironment(): NodeJS.ProcessEnv {
  const keys = [
    "PATH", "Path", "SystemRoot", "WINDIR", "TEMP", "TMP",
    "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"
  ];
  return Object.fromEntries(keys.flatMap((key) => process.env[key] ? [[key, process.env[key]]] : []));
}
