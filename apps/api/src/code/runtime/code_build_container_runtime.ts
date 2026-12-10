import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import type { CodeBuildArtifact } from "#shared/code";
import type { CodeBuildBundleV1 } from "../build/code_build_artifact.js";
import { FoundryCodeError, normalizeRepoPath } from "../core/foundry_code_model.js";

const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const RUNTIME_DIRECTORY = ".foundry-function-runtime";
const CONTAINER_WORKSPACE = "/workspace";

export interface CodeBuildFunctionRuntimeOptions {
  isolation: "container";
  runtimeKind: "typescript_v1" | "typescript_v2" | "python";
  deployment: "serverless" | "deployed";
  memoryMb: number;
  snapshotMode?: "default" | "disabled" | "enabled";
}

export function codeBuildArtifactContainerRuntime(
  artifact: Pick<CodeBuildArtifact, "languages">,
  entrypoint?: string
): CodeBuildFunctionRuntimeOptions {
  const normalizedEntrypoint = entrypoint?.trim().toLowerCase();
  const python = normalizedEntrypoint?.endsWith(".py") === true
    || (artifact.languages.length === 1 && artifact.languages[0] === "python");
  return {
    isolation: "container",
    runtimeKind: python ? "python" : "typescript_v2",
    deployment: "serverless",
    memoryMb: 512,
    snapshotMode: "default"
  };
}

export interface ContainerWorkerResult {
  output?: unknown;
  stagedEdits?: unknown[];
  binaryUploads?: unknown[];
  error?: string;
  logs: string[];
  streamed?: boolean;
  streamChunkCount?: number;
}

export interface CodeBuildContainerBrokerOptions {
  webhookCaller?: (webhookId: string, input: Record<string, unknown>) => Promise<unknown>;
  sourceHttpCaller?: (
    sourceId: string,
    request: {
      url: string;
      method?: string;
      headers?: Record<string, string>;
      body?: unknown;
    }
  ) => Promise<{
    status: number;
    statusText?: string;
    headers?: Record<string, string>;
    body?: unknown;
    text?: string;
  }>;
  modelCaller?: (
    modelId: string,
    operation: "chat.completions.create" | "embeddings.create",
    request: Record<string, unknown>
  ) => Promise<unknown>;
  objectAggregateCaller?: (
    objectTypeId: string,
    aggregation: Record<string, unknown>
  ) => Promise<unknown>;
  queryCaller?: (
    rid: string,
    version: string,
    input: Record<string, unknown>
  ) => Promise<unknown>;
}

export interface ContainerRuntimeConfiguration {
  command: string;
  nodeImage?: string;
  pythonImage?: string;
}

