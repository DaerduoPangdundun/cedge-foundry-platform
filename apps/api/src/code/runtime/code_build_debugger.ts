import { randomUUID } from "node:crypto";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type {
  CodeBuildRecord,
  CodeDiagnostic,
  CodeDebugBreakpoint,
  CodeDebugCommand,
  CodeDebugEvaluateResponse,
  CodeDebugFrame,
  CodeDebugSession,
  CodeDebugStartRequest,
  CodeDebugValue
} from "#shared/code";
import { SourceMapConsumer } from "source-map-js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { createPlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import { readVerifiedCodeBuildBundle, type CodeBuildBundleV1 } from "../build/code_build_artifact.js";
import { NODE_TEST_PROGRAM } from "./code_build_test_runner.js";
import { NODE_WORKER_PROGRAM } from "../build/code_build_worker.js";
import {
  containerClientEnvironment,
  forceRemoveContainer,
  requirePinnedNodeContainerRuntime
} from "./code_build_container_runtime.js";

const SESSION_TTL_MS = 30 * 60_000;
const START_TIMEOUT_MS = 15_000;
const MAX_DEBUG_OUTPUT_BYTES = 1024 * 1024;
const sessions = new Map<string, LiveDebugSession>();

const INSPECTOR_PROXY_PROGRAM = String.raw`
"use strict";
const readline = require("node:readline");
const socket = new WebSocket(process.argv[1]);
socket.addEventListener("open", () => process.stdout.write('{"type":"ready"}\n'));
socket.addEventListener("message", event => process.stdout.write(String(event.data) + "\n"));
socket.addEventListener("close", () => process.exit(0));
socket.addEventListener("error", () => process.exit(1));
readline.createInterface({ input: process.stdin }).on("line", line => socket.send(line));
`;

interface InspectorMessage {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { message?: string };
}

interface InspectorCallFrame {
  callFrameId: string;
  functionName: string;
  location: { scriptId: string; lineNumber: number; columnNumber: number };
  url: string;
  scopeChain: Array<{
    type: string;
    object: { objectId?: string };
  }>;
}

interface LiveDebugSession {
  owner: string;
  snapshot: CodeDebugSession;
  child: ChildProcessWithoutNullStreams;
  inspectorProxy?: ChildProcessWithoutNullStreams;
  container?: { command: string; name: string };
  inspector: InspectorClient;
  bundle: CodeBuildBundleV1;
  output: string;
  outputBytes: number;
  finished: boolean;
  initialPause: boolean;
  scriptUrls: Map<string, string>;
  timer: NodeJS.Timeout;
}

