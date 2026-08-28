import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type {
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorDiscoverSourcesRequest,
  DataConnectionConnectorPreviewRecordsRequest,
  DataConnectionConnectorPreviewRecordsResponse,
  DataConnectionConnectorRunSyncRequest,
  DataConnectionConnectorTestConnectionRequest,
  DataConnectionConnectorTestConnectionResponse
} from "#shared/data-connection";
import { createCadBridgeProcessDispatch } from "./bridge.js";
import {
  CAD_TAKEOFF_CONNECTOR_ID,
  CAD_TAKEOFF_SOURCE_TYPE_ID,
  CAD_TAKEOFF_SUMMARY_SYNC_ID,
  CAD_TAKEOFF_SYNC_ID,
  createCadTakeoffConnectorServiceRuntime,
  objectRefFor
} from "./service.js";

const repoRoot = resolve(fileURLToPath(new URL("../../../../../", import.meta.url)));
const vendoredPython = resolve(repoRoot, ".codex-runtime", "cad-takeoff", "python", "Scripts", "python.exe");
const vendoredDwgread = resolve(repoRoot, ".codex-runtime", "cad-takeoff", "libredwg-0.14.8578-win64", "dwgread.exe");
const installedNativeGeometry = resolve(
  repoRoot, ".codex-runtime", "cad-takeoff", "native-build", "Release", "foundry-cad-geometry-kernel.exe"
);
const vendoredNativeGeometry = installedNativeGeometry;
const bridgePath = resolve(repoRoot, "apps", "connectors", "python", "cad_bridge", "bridge.py");
const corpusRoot = process.env.CAD_TEST_CORPUS_ROOT ? resolve(process.env.CAD_TEST_CORPUS_ROOT) : "";

const runtimeAvailable =
  process.platform === "win32"
  && existsSync(vendoredPython)
  && existsSync(bridgePath)
  && Boolean(corpusRoot)
  && existsSync(corpusRoot);
const dwgreadReady = existsSync(vendoredDwgread);
const nativeGeometryReady = existsSync(vendoredNativeGeometry);
const previousNativeGeometryPath = process.env.CAD_NATIVE_GEOMETRY_KERNEL_PATH;
if (nativeGeometryReady) process.env.CAD_NATIVE_GEOMETRY_KERNEL_PATH = vendoredNativeGeometry;

interface CorpusEntry {
  relativePath: string;
}