const NODE_RUNNER = String.raw`
"use strict";
const path = require("node:path");
const { once } = require("node:events");
const readline = require("node:readline");
const inputLines = readline.createInterface({ input: process.stdin });
const pending = new Map();
let started = false;
inputLines.on("line", async raw => {
  if (started) {
    try {
      const event = JSON.parse(raw);
      if (event.type === "brokerResult" && pending.has(event.id)) {
        const request = pending.get(event.id);
        pending.delete(event.id);
        if (event.error) request.reject(new Error(event.error));
        else request.resolve(event.result);
      }
    } catch {
      // A malformed protocol line breaks stream integrity; reject every
      // pending broker call instead of letting them hang until the timeout.
      for (const request of pending.values()) request.reject(new Error("Function broker protocol produced a malformed result."));
      pending.clear();
    }
    return;
  }
  started = true;
  const logs = [];
  let streaming = false;
  const render = values => values.map(value => typeof value === "string" ? value : JSON.stringify(value)).join(" ");
  console.log = (...values) => logs.push(render(values));
  console.info = (...values) => logs.push(render(values));
  console.warn = (...values) => logs.push(render(values));
  console.error = (...values) => logs.push(render(values));
  try {
    const payload = JSON.parse(raw);
    streaming = payload.streaming === true;
    let sequence = 0;
    const brokerCall = (kind, values) => {
      if (!payload.brokerEnabled) return Promise.reject(new Error("Governed Function broker is unavailable."));
      const id = ++sequence;
      protocolWrite({ type: "broker", id, kind, ...values });
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    };
    const protocolWrite = value => process.stdout.write(JSON.stringify(value) + "\n");
    globalThis.__foundryWebhookCall = (webhookId, input) =>
      brokerCall("webhook", { webhookId, input });
    globalThis.__foundrySourceFetch = (sourceId, url, init = {}) =>
      brokerCall("sourceHttp", {
        sourceId,
        request: { url:String(url), method:init.method, headers:init.headers, body:init.body }
      });
    globalThis.__foundryModelCall = (modelId, operation, request) =>
      brokerCall("model", { modelId, operation, modelRequest:request });
    globalThis.__foundryObjectAggregate = (objectTypeId, aggregation) =>
      brokerCall("objectAggregate", { objectTypeId, aggregation });
    globalThis.__foundryQueryCall = (queryRid, queryVersion, input) =>
      brokerCall("query", { queryRid, queryVersion, input });
    const target = path.resolve("/workspace", payload.entrypoint);
    if (!target.startsWith("/workspace/")) throw new Error("Entrypoint escaped the artifact workspace.");
    const exported = require(target);
    const ontologyApi = payload.ontologyImports?.objectTypes?.length || payload.queryImports?.queries?.length
      ? require("/workspace/node_modules/@foundry/ontology-api")
      : undefined;
    let fn;
    if (payload.functionName && payload.functionName !== "default" && payload.functionName.includes(".")) {
      const [className, methodName] = payload.functionName.split(".", 2);
      const Type = exported[className];
      if (typeof Type !== "function") throw new Error("Configured Function class export was not found.");
      const instance = new Type();
      fn = instance[methodName];
      if (typeof fn === "function") fn = fn.bind(instance);
    } else if (payload.functionName && payload.functionName !== "default") {
      fn = exported[payload.functionName];
      if (typeof fn !== "function" && exported.default && exported.default.name === payload.functionName) fn = exported.default;
    } else {
      fn = typeof exported === "function" ? exported : exported.main || exported.default;
    }
    if (typeof fn !== "function") throw new Error("Configured Function export was not found.");
    const createStagedClient = () => {
      const edits = [];
      const state = new Map();
      const definitions = new Map((payload.ontologyImports?.objectTypes || []).map(item => [item.apiName, item]));
      const typeName = value => {
        if (typeof value === "string" && value) return value;
        if (value && typeof value === "object") {
          for (const key of ["$apiName", "apiName", "objectTypeId", "$objectType"]) {
            if (typeof value[key] === "string" && value[key]) return value[key];
          }
        }
        throw new Error("Staged write object type is required");
      };
      const reference = value => {
        if (!value || typeof value !== "object") throw new Error("Staged write object reference is required");
        const objectTypeId = typeName(value);
        const objectId = [value.$primaryKey, value.objectId, value.id].find(candidate =>
          typeof candidate === "string" || typeof candidate === "number"
        );
        if (objectId === undefined) throw new Error("Staged write primary key is required");
        return { objectTypeId, objectId: String(objectId) };
      };
      const stateKey = ref => ref.objectTypeId + "\0" + ref.objectId;
      const append = (kind, values) => {
        const edit = { id: "edit-" + (edits.length + 1), kind, ...values };
        edits.push(edit);
        return edit;
      };
      const client = type => {
        const objectTypeId = typeName(type);
        return Object.freeze({
          async get(primaryKey) {
            const value = state.get(stateKey({ objectTypeId, objectId: String(primaryKey) }));
            return value === undefined ? undefined : structuredClone(value);
          },
          async all() {
            return [...state.values()].filter(value => value.$apiName === objectTypeId).map(value => structuredClone(value));
          }
        });
      };
      Object.assign(client, {
        async create(type, properties) {
          const objectTypeId = typeName(type);
          const primaryKey = definitions.get(objectTypeId)?.primaryKey;
          const objectId = primaryKey ? properties?.[primaryKey] : properties?.$primaryKey ?? properties?.objectId ?? properties?.id;
          if (objectId === undefined) throw new Error("Staged create requires the imported primary key");
          const ref = { objectTypeId, objectId: String(objectId) };
          const value = { $apiName: objectTypeId, $primaryKey: String(objectId), ...properties };
          state.set(stateKey(ref), value);
          append("create_object", { ...ref, properties: { ...properties } });
          return structuredClone(value);
        },
        async update(object, properties) {
          const ref = reference(object);
          const current = state.get(stateKey(ref)) || { $apiName: ref.objectTypeId, $primaryKey: ref.objectId, ...object };
          state.set(stateKey(ref), { ...current, ...properties });
          append("update_object", { ...ref, properties: { ...properties } });
          return structuredClone(state.get(stateKey(ref)));
        },
        async delete(object) {
          const ref = reference(object);
          state.delete(stateKey(ref));
          append("delete_object", ref);
        },
        async link(source, linkTypeId, target) {
          append("create_link", { linkTypeId, source: reference(source), target: reference(target) });
        },
        async unlink(source, linkTypeId, target) {
          append("delete_link", { linkTypeId, source: reference(source), target: reference(target) });
        },
        getEdits() { return edits.map(value => structuredClone(value)); }
      });
      return client;
    };
    const functionInput = ontologyApi && typeof ontologyApi.$wrapInput === "function"
      ? ontologyApi.$wrapInput(payload.input)
      : payload.input;
    const functionArguments = Array.isArray(payload.arguments)
      ? payload.arguments.map(value =>
          ontologyApi && typeof ontologyApi.$wrapInput === "function"
            ? ontologyApi.$wrapInput(value)
            : value
        )
      : undefined;
    const stagedClient = payload.stagedWrite ? createStagedClient() : undefined;
    let output = Array.isArray(functionArguments)
      ? fn(...(stagedClient ? [stagedClient, ...functionArguments] : functionArguments))
      : stagedClient
        ? fn(stagedClient, functionInput)
        : fn(functionInput);
    if (streaming) {
      if (!output || typeof output[Symbol.asyncIterator] !== "function") {
        throw new Error("Streaming TypeScript v2 Function must return an AsyncIterable.");
      }
      let index = 0;
      for await (const value of output) {
        if (!process.stdout.write(JSON.stringify({ type: "chunk", index, value }) + "\n")) {
          await once(process.stdout, "drain");
        }
        index += 1;
      }
      process.stdout.write(JSON.stringify({ type: "result", ok: true, logs }) + "\n");
    } else {
      output = await output;
      if (payload.ontologyEdit) {
        if (output !== undefined) throw new Error("TypeScript v1 Ontology edit Functions must return void.");
        output = {
          version: "1",
          edits: typeof ontologyApi.$getEdits === "function" ? ontologyApi.$getEdits() : []
        };
      }
      process.stdout.write(JSON.stringify({
        ok: true,
        output,
        logs,
        ...(stagedClient ? { stagedEdits: stagedClient.getEdits() } : {})
      }) + (payload.brokerEnabled ? "\n" : ""));
    }
  } catch (error) {
    const failure = {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      logs
    };
    process.stdout.write(streaming
      ? JSON.stringify({ type: "result", ...failure }) + "\n"
      : JSON.stringify(failure) + (payload.brokerEnabled ? "\n" : ""));
  }
});`;