export async function startCodeBuildDebugSession(
  appRoot: string,
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
  actor: string,
  repoId: string,
  build: CodeBuildRecord,
  request: CodeDebugStartRequest
): Promise<CodeDebugSession> {
  reapExpiredSessions();
  const owner = debugOwner(tenant, actor);
  if (build.status !== "succeeded" || !build.artifact) {
    throw new Error("Function debugger requires a successful immutable build.");
  }
  const bundle = await readVerifiedCodeBuildBundle(
    build.artifact,
    createPlatformBlobStore(appRoot, storage)
  );
  const functionRequest = request.mode === "function" ? request : undefined;
  const testRequest = request.mode === "function" ? undefined : request;
  const mode = functionRequest ? "function" : "test";
  const sourcePath = testRequest
    ? normalizedPath(testRequest.testPath)
    : normalizedPath(functionRequest?.entrypoint || bundle.entrypoints[0] || "");
  const emittedPath = emittedTestPath(sourcePath);
  const executableFile = bundle.files.find((file) =>
    file.path === emittedPath && file.language === "javascript"
  );
  if (!executableFile || (mode === "function" && !bundle.entrypoints.includes(emittedPath))) {
    throw new Error(
      mode === "test"
        ? "Function debugger currently requires a TypeScript or JavaScript test in the verified artifact."
        : "Function debugger requires a TypeScript or JavaScript entrypoint in the verified artifact."
    );
  }
  const moduleSources = Object.fromEntries(bundle.files
    .filter((file) => file.language === "javascript")
    .map((file) => [file.path, file.content]));
  const worker = await launchDebugWorker(mode === "test" ? NODE_TEST_PROGRAM : NODE_WORKER_PROGRAM);
  const child = worker.child;
  let inspector: InspectorClient;
  try {
    inspector = worker.inspectorProxy
      ? await InspectorClient.connectProcess(worker.inspectorProxy)
      : await InspectorClient.connect(worker.inspectorUrl);
  } catch (error) {
    cleanupDebugWorker(worker);
    throw error;
  }
  const timestamp = new Date().toISOString();
  const snapshot: CodeDebugSession = {
    sessionId: randomUUID(),
    repoId,
    buildId: build.buildId,
    status: "starting",
    mode,
    ...(mode === "test" ? {
      testPath: sourcePath,
      ...(testRequest?.testName ? { testName: testRequest.testName } : {})
    } : {
      entrypoint: sourcePath,
      ...(functionRequest?.functionName ? { functionName: functionRequest.functionName } : {})
    }),
    breakpoints: normalizeBreakpoints(request.breakpoints),
    frames: [],
    logs: [],
    createdAt: timestamp,
    updatedAt: timestamp
  };
  const live: LiveDebugSession = {
    owner,
    snapshot,
    child,
    ...(worker.inspectorProxy ? { inspectorProxy: worker.inspectorProxy } : {}),
    ...(worker.container ? { container: worker.container } : {}),
    inspector,
    bundle,
    output: "",
    outputBytes: 0,
    finished: false,
    initialPause: true,
    scriptUrls: new Map(),
    timer: setTimeout(() => stopLiveSession(live, "Function debugger session expired."), SESSION_TTL_MS)
  };
  live.timer.unref?.();
  sessions.set(snapshot.sessionId, live);
  try {
    wireDebugSession(live);
    await inspector.send("Runtime.enable");
    await inspector.send("Debugger.enable");
    for (const breakpoint of snapshot.breakpoints) {
      const targetPath = emittedTestPath(breakpoint.path);
      const target = bundle.files.find((file) => file.path === targetPath && file.language === "javascript");
      if (!target) continue;
      const generated = generatedLocation(target.content, breakpoint.path, breakpoint.line);
      await inspector.send("Debugger.setBreakpointByUrl", {
        url: targetPath,
        lineNumber: Math.max(0, generated.line - 1),
        columnNumber: Math.max(0, generated.column)
      });
    }
    child.stdin.end(mode === "test"
      ? JSON.stringify({
          moduleSources,
          testPaths: [emittedPath],
          ...(testRequest?.testName ? { testName: testRequest.testName } : {})
        })
      : `${JSON.stringify({
          source: executableFile.content,
          moduleSources,
          entrypoint: emittedPath,
          functionName: functionRequest?.functionName,
          input: functionRequest?.input ?? {},
          timeoutMs: 15_000,
          streaming: false,
          webhookBroker: false,
          sourceHttpBroker: false,
          modelBroker: false,
          objectAggregateBroker: false,
          binaryResources: [],
          ontologyEdit: false,
          stagedWrite: false
        })}\n`);
    snapshot.status = "running";
    touch(snapshot);
    await inspector.send("Runtime.runIfWaitingForDebugger");
    return cloneSnapshot(snapshot);
  } catch (error) {
    sessions.delete(snapshot.sessionId);
    stopLiveSession(live, error instanceof Error ? error.message : String(error));
    throw error;
  }
}

export function getCodeBuildDebugSession(
  tenant: PlatformTenantScope,
  actor: string,
  sessionId: string
): CodeDebugSession {
  const live = requireSession(tenant, actor, sessionId);
  return cloneSnapshot(live.snapshot);
}

export async function commandCodeBuildDebugSession(
  tenant: PlatformTenantScope,
  actor: string,
  sessionId: string,
  command: CodeDebugCommand
): Promise<CodeDebugSession> {
  const live = requireSession(tenant, actor, sessionId);
  if (command === "stop") {
    stopLiveSession(live);
    return cloneSnapshot(live.snapshot);
  }
  if (command === "removeBreakpoints") {
    await live.inspector.send("Debugger.setBreakpointsActive", { active: false });
    live.snapshot.breakpoints = [];
    if (live.snapshot.status === "paused") await live.inspector.send("Debugger.resume");
  } else {
    const method = {
      resume: "Debugger.resume",
      stepOver: "Debugger.stepOver",
      stepInto: "Debugger.stepInto",
      stepOut: "Debugger.stepOut"
    }[command];
    if (live.snapshot.status !== "paused") {
      throw new Error("Function debugger is not paused.");
    }
    await live.inspector.send(method);
  }
  live.snapshot.status = "running";
  live.snapshot.frames = [];
  delete live.snapshot.activePath;
  delete live.snapshot.activeLine;
  touch(live.snapshot);
  return cloneSnapshot(live.snapshot);
}

