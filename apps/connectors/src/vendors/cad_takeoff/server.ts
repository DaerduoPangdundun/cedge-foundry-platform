import { pathToFileURL } from "node:url";
import { readdir, rm, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { createConnectorServiceRuntime } from "../../service_dispatch.js";
import { startConnectorServiceServer, type StartedConnectorServiceServer } from "../../service_server.js";
import { createCadBridgeProcessDispatch, type CadBridgeResponse } from "./bridge.js";
import {
  cadTakeoffServiceConfigFromEnv,
  createCadTakeoffConnectorServiceRuntime
} from "./service.js";

export async function startCadTakeoffConnectorService() {
  const config = cadTakeoffServiceConfigFromEnv();
  warnIfArtifactPathBudgetTight(config.artifactRoot);
  await sweepStaleConversionTemps(config.artifactRoot);
  const runtime = createConnectorServiceRuntime(createCadTakeoffConnectorServiceRuntime(config));
  const healthProbe = healthProbeDisabled()
    ? undefined
    : createCadTakeoffHealthProbe();
  return startConnectorServiceServer(runtime, {
    host: process.env.CAD_CONNECTOR_SERVICE_HOST ?? process.env.CONNECTOR_SERVICE_HOST ?? "127.0.0.1",
    port: integerEnv("CAD_CONNECTOR_SERVICE_PORT", "CONNECTOR_SERVICE_PORT") ?? 0,
    bearerToken: firstEnv("CAD_CONNECTOR_SERVICE_TOKEN", "PLATFORM_CAD_CONNECTOR_SERVICE_TOKEN"),
    healthProbe
  });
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
 * Deep readiness probe: runs the bridge `probe` operation (ezdxf import,
 * dwgread availability, artifact-root writability) with a short TTL cache so
 * /health reflects real runtime readiness instead of a static contract check.
 */
export function createCadTakeoffHealthProbe(
  env: NodeJS.ProcessEnv = process.env
): () => Promise<{ ok: boolean; details?: Record<string, unknown> }> {
  const config = cadTakeoffServiceConfigFromEnv(env);
  const dispatch = createCadBridgeProcessDispatch({
    pythonPath: config.pythonPath,
    pythonArgs: config.pythonArgs,
    bridgePath: config.bridgePath,
    timeoutMs: Math.min(config.timeoutMs, 15_000)
  });
  let cached: CachedHealthProbe | undefined;
  let inFlight: Promise<CachedHealthProbe> | undefined;
  return async () => {
    if (cached && Date.now() - cached.at < HEALTH_PROBE_TTL_MS) return cached.result;
    inFlight ??= (async () => {
      const response: CadBridgeResponse = await dispatch({
        operation: "probe",
        sourceRoot: config.sourceRoot ?? "",
        artifactRoot: config.artifactRoot,
        dwgreadPath: config.dwgreadPath,
        timeoutSeconds: 10
      }).finally(() => {
        inFlight = undefined;
      });
      const details = {
        ezdxfReady: response.ezdxfReady ?? null,
        ezdxfVersion: response.ezdxfVersion ?? null,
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
      // dwgread is optional for DXF-only deployments; ezdxf is not. A nearly
      // full artifact volume fails every future extraction, so report it early.
      const freeBytes = response.artifactRootFreeBytes;
      const diskExhausted = typeof freeBytes === "number"
        && freeBytes < minimumFreeArtifactBytes(env);
      return {
        at: Date.now(),
        result: {
          ok: response.ok === true
            && response.ezdxfReady === true
            && (response.nativeGeometryRequired !== true || response.nativeGeometryReady === true)
            && !diskExhausted,
          details
        }
      };
    })();
    cached = await inFlight;
    return cached.result;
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Surface async bugs instead of dying silently: stderr is captured in
  // logs/cad-takeoff-connector.err.log and the supervisor restarts on exit.
  process.on("unhandledRejection", (reason) => {
    console.error("[cad-takeoff] unhandled rejection:", reason);
  });
  process.on("uncaughtException", (error) => {
    console.error("[cad-takeoff] uncaught exception:", error);
    process.exitCode = 1;
  });
  const started = await startCadTakeoffConnectorService();
  console.log(`Open-source CAD connector service listening on ${started.url}`);
}