const PYTHON_RUNNER = String.raw`
import contextlib
import asyncio
import dataclasses
import importlib.util
import inspect
import io
import json
import pathlib
import sys
import builtins

logs = io.StringIO()
protocol = sys.stdout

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

try:
    payload = json.loads(sys.stdin.readline())
    broker_sequence = 0
    def broker_call(kind, values):
        global broker_sequence
        if not payload.get("brokerEnabled"):
            raise RuntimeError("Governed Function broker is unavailable.")
        broker_sequence += 1
        event = {"type": "broker", "id": broker_sequence, "kind": kind}
        event.update(values)
        protocol.write(json.dumps(event, separators=(",", ":")) + "\n")
        protocol.flush()
        response = json.loads(sys.stdin.readline())
        if response.get("type") != "brokerResult" or response.get("id") != broker_sequence:
            raise RuntimeError("Governed Function broker returned an invalid response.")
        if response.get("error"):
            raise RuntimeError(response["error"])
        return response.get("result")
    builtins._foundry_broker_call = broker_call
    workspace = pathlib.Path("/workspace").resolve()
    sys.path.insert(0, str(workspace))
    target = (workspace / payload["entrypoint"]).resolve()
    if workspace not in target.parents:
        raise RuntimeError("Entrypoint escaped the artifact workspace.")
    spec = importlib.util.spec_from_file_location("foundry_function_entrypoint", target)
    if spec is None or spec.loader is None:
        raise RuntimeError("Entrypoint could not be loaded.")
    module = importlib.util.module_from_spec(spec)
    streaming = payload.get("streaming") is True
    with contextlib.redirect_stdout(logs), contextlib.redirect_stderr(logs):
        spec.loader.exec_module(module)
        fn = getattr(module, payload.get("functionName") or "main", None)
        if not callable(fn):
            raise RuntimeError("Configured Function export was not found.")
        output = fn(*hydrate_arguments(fn, payload["arguments"])) if isinstance(payload.get("arguments"), list) else fn(payload.get("input"))
        if streaming:
            if inspect.isasyncgen(output):
                async def consume():
                    index = 0
                    async for value in output:
                        protocol.write(json.dumps({"type": "chunk", "index": index, "value": json_value(value)}, separators=(",", ":")) + "\n")
                        protocol.flush()
                        index += 1
                asyncio.run(consume())
            elif inspect.isgenerator(output):
                for index, value in enumerate(output):
                    protocol.write(json.dumps({"type": "chunk", "index": index, "value": json_value(value)}, separators=(",", ":")) + "\n")
                    protocol.flush()
            else:
                raise RuntimeError("Streaming Python Function must yield an Iterable.")
    if streaming:
        protocol.write(json.dumps({"type": "result", "ok": True, "logs": logs.getvalue().splitlines()}, separators=(",", ":")) + "\n")
    else:
        protocol.write(json.dumps({"ok": True, "output": json_value(output), "logs": logs.getvalue().splitlines()}, separators=(",", ":")) + ("\n" if payload.get("brokerEnabled") else ""))
except Exception as exc:
    failure = {"ok": False, "error": str(exc), "logs": logs.getvalue().splitlines()}
    if payload.get("streaming") is True:
        protocol.write(json.dumps(dict({"type": "result"}, **failure), separators=(",", ":")) + "\n")
    else:
        protocol.write(json.dumps(failure, separators=(",", ":")) + ("\n" if payload.get("brokerEnabled") else ""))
`;