export async function evaluateCodeBuildDebugSession(
  tenant: PlatformTenantScope,
  actor: string,
  sessionId: string,
  expression: string,
  frameId?: string
): Promise<CodeDebugEvaluateResponse> {
  const live = requireSession(tenant, actor, sessionId);
  if (live.snapshot.status !== "paused") throw new Error("Function debugger is not paused.");
  const selectedFrame = frameId ?? live.snapshot.frames[0]?.frameId;
  if (!selectedFrame) throw new Error("Function debugger has no selected frame.");
  const response = await live.inspector.send("Debugger.evaluateOnCallFrame", {
    callFrameId: selectedFrame,
    expression,
    generatePreview: true,
    returnByValue: true,
    silent: true
  });
  const exception = response.exceptionDetails as { text?: string } | undefined;
  if (exception) throw new Error(exception.text || "Debugger console expression failed.");
  return {
    result: remoteValue("result", response.result as Record<string, unknown> | undefined)
  };
}

function wireDebugSession(live: LiveDebugSession): void {
  live.inspector.on("Debugger.scriptParsed", (params) => {
    const scriptId = typeof params.scriptId === "string" ? params.scriptId : "";
    const url = typeof params.url === "string" ? params.url : "";
    if (scriptId) live.scriptUrls.set(scriptId, normalizedPath(url));
  });
  live.inspector.on("Debugger.paused", (params) => {
    void handlePaused(live, params).catch((error) => failLiveSession(live, error));
  });
  live.child.stdout.on("data", (chunk) => {
    const text = String(chunk);
    live.outputBytes += Buffer.byteLength(text);
    if (live.outputBytes > MAX_DEBUG_OUTPUT_BYTES) {
      failLiveSession(live, new Error("Function debugger output exceeded the permitted size."));
      return;
    }
    live.output += text;
    tryCompleteLiveSession(live);
  });
  live.child.stderr.on("data", () => {
    // Inspector lifecycle messages are intentionally not exposed as Function logs.
  });
  live.child.on("error", (error) => failLiveSession(live, error));
  live.child.on("close", () => finishLiveSession(live));
}

async function handlePaused(live: LiveDebugSession, params: Record<string, unknown>): Promise<void> {
  if (live.finished) return;
  if (live.initialPause) {
    live.initialPause = false;
    await live.inspector.send("Debugger.resume");
    return;
  }
  const callFrames = Array.isArray(params.callFrames) ? params.callFrames as InspectorCallFrame[] : [];
  const frames: CodeDebugFrame[] = [];
  for (const frame of callFrames.slice(0, 20)) {
    const variables: CodeDebugValue[] = [];
    for (const scope of frame.scopeChain.filter((item) => ["local", "closure"].includes(item.type)).slice(0, 3)) {
      if (!scope.object.objectId) continue;
      const properties = await live.inspector.send("Runtime.getProperties", {
        objectId: scope.object.objectId,
        ownProperties: true,
        accessorPropertiesOnly: false,
        generatePreview: true
      });
      const descriptors = Array.isArray(properties.result) ? properties.result as Array<Record<string, unknown>> : [];
      for (const descriptor of descriptors.slice(0, 50)) {
        variables.push(remoteValue(String(descriptor.name ?? ""), descriptor.value as Record<string, unknown> | undefined));
      }
    }
    const generatedPath = normalizedPath(frame.url || live.scriptUrls.get(frame.location.scriptId) || "");
    const source = live.bundle.files.find((file) => file.path === generatedPath);
    const original = source
      ? originalLocation(source.content, generatedPath, frame.location.lineNumber + 1, frame.location.columnNumber)
      : { path: generatedPath, line: frame.location.lineNumber + 1, column: frame.location.columnNumber + 1 };
    frames.push({
      frameId: frame.callFrameId,
      functionName: frame.functionName || "(anonymous)",
      path: original.path,
      line: original.line,
      column: original.column,
      variables
    });
  }
  live.snapshot.frames = frames;
  live.snapshot.activePath = frames[0]?.path;
  live.snapshot.activeLine = frames[0]?.line;
  live.snapshot.status = "paused";
  touch(live.snapshot);
}