async function discoverSmallCorpus(): Promise<CorpusEntry[]> {
  const entries: CorpusEntry[] = [];
  const queue = [corpusRoot];
  while (queue.length && entries.length < 12) {
    const directory = queue.shift();
    if (!directory) break;
    let dirents;
    try {
      dirents = await readdir(directory, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of dirents) {
      if (entry.name.startsWith(".")) continue;
      const absolute = join(directory, entry.name);
      if (entry.isDirectory()) {
        queue.push(absolute);
        continue;
      }
      if (!entry.isFile()) continue;
      const extension = entry.name.slice(entry.name.lastIndexOf(".")).toLowerCase();
      if (extension !== ".dxf" && extension !== ".dwg") continue;
      const info = await stat(absolute);
      if (info.size <= 0 || info.size > 200 * 1024) continue;
      entries.push({ relativePath: absolute.slice(corpusRoot.length + 1).replaceAll("\\", "/") });
      if (entries.length >= 12) break;
    }
  }
  return entries.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
}

function request(value: Record<string, unknown>) {
  return {
    connectorId: CAD_TAKEOFF_CONNECTOR_ID,
    sourceTypeId: CAD_TAKEOFF_SOURCE_TYPE_ID,
    ...value
  };
}

const artifactRoot = await mkdtemp(join(tmpdir(), "foundry-cad-real-bridge-"));
let corpus: CorpusEntry[] = [];
let dxfDrawing: CorpusEntry | undefined;
let dwgDrawing: CorpusEntry | undefined;

after(async () => {
  await rm(artifactRoot, { recursive: true, force: true }).catch(() => {});
  if (previousNativeGeometryPath === undefined) delete process.env.CAD_NATIVE_GEOMETRY_KERNEL_PATH;
  else process.env.CAD_NATIVE_GEOMETRY_KERNEL_PATH = previousNativeGeometryPath;
});

describe("real CAD bridge service integration", { skip: runtimeAvailable ? false : "vendored python runtime or sample corpus is unavailable" }, () => {
  const config = {
    sourceRoot: corpusRoot,
    artifactRoot,
    bridgePath,
    pythonPath: vendoredPython,
    pythonArgs: [],
    dwgreadPath: dwgreadReady ? vendoredDwgread : undefined,
    previewLimit: 5,
    maxFiles: 100,
    maxSourceBytes: 4 * 1024 * 1024,
    timeoutMs: 180_000
  };

  before(async () => {
    corpus = await discoverSmallCorpus();
    dxfDrawing = corpus.find((entry) => entry.relativePath.toLowerCase().endsWith(".dxf"));
    dwgDrawing = corpus.find((entry) => entry.relativePath.toLowerCase().endsWith(".dwg"));
  });

  it("probes the real bridge with ezdxf and LibreDWG ready", async () => {
    const bridge = createCadBridgeProcessDispatch({ ...config });
    const service = createCadTakeoffConnectorServiceRuntime(config, { bridge });
    const testConnection = service.testConnection;
    assert.ok(testConnection);
    const tested = await testConnection(
      request({ operation: "testConnection" }) as DataConnectionConnectorTestConnectionRequest
    ) as DataConnectionConnectorTestConnectionResponse;
    assert.equal(tested.ok, true, JSON.stringify(tested.diagnostics));
    assert.equal(tested.status, dwgreadReady && nativeGeometryReady ? "ready" : "partial");
    assert.equal(tested.healthEvidence?.source.configured, true);
  });

  it("discovers real drawings of both formats without leaking absolute paths", async () => {
    const bridge = createCadBridgeProcessDispatch({ ...config });
    const service = createCadTakeoffConnectorServiceRuntime(config, { bridge });
    const discoverSources = service.discoverSources;
    assert.ok(discoverSources);
    const discovered = await discoverSources(
      request({ operation: "discoverSources", limit: 50 }) as DataConnectionConnectorDiscoverSourcesRequest
    ) as DataConnectionConnectorDiscoverSourcesResponse;
    assert.equal(discovered.ok, true);
    assert.ok(discovered.sources.some((source) => source.type === "cad_dxf"), JSON.stringify(discovered.sources.map((source) => source.type)));
    assert.ok(discovered.sources.some((source) => source.type === "cad_dwg") === dwgreadReady);
    for (const source of discovered.sources) {
      assert.ok(!source.objectRef.includes(corpusRoot), "absolute paths must never leak through object refs");
    }
  });

  it("previews bounded entity rows from a real drawing", async () => {
    assert.ok(dxfDrawing, "corpus must contain at least one small DXF");
    const bridge = createCadBridgeProcessDispatch({ ...config });
    const service = createCadTakeoffConnectorServiceRuntime(config, { bridge });
    const previewRecords = service.previewRecords;
    assert.ok(previewRecords);
    const previewed = await previewRecords(request({
      operation: "previewRecords",
      objectRef: objectRefFor(dxfDrawing.relativePath, "entities"),
      limit: 5
    }) as DataConnectionConnectorPreviewRecordsRequest) as DataConnectionConnectorPreviewRecordsResponse;
    assert.equal(previewed.ok, true, JSON.stringify(previewed.diagnostics));
    assert.ok(previewed.rows.length > 0);
    assert.ok(previewed.rows.length <= 5);
    for (const row of previewed.rows) {
      assert.equal(row.length, previewed.fields.length);
    }
    const geometryColumn = previewed.fields.findIndex((field) => field.name === "geometryJson");
    assert.ok(geometryColumn >= 0);
    const parsed = JSON.parse(previewed.rows[0]![geometryColumn]!);
    assert.equal(typeof parsed.type, "string");
  });

  it("validates a dry-run against the real parser without materializing artifacts", async () => {
    assert.ok(dxfDrawing);
    const bridge = createCadBridgeProcessDispatch({ ...config });
    const service = createCadTakeoffConnectorServiceRuntime(config, { bridge });
    const streamed = await service.runSyncStream!(request({
      operation: "runSync",
      syncIds: [CAD_TAKEOFF_SYNC_ID],
      objectRefs: [objectRefFor(dxfDrawing.relativePath)],
      dryRun: true
    }) as DataConnectionConnectorRunSyncRequest);
    assert.equal(streamed.response.ok, true, JSON.stringify(streamed.response));
    if (streamed.response.operation === "runSync") {
      const run = streamed.response.runs[0];
      assert.equal(run?.status, "completed", run?.detail);
      assert.equal(run?.dryRun, true);
      assert.match(run?.detail ?? "", /Validated/);
    }
    assert.deepEqual(streamed.artifacts, []);
  });

  it("materializes a verified takeoff summary from the real bridge", async () => {
    assert.ok(dxfDrawing);
    const bridge = createCadBridgeProcessDispatch({ ...config });
    const service = createCadTakeoffConnectorServiceRuntime(config, { bridge });
    const streamed = await service.runSyncStream!(request({
      operation: "runSync",
      syncIds: [CAD_TAKEOFF_SUMMARY_SYNC_ID],
      objectRefs: [objectRefFor(dxfDrawing.relativePath)],
      dryRun: false
    }) as DataConnectionConnectorRunSyncRequest);
    assert.equal(streamed.response.ok, true, JSON.stringify(streamed.response));
    if (streamed.response.operation !== "runSync") return;
    const run = streamed.response.runs[0];
    assert.equal(run?.status, "completed", run?.detail);
    assert.ok((run?.rows ?? 0) > 0);
    const summaryArtifact = run?.artifacts?.[0];
    assert.equal(summaryArtifact?.entityRef, "CadTakeoffSummary");
    assert.notEqual(summaryArtifact?.metadata?.artifactSha256 ?? "", "");
    const summaryFields = summaryArtifact?.fields;
    assert.ok(summaryFields);
    const rows = [];
    for await (const row of streamed.artifacts[0]!.rows) rows.push(row);
    assert.equal(rows.length, run?.rows);
    for (const row of rows) {
      assert.ok(row.rowKey);
      assert.ok(row.row);
      assert.equal(row.row.length, summaryFields.length);
    }
  });

  it("extracts every governed table from a real DWG through LibreDWG", { skip: dwgreadReady ? false : "dwgread binary unavailable" }, async () => {
    assert.ok(dwgDrawing, "corpus must contain at least one small DWG");
    const bridge = createCadBridgeProcessDispatch({ ...config });
    const service = createCadTakeoffConnectorServiceRuntime(config, { bridge });
    const streamed = await service.runSyncStream!(request({
      operation: "runSync",
      syncIds: [CAD_TAKEOFF_SYNC_ID],
      objectRefs: [objectRefFor(dwgDrawing!.relativePath)],
      dryRun: false
    }) as DataConnectionConnectorRunSyncRequest);
    assert.equal(streamed.response.ok, true);
    if (streamed.response.operation !== "runSync") return;
    const run = streamed.response.runs[0];
    assert.equal(run?.status, "completed", run?.detail);
    assert.deepEqual(run?.toolNames, ["cad.ezdxf.parse", "cad.libredwg.convert"]);
    assert.match(run?.materializationTarget?.displayName ?? "", /JSONL/);
    const externalArtifacts = Number(run?.artifacts?.[0]?.metadata?.externalArtifactCount ?? 0);
    assert.ok(externalArtifacts >= 20, `expected full table extraction, got ${externalArtifacts} artifacts`);
  });
});