export async function executeCodeBuildBundleInContainer(
  bundle: CodeBuildBundleV1,
  entrypoint: string,
  functionName: string | undefined,
  input: unknown,
  positionalArguments: unknown[] | undefined,
  timeoutMs: number,
  runtime: "node" | "python",
  options: CodeBuildFunctionRuntimeOptions,
  signal?: AbortSignal,
  streaming = false,
  onStreamChunk?: (value: unknown, index: number) => void | Promise<void>,
  brokers: CodeBuildContainerBrokerOptions = {}
): Promise<ContainerWorkerResult> {
  if (options.snapshotMode === "enabled") {
    throw new FoundryCodeError(
      "consistent Ontology snapshots require a worker snapshot session; no snapshot provider is configured",
      503
    );
  }
  const configuration = containerRuntimeConfiguration();
  const image = runtime === "python" ? configuration.pythonImage : configuration.nodeImage;
  if (!image) {
    throw new FoundryCodeError(
      `Functions ${runtime} container image is not configured`,
      503
    );
  }
  if (!/@sha256:[a-f0-9]{64}$/i.test(image)) {
    throw new FoundryCodeError(
      `Functions ${runtime} container image must be pinned by sha256 digest`,
      503
    );
  }
  if (!Number.isInteger(options.memoryMb) || options.memoryMb < 128 || options.memoryMb > 5_120) {
    throw new FoundryCodeError("Function container memory must be between 128 and 5120 MiB", 400);
  }

  const workspace = await mkdtemp(join(tmpdir(), "foundry-function-"));
  try {
    await materializeVerifiedCodeBuildBundle(workspace, bundle);
    const runtimeDirectory = join(workspace, RUNTIME_DIRECTORY);
    await mkdir(runtimeDirectory, { recursive: false });
    const runnerName = runtime === "python" ? "runner.py" : "runner.cjs";
    await writeFile(
      join(runtimeDirectory, runnerName),
      runtime === "python" ? PYTHON_RUNNER : NODE_RUNNER,
      { encoding: "utf8", flag: "wx" }
    );
    const memory = `${options.memoryMb}m`;
    const containerName = `foundry-function-${randomUUID()}`;
    const args = [
      "run",
      "--rm",
      "--interactive",
      "--name",
      containerName,
      "--network",
      "none",
      "--read-only",
      "--memory",
      memory,
      "--memory-swap",
      memory,
      "--pids-limit",
      "128",
      "--cap-drop",
      "ALL",
      "--security-opt",
      "no-new-privileges:true",
      "--tmpfs",
      "/tmp:rw,noexec,nosuid,nodev,size=64m",
      "--mount",
      `type=bind,source=${workspace},target=${CONTAINER_WORKSPACE},readonly`,
      "--workdir",
      CONTAINER_WORKSPACE,
      "--env",
      `FOUNDRY_FUNCTION_RUNTIME_KIND=${options.runtimeKind}`,
      "--env",
      `FOUNDRY_FUNCTION_DEPLOYMENT=${options.deployment}`,
      "--env",
      `FOUNDRY_FUNCTION_SNAPSHOT_MODE=${options.snapshotMode ?? "default"}`,
      "--entrypoint",
      runtime === "python" ? "python" : "node",
      image,
      `${CONTAINER_WORKSPACE}/${RUNTIME_DIRECTORY}/${runnerName}`
    ];
    return await runContainer(
      configuration.command,
      args,
      JSON.stringify({
        entrypoint,
        functionName,
        input,
        arguments: positionalArguments,
        streaming,
        ontologyImports: bundle.ontologyImports,
        queryImports: bundle.queryImports,
        stagedWrite: bundle.stagedWrites?.some((item) =>
          item.entrypoint === entrypoint
          && (item.functionName === functionName || functionName === "default")
        ) === true,
        ontologyEdit: bundle.functions?.some((item) =>
          item.entrypoint === entrypoint
          && item.functionName === functionName
          && item.kind === "ontology_edit"
        ) === true,
        brokerEnabled: !streaming && Boolean(
          brokers.webhookCaller || brokers.sourceHttpCaller || brokers.modelCaller
          || brokers.objectAggregateCaller || brokers.queryCaller
        )
      }),
      timeoutMs,
      containerName,
      signal,
      streaming,
      onStreamChunk,
      brokers
    );
  } finally {
    await removeRuntimeWorkspace(workspace);
  }
}