function finishLiveSession(live: LiveDebugSession): void {
  if (live.finished) return;
  if (tryCompleteLiveSession(live)) return;
  live.finished = true;
  clearTimeout(live.timer);
  live.inspector.close();
  cleanupDebugContainer(live);
  if (live.snapshot.status !== "stopped") {
    live.snapshot.status = "failed";
    live.snapshot.error = "Function debugger returned an invalid result.";
  }
  live.snapshot.frames = [];
  delete live.snapshot.activePath;
  delete live.snapshot.activeLine;
  touch(live.snapshot);
}

function tryCompleteLiveSession(live: LiveDebugSession): boolean {
  if (live.finished || !live.output.trim()) return false;
  let result: {
    ok?: boolean;
    output?: unknown;
    error?: string;
    passed?: number;
    failed?: number;
    diagnostics?: CodeDiagnostic[];
    logs?: CodeDebugSession["logs"];
  };
  try {
    result = JSON.parse(live.output) as typeof result;
  } catch {
    return false;
  }
  live.finished = true;
  clearTimeout(live.timer);
  live.inspector.close();
  cleanupDebugContainer(live);
  live.snapshot.result = {
    passed: Number(result.passed) || 0,
    failed: Number(result.failed) || (result.ok === false ? 1 : 0),
    diagnostics: Array.isArray(result.diagnostics)
      ? result.diagnostics
      : result.ok === false
        ? [{ severity: "error", message: result.error || "Function live preview failed." }]
        : [],
    ...(result.ok === true ? { output: result.output } : {})
  };
  live.snapshot.logs = Array.isArray(result.logs) ? result.logs : [];
  live.snapshot.status = "completed";
  live.snapshot.frames = [];
  delete live.snapshot.activePath;
  delete live.snapshot.activeLine;
  touch(live.snapshot);
  return true;
}

function failLiveSession(live: LiveDebugSession, error: unknown): void {
  if (live.finished) return;
  live.snapshot.status = "failed";
  live.snapshot.error = error instanceof Error ? error.message : String(error);
  touch(live.snapshot);
  live.child.kill();
  cleanupDebugContainer(live);
}

function stopLiveSession(live: LiveDebugSession, error?: string): void {
  if (live.finished) return;
  live.snapshot.status = error ? "failed" : "stopped";
  if (error) live.snapshot.error = error;
  touch(live.snapshot);
  live.child.kill();
  cleanupDebugContainer(live);
}

function requireSession(
  tenant: PlatformTenantScope,
  actor: string,
  sessionId: string
): LiveDebugSession {
  reapExpiredSessions();
  const live = sessions.get(sessionId);
  if (!live || live.owner !== debugOwner(tenant, actor)) {
    throw new Error("Function debugger session was not found.");
  }
  return live;
}

function debugOwner(tenant: PlatformTenantScope, actor: string): string {
  const organizationId = tenant.organizationId?.trim();
  const spaceId = tenant.spaceId?.trim();
  const principal = actor.trim();
  if (!organizationId || !spaceId || !principal) {
    throw new Error("Function debugger requires explicit tenant scope and a verified principal.");
  }
  return `${organizationId}\u001f${spaceId}\u001f${principal}`;
}

function normalizeBreakpoints(values: CodeDebugBreakpoint[]): CodeDebugBreakpoint[] {
  const seen = new Set<string>();
  return values.flatMap((value) => {
    const path = normalizedPath(value.path);
    const line = Math.floor(value.line);
    const key = `${path}:${line}`;
    if (!path || line < 1 || seen.has(key)) return [];
    seen.add(key);
    return [{ path, line }];
  }).slice(0, 200);
}

function normalizedPath(value: string): string {
  return value.replaceAll("\\", "/").replace(/^\/+/, "");
}

function emittedTestPath(path: string): string {
  return normalizedPath(path).replace(/\.(?:tsx?|mts|cts)$/i, ".js");
}

function generatedLocation(content: string, sourcePath: string, line: number): { line: number; column: number } {
  const map = inlineSourceMap(content);
  if (!map) return { line, column: 0 };
  const consumer = new SourceMapConsumer(map);
  const source = consumer.sources.find((item) =>
    normalizedPath(item) === normalizedPath(sourcePath)
    || normalizedPath(sourcePath).endsWith(normalizedPath(item))
  ) ?? consumer.sources[0];
  const position = consumer.generatedPositionFor({
    source,
    line,
    column: 0,
    bias: SourceMapConsumer.LEAST_UPPER_BOUND
  });
  return {
    line: position.line || line,
    column: position.column || 0
  };
}

