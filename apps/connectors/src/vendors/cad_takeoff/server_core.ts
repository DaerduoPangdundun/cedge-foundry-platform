import { pathToFileURL, fileURLToPath } from "node:url";
import { readdir, rm, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { createConnectorServiceRuntime } from "../../service_dispatch.js";
import { startConnectorServiceServer, type StartedConnectorServiceServer } from "../../service_server.js";
import { createCadNativeRuntimeProcessDispatch, type CadBridgeResponse } from "./bridge.js";
import releaseContract from "./cad_release_contract.json" with { type: "json" };
import { CAD_TABLES } from "./service_manifest.js";
import { createTransientCadUploadHandler } from "./transient_upload.js";
import {createBuildingModelHandler} from "./modeling/http.js";
import {createCadDrawingRepairHandler} from "./drawing_repair_http.js";
import {createCadModelMcpHandler} from "./modeling/mcp.js";
import {createCadModelWorkbenchHandler,CAD_MODEL_WORKBENCH_PATHS} from "./modeling/workbench.js";
import { assessCadRuntimeContract } from "./runtime_readiness.js";
import {probeCadArtifactStorage,type CadArtifactStorageProbe} from "./artifact_storage_probe.js";
import { createCadReleaseIdentityProbe } from "./runtime_release_identity.js";
import { withCadHttpExecution } from "./bridge_execution.js";
import {createPdfWorkbenchHandler} from "./pdf/http.js";
import {openNativePdfService} from "./pdf/native_service.js";
import type {PdfAuthenticatedHandler} from "./pdf/types.js";
import {
  cadTakeoffServiceConfigFromEnv,
  createCadTakeoffConnectorServiceRuntime
} from "./service.js";

interface CadPdfComposition {
  open?: typeof openNativePdfService;
  workbenchHtml?: string;
}

async function startCadTakeoffConnectorService(entryPath: string, pdf: CadPdfComposition) {
  const config = cadTakeoffServiceConfigFromEnv();
  const bearerToken = firstEnv("CAD_CONNECTOR_SERVICE_TOKEN", "PLATFORM_CAD_CONNECTOR_SERVICE_TOKEN");
  const modelingEnabled=process.env.CAD_MODELING_ENABLED==="true";
  const modeling=createBuildingModelHandler({enabled:modelingEnabled,bearerToken});
  const drawingRepair=createCadDrawingRepairHandler(bearerToken);
  const sources=createTransientCadUploadHandler(config,undefined,{modelingEnabled});
  const cadMcp=createCadModelMcpHandler({enabled:modelingEnabled,bearerToken,sources});
  const workbench=createCadModelWorkbenchHandler();
  const releaseProbe = createCadReleaseIdentityProbe({entryPath,nativeRuntimePath:config.nativeRuntimePath,dwgreadPath:config.dwgreadPath,ac1018InlineProducer:config.ac1018InlineProducer});
  const releaseIdentity = await releaseProbe();
  if(releaseIdentity.required && (!releaseIdentity.verified || healthProbeDisabled()))
    throw new Error("Pinned CAD release cannot start without a valid identity and enabled health probe: "+(releaseIdentity.error??"health probe disabled"));
  const storage=await probeCadArtifactStorage(config.artifactRoot);
  if(!storage.ok)throw new Error(`CAD artifact storage is incompatible: ${storage.operation} (${storage.errorCode}). Use storage that supports exclusive file copy and atomic rename.`);
  warnIfArtifactPathBudgetTight(config.artifactRoot);
  await sweepStaleConversionTemps(config.artifactRoot);
  const runtime = createConnectorServiceRuntime(createCadTakeoffConnectorServiceRuntime(config));
  const healthProbe = healthProbeDisabled()
    ? undefined
    : createCadTakeoffHealthProbe(entryPath, process.env, releaseProbe);
  const pdfService = await (pdf.open ?? openNativePdfService)(bearerToken);
  const pdfWorkbench = pdfService && pdf.workbenchHtml !== undefined ? createPdfWorkbenchHandler(pdf.workbenchHtml) : undefined;
  let started: StartedConnectorServiceServer;
  try {
    started = await startConnectorServiceServer(runtime, {
    host: process.env.CAD_CONNECTOR_SERVICE_HOST ?? process.env.CONNECTOR_SERVICE_HOST ?? "127.0.0.1",
    port: integerEnv("CAD_CONNECTOR_SERVICE_PORT", "CONNECTOR_SERVICE_PORT") ?? 0,
    bearerToken,
    publicPaths:[...(pdfWorkbench?["/pdf/workbench","/"]:[]),...(modelingEnabled?CAD_MODEL_WORKBENCH_PATHS:[])],
    publicHandler:composeCadAuthenticatedHandlers(modelingEnabled?workbench:undefined,pdfWorkbench??(async()=>false)),
    healthProbe,
    withRequestExecution: (request, response, invoke) => withCadHttpExecution(request, response, config.timeoutMs, invoke),
    authenticatedHandler: composeCadAuthenticatedHandlers(cadMcp,composeCadAuthenticatedHandlers(modeling,composeCadAuthenticatedHandlers(drawingRepair,composeCadAuthenticatedHandlers(pdfService?.handle,sources))))
    });
  } catch (error) {
    await pdfService?.close();
    throw error;
  }
  return {...started, close: async () => {
    // Stop new sockets and cancel/drain PDF jobs together. The PDF close promise
    // does not settle while its owned native child remains alive.
    const results = await Promise.allSettled([cadMcp.close(),sources.close(),started.close(),pdfService?.close()]);
    const failed = results.find(result => result.status === "rejected");
    if (failed?.status === "rejected") throw failed.reason;
  }};
}

/** The enclosing HTTP server authenticates before either route family runs. */
export function composeCadAuthenticatedHandlers(
  pdf: PdfAuthenticatedHandler | undefined,
  cad: PdfAuthenticatedHandler
): PdfAuthenticatedHandler {
  return async (request, response) => await pdf?.(request, response) || await cad(request, response);
}

const STALE_TEMP_MS = 24 * 60 * 60 * 1000;

/**
 * Orphaned `.pid.tmp` files appear when an interpreter is hard-killed mid
 * conversion; they are pure garbage and can accumulate into real disk pressure
 * on long-lived deployments. Sweep entries older than a day at startup.
 */
export async function sweepStaleConversionTemps(artifactRoot: string): Promise<number> {
  const cacheDir = resolve(artifactRoot, "_normalized_dxf");
  let removed = 0;
  try {
    for (const entry of await readdir(cacheDir)) {
      if (!entry.endsWith(".tmp") || !entry.startsWith(".")) continue;
      const fullPath = resolve(cacheDir, entry);
      try {
        const info = await stat(fullPath);
        if (Date.now() - info.mtimeMs < STALE_TEMP_MS) continue;
        await rm(fullPath, { force: true });
        removed += 1;
      } catch {
        // in-use or vanished between listing and stat; leave it alone
      }
    }
  } catch {
    return 0;
  }
  if (removed > 0) console.warn(`[cad-takeoff] swept ${removed} stale conversion temp file(s) older than 24h.`);
  return removed;
}

// Worst-case artifact key adds ~110 chars: /<2>/<64>/<16>/<table>.jsonl plus a
// dot-prefixed pid temp. Windows consumers without long-path awareness start
// failing with ENOENT past 260 chars, so surface the risk at startup.
const ARTIFACT_PATH_BUDGET_CHARS = 110;
const WINDOWS_MAX_PATH = 260;

export function warnIfArtifactPathBudgetTight(artifactRoot: string): boolean {
  const projected = resolve(artifactRoot).length + ARTIFACT_PATH_BUDGET_CHARS;
  if (projected < WINDOWS_MAX_PATH) return false;
  console.warn(
    `[cad-takeoff] artifact root path budget is tight: root+artifact may exceed ${WINDOWS_MAX_PATH} chars ` +
    `(projected ${projected}). Set CAD_CONNECTOR_ARTIFACT_ROOT to a shorter path.`
  );
  return true;
}

const HEALTH_PROBE_TTL_MS = 30_000;

interface CachedHealthProbe {
  at: number;
  result: { ok: boolean; details?: Record<string, unknown> };
}

/**
 * Deep readiness probe: runs the native C++ `probe` operation (runtime,
 * dwgread availability, artifact-root writability) with a short TTL cache so
 * /health reflects real runtime readiness instead of a static contract check.
 */
function createCadTakeoffHealthProbe(
  entryPath: string,
  env: NodeJS.ProcessEnv = process.env,
  releaseProbe?: ReturnType<typeof createCadReleaseIdentityProbe>,
  storageProbe:(root:string)=>Promise<CadArtifactStorageProbe>=probeCadArtifactStorage
): () => Promise<{ ok: boolean; details?: Record<string, unknown> }> {
  const config = cadTakeoffServiceConfigFromEnv(env);
  const identityProbe=releaseProbe??createCadReleaseIdentityProbe({env,entryPath,nativeRuntimePath:config.nativeRuntimePath,dwgreadPath:config.dwgreadPath,ac1018InlineProducer:config.ac1018InlineProducer});
  const dispatch = createCadNativeRuntimeProcessDispatch({
    executablePath: config.nativeRuntimePath,
    timeoutMs: Math.min(config.timeoutMs, 15_000)
  });
  let cached: CachedHealthProbe | undefined;
  let inFlight: Promise<CachedHealthProbe> | undefined;
  return async () => {
    const releaseIdentity=await identityProbe();
    const withIdentity=(result:CachedHealthProbe["result"])=>({...result,
      ok:result.ok && (!releaseIdentity.required || releaseIdentity.verified),details:{...result.details,releaseIdentity}});
    if (cached && Date.now() - cached.at < HEALTH_PROBE_TTL_MS) return withIdentity(cached.result);
    inFlight ??= (async () => {
      const response: CadBridgeResponse = await dispatch({
        operation: "probe",
        sourceRoot: config.sourceRoot ?? "",
        artifactRoot: config.artifactRoot,
        dwgreadPath: config.dwgreadPath,
        timeoutSeconds: 10
      });
      const artifactStorage=await storageProbe(config.artifactRoot);
      const runtimeContract = assessCadRuntimeContract(response, releaseContract, CAD_TABLES);
      const details = {
        ...runtimeContract,
        artifactStorage,
        dwgreadReady: response.dwgreadReady ?? null,
        dwgreadVersion: response.dwgreadVersion ?? null,
        nativeGeometryReady: response.nativeGeometryReady ?? null,
        nativeGeometryRequired: response.nativeGeometryRequired ?? null,
        nativeGeometryVersion: response.nativeGeometryVersion ?? null,
        documentBackendPolicy: response.documentBackendPolicy ?? null,
        degradedDocumentBackendAllowed: response.degradedDocumentBackendAllowed ?? null,
        artifactRootFreeBytes: response.artifactRootFreeBytes ?? null,
        ...(response.error?.message ? { error: response.error.message } : {})
      };
      // dwgread is optional for DXF-only deployments. A nearly
      // full artifact volume fails every future extraction, so report it early.
      const freeBytes = response.artifactRootFreeBytes;
      const diskExhausted = typeof freeBytes === "number"
        && freeBytes < minimumFreeArtifactBytes(env);
      return {
        at: Date.now(),
        result: {
          ok: response.ok === true
            && response.runtimeLanguage === "C++20"
            && response.nativeGeometryReady === true
            && runtimeContract.runtimeContractValid
            && artifactStorage.ok
            && !diskExhausted,
          details
        }
      };
    })().finally(()=>{inFlight=undefined;});
    cached = await inFlight;
    return withIdentity(cached.result);
  };
}

const DEFAULT_MIN_FREE_ARTIFACT_BYTES = 512 * 1024 * 1024;

export function minimumFreeArtifactBytes(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number.parseInt(env.CAD_CONNECTOR_MIN_FREE_BYTES ?? env.PLATFORM_CAD_CONNECTOR_MIN_FREE_BYTES ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_MIN_FREE_ARTIFACT_BYTES;
}

function healthProbeDisabled(): boolean {
  return /^(1|true|yes)$/i.test(process.env.CAD_CONNECTOR_HEALTH_PROBE_DISABLED ?? "");
}

function firstEnv(...names: string[]): string | undefined {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

function integerEnv(...names: string[]): number | undefined {
  for (const name of names) {
    const value = process.env[name];
    if (!value) continue;
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return undefined;
}

export function createCadTakeoffServerEntryPoint(moduleUrl: string, pdf: CadPdfComposition = {}) {
  const entryPath = fileURLToPath(moduleUrl);
  const start = () => startCadTakeoffConnectorService(entryPath, pdf);
  return {
    start,
    createHealthProbe: (
      env?: NodeJS.ProcessEnv,
      releaseProbe?: ReturnType<typeof createCadReleaseIdentityProbe>,
      storageProbe?: (root: string) => Promise<CadArtifactStorageProbe>
    ) => createCadTakeoffHealthProbe(entryPath, env, releaseProbe, storageProbe),
    async startIfMain() {
      if (!process.argv[1] || moduleUrl !== pathToFileURL(process.argv[1]).href) return;
      process.on("unhandledRejection", (reason) => console.error("[cad-takeoff] unhandled rejection:", reason));
      process.on("uncaughtException", (error) => {
        console.error("[cad-takeoff] uncaught exception:", error);
        process.exitCode = 1;
      });
      const started = await start();
      console.log(`Open-source CAD connector service listening on ${started.url}`);
    }
  };
}