export function containerRuntimeConfiguration(): ContainerRuntimeConfiguration {
  if (process.env.FOUNDRY_FUNCTIONS_CONTAINER_RUNTIME_ENABLED?.trim().toLowerCase() !== "true") {
    throw new FoundryCodeError(
      "Functions container runtime is disabled; isolated Function execution fails closed",
      503
    );
  }
  return {
    command: process.env.FOUNDRY_FUNCTIONS_CONTAINER_COMMAND?.trim() || "docker",
    nodeImage: process.env.FOUNDRY_FUNCTIONS_NODE_IMAGE?.trim() || undefined,
    pythonImage: process.env.FOUNDRY_FUNCTIONS_PYTHON_IMAGE?.trim() || undefined
  };
}

export function requirePinnedNodeContainerRuntime(): Required<Pick<ContainerRuntimeConfiguration, "command" | "nodeImage">> {
  const configuration = containerRuntimeConfiguration();
  if (!configuration.nodeImage) {
    throw new FoundryCodeError("Functions node container image is not configured", 503);
  }
  if (!/@sha256:[a-f0-9]{64}$/i.test(configuration.nodeImage)) {
    throw new FoundryCodeError("Functions node container image must be pinned by sha256 digest", 503);
  }
  return { command: configuration.command, nodeImage: configuration.nodeImage };
}

export function requirePinnedTestContainerRuntime(runtime: "node" | "python"): {
  command: string;
  image: string;
} {
  const configuration = containerRuntimeConfiguration();
  const image = runtime === "node" ? configuration.nodeImage : configuration.pythonImage;
  if (!image) {
    throw new FoundryCodeError(`Functions ${runtime} container image is not configured`, 503);
  }
  if (!/@sha256:[a-f0-9]{64}$/i.test(image)) {
    throw new FoundryCodeError(`Functions ${runtime} container image must be pinned by sha256 digest`, 503);
  }
  return { command: configuration.command, image };
}