function originalLocation(
  content: string,
  generatedPath: string,
  line: number,
  column: number
): { path: string; line: number; column: number } {
  const map = inlineSourceMap(content);
  if (!map) return { path: generatedPath, line, column: column + 1 };
  const consumer = new SourceMapConsumer(map);
  const position = consumer.originalPositionFor({
    line,
    column,
    bias: SourceMapConsumer.GREATEST_LOWER_BOUND
  });
  const originalSource = normalizedPath(position.source || generatedPath);
  const originalPath = originalSource.includes("/") || !generatedPath.includes("/")
    ? originalSource
    : `${generatedPath.slice(0, generatedPath.lastIndexOf("/") + 1)}${originalSource}`;
  return {
    path: originalPath,
    line: position.line || line,
    column: (position.column ?? column) + 1
  };
}

function inlineSourceMap(content: string): {
  version: string;
  sources: string[];
  names: string[];
  mappings: string;
  sourcesContent?: string[];
} | undefined {
  const match = content.match(/sourceMappingURL=data:application\/json;base64,([A-Za-z0-9+/=]+)/);
  if (!match) return undefined;
  return JSON.parse(Buffer.from(match[1], "base64").toString("utf8")) as ReturnType<typeof inlineSourceMap>;
}

function remoteValue(name: string, value?: Record<string, unknown>): CodeDebugValue {
  if (!value) return { name, type: "undefined", value: undefined };
  const type = String(value.type ?? "unknown");
  const direct = value.value;
  return {
    name,
    type,
    ...(direct === null || ["string", "number", "boolean", "undefined"].includes(typeof direct)
      ? { value: direct }
      : {}),
    ...(typeof value.description === "string" ? { description: value.description } : {})
  };
}

function restrictedEnvironment(): NodeJS.ProcessEnv {
  const keys = ["PATH", "Path", "SystemRoot", "WINDIR", "TEMP", "TMP"];
  return Object.fromEntries(keys.flatMap((key) => process.env[key] ? [[key, process.env[key]]] : []));
}

async function launchDebugWorker(program: string): Promise<{
  child: ChildProcessWithoutNullStreams;
  inspectorUrl: string;
  inspectorProxy?: ChildProcessWithoutNullStreams;
  container?: { command: string; name: string };
}> {
  // Node's test runner owns this exact sentinel. Production never falls back to
  // executing repository code in the API process namespace.
  if (process.env.NODE_TEST_CONTEXT === "child-v8") {
    const child = spawn(process.execPath, [
      "--inspect-brk=127.0.0.1:0",
      "--max-old-space-size=128",
      "--disable-proto=delete",
      "-e",
      program
    ], {
      env: restrictedEnvironment(),
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"]
    });
    return { child, inspectorUrl: await waitForInspectorUrl(child) };
  }

  const { command, nodeImage } = requirePinnedNodeContainerRuntime();
  const containerName = `foundry-function-debug-${randomUUID()}`;
  const child = spawn(command, [
    "run",
    "--rm",
    "--interactive",
    "--name",
    containerName,
    "--network",
    "none",
    "--read-only",
    "--memory",
    "256m",
    "--memory-swap",
    "256m",
    "--pids-limit",
    "128",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges:true",
    "--tmpfs",
    "/tmp:rw,noexec,nosuid,nodev,size=64m",
    "--entrypoint",
    "node",
    nodeImage,
    "--inspect-brk=127.0.0.1:9229",
    "--max-old-space-size=128",
    "--disable-proto=delete",
    "-e",
    program
  ], {
    env: containerClientEnvironment(),
    shell: false,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"]
  });
  try {
    const inspectorUrl = await waitForInspectorUrl(child);
    const internalInspectorUrl = inspectorUrl.replace(/ws:\/\/[^/]+/, "ws://127.0.0.1:9229");
    const inspectorProxy = spawn(command, [
      "exec",
      "--interactive",
      containerName,
      "node",
      "-e",
      INSPECTOR_PROXY_PROGRAM,
      internalInspectorUrl
    ], {
      env: containerClientEnvironment(),
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"]
    });
    return {
      child,
      inspectorUrl: internalInspectorUrl,
      inspectorProxy,
      container: { command, name: containerName }
    };
  } catch (error) {
    child.kill();
    await forceRemoveContainer(command, containerName);
    throw error;
  }
}

function cleanupDebugContainer(live: LiveDebugSession): void {
  cleanupDebugWorker(live);
}