export async function materializeVerifiedCodeBuildBundle(
  workspace: string,
  bundle: CodeBuildBundleV1
): Promise<void> {
  const seen = new Set<string>();
  for (const file of bundle.files) {
    const path = normalizeRepoPath(file.path);
    if (!path || path === RUNTIME_DIRECTORY || path.startsWith(`${RUNTIME_DIRECTORY}/`)) {
      throw new FoundryCodeError("build artifact uses a reserved Function runtime path", 409);
    }
    if (seen.has(path)) throw new FoundryCodeError("build artifact contains duplicate paths", 409);
    seen.add(path);
    const target = resolve(workspace, ...path.split("/"));
    const workspaceRoot = resolve(workspace);
    if (!target.startsWith(`${workspaceRoot}${sep}`)) {
      throw new FoundryCodeError("build artifact path escaped the Function workspace", 409);
    }
    await mkdir(dirname(target), { recursive: true });
    await writeFile(
      target,
      file.encoding === "base64" ? Buffer.from(file.content, "base64") : file.content,
      { flag: "wx" }
    );
  }
}

function runContainer(
  command: string,
  args: string[],
  payload: string,
  timeoutMs: number,
  containerName: string,
  signal?: AbortSignal,
  streaming = false,
  onStreamChunk?: (value: unknown, index: number) => void | Promise<void>,
  brokers: CodeBuildContainerBrokerOptions = {}
): Promise<ContainerWorkerResult> {
  return new Promise((resolveResult) => {
    const child = spawn(command, args, {
      env: containerClientEnvironment(),
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"]
    });
    let stdout = "";
    let stdoutBytes = 0;
    let streamBuffer = "";
    const streamChunks: unknown[] = [];
    let streamResult: ContainerWorkerResult | undefined;
    let brokerResult: ContainerWorkerResult | undefined;
    let streamConsumption = Promise.resolve();
    let stderr = "";
    let settled = false;
    const finish = (result: ContainerWorkerResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      resolveResult(result);
    };
    const terminate = (result: ContainerWorkerResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      child.kill();
      void forceRemoveContainer(command, containerName).finally(() => resolveResult(result));
    };
    const abort = () => {
      terminate({ error: "Execution was cancelled.", logs: ["Container worker terminated after cancellation."] });
    };
    const timer = setTimeout(() => {
      terminate({
        error: `Execution exceeded ${timeoutMs} ms.`,
        logs: ["Container worker terminated at the configured timeout."]
      });
    }, timeoutMs);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) {
      abort();
      return;
    }
    child.stdout.on("data", (chunk) => {
      const text = String(chunk);
      stdoutBytes += Buffer.byteLength(text);
      if (stdoutBytes > MAX_OUTPUT_BYTES) {
        child.kill();
        finish({
          error: "Execution output exceeded the permitted size.",
          logs: ["Container worker terminated at the output limit."]
        });
        return;
      }
      if (!streaming) {
        if (
          brokers.webhookCaller || brokers.sourceHttpCaller || brokers.modelCaller
          || brokers.objectAggregateCaller || brokers.queryCaller
        ) {
          streamBuffer += text;
          streamConsumption = streamConsumption.then(async () => {
            let newline = streamBuffer.indexOf("\n");
            while (newline >= 0) {
              const line = streamBuffer.slice(0, newline);
              streamBuffer = streamBuffer.slice(newline + 1);
              if (line.trim()) {
                const event = JSON.parse(line) as {
                  type?: string;
                  id?: number;
                  kind?: "webhook" | "sourceHttp" | "objectAggregate" | "model" | "query";
                  webhookId?: string;
                  input?: Record<string, unknown>;
                  sourceId?: string;
                  request?: {
                    url: string;
                    method?: string;
                    headers?: Record<string, string>;
                    body?: unknown;
                  };
                  modelId?: string;
                  operation?: "chat.completions.create" | "embeddings.create";
                  modelRequest?: Record<string, unknown>;
                  objectTypeId?: string;
                  aggregation?: Record<string, unknown>;
                  queryRid?: string;
                  queryVersion?: string;
                  ok?: boolean;
                  output?: unknown;
                  stagedEdits?: unknown[];
                  binaryUploads?: unknown[];
                  error?: string;
                  logs?: unknown;
                };
                if (event.type === "broker" && Number.isInteger(event.id)) {
                  try {
                    let result: unknown;
                    if (
                      event.kind === "webhook"
                      && typeof event.webhookId === "string"
                      && event.input
                      && brokers.webhookCaller
                    ) {
                      result = await brokers.webhookCaller(event.webhookId, event.input);
                    } else if (
                      event.kind === "sourceHttp"
                      && typeof event.sourceId === "string"
                      && event.request
                      && brokers.sourceHttpCaller
                    ) {
                      result = await brokers.sourceHttpCaller(event.sourceId, event.request);
                    } else if (
                      event.kind === "objectAggregate"
                      && typeof event.objectTypeId === "string"
                      && event.aggregation
                      && brokers.objectAggregateCaller
                    ) {
                      result = await brokers.objectAggregateCaller(event.objectTypeId, event.aggregation);
                    } else if (
                      event.kind === "query"
                      && typeof event.queryRid === "string"
                      && typeof event.queryVersion === "string"
                      && event.input
                      && brokers.queryCaller
                    ) {
                      result = await brokers.queryCaller(event.queryRid, event.queryVersion, event.input);
                    } else if (
                      event.kind === "model"
                      && typeof event.modelId === "string"
                      && event.operation
                      && event.modelRequest
                      && brokers.modelCaller
                    ) {
                      result = await brokers.modelCaller(event.modelId, event.operation, event.modelRequest);
                    } else {
                      throw new Error(`Container broker ${event.kind ?? "unknown"} is unavailable.`);
                    }
                    child.stdin.write(JSON.stringify({
                      type: "brokerResult",
                      id: event.id,
                      result
                    }) + "\n");
                  } catch (error) {
                    child.stdin.write(JSON.stringify({
                      type: "brokerResult",
                      id: event.id,
                      error: error instanceof Error ? error.message : String(error)
                    }) + "\n");
                  }
                } else if (typeof event.ok === "boolean") {
                  const logs = Array.isArray(event.logs)
                    ? event.logs.filter((value): value is string => typeof value === "string")
                    : [];
                  brokerResult = event.ok
                    ? {
                        output: event.output,
                        ...(Array.isArray(event.stagedEdits) ? { stagedEdits: event.stagedEdits } : {}),
                        ...(Array.isArray(event.binaryUploads) ? { binaryUploads: event.binaryUploads } : {}),
                        logs: [...logs, "Worker completed in a hardened container."]
                      }
                    : { error: event.error || "Container worker execution failed.", logs };
                  child.stdin.end();
                } else {
                  throw new Error("Container worker returned an invalid broker event.");
                }
              }
              newline = streamBuffer.indexOf("\n");
            }
          }).catch((error) => {
            child.kill();
            finish({ error: error instanceof Error ? error.message : String(error), logs: [] });
          });
          return;
        }
        stdout += text;
        return;
      }
      child.stdout.pause();
      streamBuffer += text;
      streamConsumption = streamConsumption
        .then(async () => {
          let newline = streamBuffer.indexOf("\n");
          while (newline >= 0) {
            const line = streamBuffer.slice(0, newline);
            streamBuffer = streamBuffer.slice(newline + 1);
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
                if (index !== streamChunks.length) throw new Error("Container worker returned an invalid stream sequence.");
                streamChunks.push(event.value);
                await onStreamChunk?.(event.value, index);
              } else if (event.type === "result" && typeof event.ok === "boolean") {
                const logs = Array.isArray(event.logs)
                  ? event.logs.filter((value): value is string => typeof value === "string")
                  : [];
                streamResult = event.ok
                  ? {
                      output: streamChunks,
                      logs: [...logs, "Worker completed in a hardened container."],
                      streamed: true,
                      streamChunkCount: streamChunks.length
                    }
                  : {
                      error: typeof event.error === "string" ? event.error : "Container worker execution failed.",
                      logs,
                      streamed: true,
                      streamChunkCount: streamChunks.length
                    };
              } else {
                throw new Error("Container worker returned an invalid stream event.");
              }
            }
            newline = streamBuffer.indexOf("\n");
          }
        })
        .catch((error) => {
          child.kill();
          finish({ error: error instanceof Error ? error.message : String(error), logs: [] });
        })
        .finally(() => child.stdout.resume());
    });
    child.stderr.on("data", (chunk) => {
      if (Buffer.byteLength(stderr) <= MAX_OUTPUT_BYTES) stderr += String(chunk);
    });
    child.on("error", (error) => finish({
      error: `Container worker could not start: ${error.message}`,
      logs: []
    }));
    child.on("close", async (code) => {
      if (settled) return;
      await streamConsumption;
      if (settled) return;
      if (code !== 0) {
        finish({ error: stderr.trim() || `Container worker exited with code ${code}.`, logs: [] });
        return;
      }
      if (streaming) {
        if (streamBuffer.trim()) {
          finish({ error: "Container worker returned a truncated stream response.", logs: [] });
          return;
        }
        finish(streamResult ?? { error: "Container worker returned no stream completion event.", logs: [] });
        return;
      }
      if (
        brokers.webhookCaller || brokers.sourceHttpCaller || brokers.modelCaller
        || brokers.objectAggregateCaller || brokers.queryCaller
      ) {
        if (streamBuffer.trim()) {
          finish({ error: "Container worker returned a truncated broker response.", logs: [] });
          return;
        }
        finish(brokerResult ?? { error: "Container worker returned no completion event.", logs: [] });
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as {
          ok: boolean;
          output?: unknown;
          stagedEdits?: unknown[];
          error?: string;
          logs?: unknown;
        };
        const logs = Array.isArray(parsed.logs)
          ? parsed.logs.filter((value): value is string => typeof value === "string")
          : [];
        finish(parsed.ok
          ? {
              output: parsed.output,
              ...(Array.isArray(parsed.stagedEdits) ? { stagedEdits: parsed.stagedEdits } : {}),
              logs: [...logs, "Worker completed in a hardened container."]
            }
          : { error: parsed.error || "Container worker execution failed.", logs });
      } catch {
        finish({ error: "Container worker returned an invalid response.", logs: [] });
      }
    });
    if (
      brokers.webhookCaller || brokers.sourceHttpCaller || brokers.modelCaller
      || brokers.objectAggregateCaller || brokers.queryCaller
    ) {
      child.stdin.write(payload + "\n");
    } else {
      child.stdin.end(payload);
    }
  });
}