function cleanupDebugWorker(worker: {
  child: ChildProcessWithoutNullStreams;
  inspectorProxy?: ChildProcessWithoutNullStreams;
  container?: { command: string; name: string };
}): void {
  worker.inspectorProxy?.kill();
  worker.child.kill();
  if (worker.container) void forceRemoveContainer(worker.container.command, worker.container.name);
}

function waitForInspectorUrl(child: ChildProcessWithoutNullStreams): Promise<string> {
  return new Promise((resolve, reject) => {
    let stderr = "";
    const timer = setTimeout(() => {
      cleanup();
      child.kill();
      reject(new Error("Function debugger inspector did not start."));
    }, START_TIMEOUT_MS);
    const onData = (chunk: Buffer) => {
      stderr += String(chunk);
      const match = stderr.match(/Debugger listening on (ws:\/\/[^\s]+)/);
      if (!match) return;
      cleanup();
      resolve(match[1]);
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.stderr.off("data", onData);
      child.off("error", onError);
    };
    child.stderr.on("data", onData);
    child.on("error", onError);
  });
}

function touch(snapshot: CodeDebugSession): void {
  snapshot.updatedAt = new Date().toISOString();
}

function cloneSnapshot(snapshot: CodeDebugSession): CodeDebugSession {
  return structuredClone(snapshot);
}

function reapExpiredSessions(): void {
  const oldest = Date.now() - SESSION_TTL_MS;
  for (const [sessionId, live] of sessions) {
    if (Date.parse(live.snapshot.updatedAt) < oldest) {
      stopLiveSession(live, "Function debugger session expired.");
      sessions.delete(sessionId);
    }
  }
}

class InspectorClient {
  private nextId = 1;
  private readonly pending = new Map<number, {
    resolve: (value: Record<string, unknown>) => void;
    reject: (error: Error) => void;
  }>();
  private readonly listeners = new Map<string, Set<(params: Record<string, unknown>) => void>>();

  private constructor(
    private readonly sendMessage: (value: string) => void,
    private readonly closeTransport: () => void
  ) {}

  private receive(message: InspectorMessage): void {
    if (message.id) {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message || "Inspector command failed."));
      else pending.resolve(message.result ?? {});
      return;
    }
    if (!message.method) return;
    for (const listener of this.listeners.get(message.method) ?? []) {
      listener(message.params ?? {});
    }
  }

  private disconnected(): void {
    for (const pending of this.pending.values()) pending.reject(new Error("Function debugger inspector disconnected."));
    this.pending.clear();
  }

  static async connect(url: string): Promise<InspectorClient> {
    const socket = new WebSocket(url);
    const client = new InspectorClient(
      (value) => socket.send(value),
      () => socket.close()
    );
    socket.addEventListener("message", (event) => {
      client.receive(JSON.parse(String(event.data)) as InspectorMessage);
    });
    socket.addEventListener("close", () => client.disconnected());
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("Unable to connect to Function debugger inspector.")), { once: true });
    });
    return client;
  }

  static async connectProcess(proxy: ChildProcessWithoutNullStreams): Promise<InspectorClient> {
    const client = new InspectorClient(
      (value) => proxy.stdin.write(`${value}\n`),
      () => proxy.kill()
    );
    let buffer = "";
    let ready = false;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        proxy.kill();
        reject(new Error("Function debugger inspector proxy did not start."));
      }, START_TIMEOUT_MS);
      const fail = (error: Error) => {
        clearTimeout(timer);
        reject(error);
      };
      proxy.once("error", fail);
      proxy.once("close", (code) => {
        if (!ready) fail(new Error(`Function debugger inspector proxy exited with code ${code ?? "unknown"}.`));
        client.disconnected();
      });
      proxy.stderr.on("data", () => {
        // Docker exec and WebSocket lifecycle messages are not user Function logs.
      });
      proxy.stdout.on("data", (chunk) => {
        buffer += String(chunk);
        let newline = buffer.indexOf("\n");
        while (newline >= 0) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          if (line.trim()) {
            const message = JSON.parse(line) as InspectorMessage & { type?: string };
            if (message.type === "ready") {
              ready = true;
              clearTimeout(timer);
              resolve();
            } else {
              client.receive(message);
            }
          }
          newline = buffer.indexOf("\n");
        }
      });
    });
    return client;
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.sendMessage(JSON.stringify({ id, method, params }));
    });
  }

  on(method: string, listener: (params: Record<string, unknown>) => void): void {
    const current = this.listeners.get(method) ?? new Set();
    current.add(listener);
    this.listeners.set(method, current);
  }

  close(): void {
    this.closeTransport();
  }
}