export function forceRemoveContainer(command: string, containerName: string): Promise<void> {
  return new Promise((resolveRemoval) => {
    const cleanup = spawn(command, ["rm", "--force", containerName], {
      env: containerClientEnvironment(),
      shell: false,
      windowsHide: true,
      stdio: "ignore"
    });
    const timer = setTimeout(() => {
      cleanup.kill();
      resolveRemoval();
    }, 5_000);
    const finish = () => {
      clearTimeout(timer);
      resolveRemoval();
    };
    cleanup.on("error", finish);
    cleanup.on("close", finish);
  });
}

export function containerClientEnvironment(): NodeJS.ProcessEnv {
  const keys = [
    "PATH",
    "Path",
    "SystemRoot",
    "WINDIR",
    "TEMP",
    "TMP",
    "DOCKER_HOST",
    "DOCKER_CONTEXT",
    "DOCKER_TLS_VERIFY",
    "DOCKER_CERT_PATH"
  ];
  return Object.fromEntries(keys.flatMap((key) => process.env[key] ? [[key, process.env[key]]] : []));
}

async function removeRuntimeWorkspace(workspace: string): Promise<void> {
  const resolvedWorkspace = resolve(workspace);
  const resolvedTemp = resolve(tmpdir());
  if (
    !resolvedWorkspace.startsWith(`${resolvedTemp}${sep}`)
    || !resolvedWorkspace.slice(resolvedTemp.length + 1).startsWith("foundry-function-")
  ) {
    throw new Error("refusing to remove an unverified Function runtime workspace");
  }
  await rm(resolvedWorkspace, { recursive: true, force: true });
}
