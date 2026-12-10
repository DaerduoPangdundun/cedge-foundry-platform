import {cadAc1018ReleaseProfileFromEnv} from "./runtime_ac1018_producer_identity.js";
import type {CadAc1018ProducerProfile} from "./bridge_dwg_ac1018_profile.js";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import type { CadProjectUnitPolicy } from "#shared/projects";
import type { CadBridgeRequest } from "./bridge_contract.js";
import { normalizeCadSourceDisplayRequest } from "./bridge_execution.js";

const DEFAULT_PREVIEW_LIMIT = 25;
const DEFAULT_MAX_FILES = 2_000;
const DEFAULT_MAX_SOURCE_BYTES = 512 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 120_000;
export const DEFAULT_MAX_CONCURRENT_BRIDGES = 3;

export interface CadTakeoffConnectorServiceConfig {
  /** Internal scene-payload consumer negotiation; supplied only by a trusted constructor. */
  sourceDisplayCapabilities?: CadBridgeRequest["sourceDisplayCapabilities"];
  /** Internal deployment configuration, never copied from an external connection/request DTO. */
  ac1018InlineProducer?: CadAc1018ProducerProfile;
  /** Supplied by the authorized project service; never inferred from source geometry. */
  projectUnitPolicy?: CadProjectUnitPolicy;
  sourceRoot?: string;
  artifactRoot: string;
  nativeRuntimePath: string;
  dwgreadPath?: string;
  previewLimit: number;
  maxFiles: number;
  maxSourceBytes: number;
  timeoutMs: number;
  /** Optional; defaults to DEFAULT_MAX_CONCURRENT_BRIDGES when omitted. */
  maxConcurrentBridges?: number;
  maxQueuedRequests?: number;
  /** Set false only for isolated tests or ephemeral runtimes. */
  persistentAgentCache?: boolean;
  /** Scene protocol for DXF/canonical DWG; other formats keep their own producer. */
  sceneVersion?: "cad-scene.v1" | "cad-scene.v2";
}

export function cadTakeoffServiceConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env
): CadTakeoffConnectorServiceConfig {
  const sourceRoot = firstEnv(env, "CAD_CONNECTOR_SOURCE_ROOT", "PLATFORM_CAD_CONNECTOR_SOURCE_ROOT");
  const artifactRoot = firstEnv(env, "CAD_CONNECTOR_ARTIFACT_ROOT", "PLATFORM_CAD_CONNECTOR_ARTIFACT_ROOT")
    ?? resolve(tmpdir(), "foundry-platform", "cad-artifacts");
  const ac1018InlineProducer=cadAc1018ReleaseProfileFromEnv(env);
  return {
    ...(ac1018InlineProducer?{ac1018InlineProducer}:{}),
    sceneVersion: cadProducerSceneVersion(firstEnv(env, "CAD_CONNECTOR_SCENE_VERSION", "PLATFORM_CAD_CONNECTOR_SCENE_VERSION")),
    sourceRoot,
    artifactRoot: resolve(artifactRoot),
    nativeRuntimePath: resolveNativeRuntimePath(firstEnv(
      env,
      "CAD_NATIVE_GEOMETRY_KERNEL_PATH",
      "PLATFORM_CAD_NATIVE_GEOMETRY_KERNEL_PATH"
    )),
    dwgreadPath: firstEnv(env, "CAD_CONNECTOR_DWGREAD_PATH", "PLATFORM_CAD_CONNECTOR_DWGREAD_PATH"),
    previewLimit: positiveInt(firstEnv(env, "CAD_CONNECTOR_PREVIEW_LIMIT"), DEFAULT_PREVIEW_LIMIT, 1, 200),
    maxFiles: positiveInt(firstEnv(env, "CAD_CONNECTOR_MAX_FILES"), DEFAULT_MAX_FILES, 1, 100_000),
    maxSourceBytes: positiveInt(firstEnv(env, "CAD_CONNECTOR_MAX_SOURCE_BYTES"), DEFAULT_MAX_SOURCE_BYTES, 1, 4 * 1024 * 1024 * 1024),
    timeoutMs: positiveInt(firstEnv(env, "CAD_CONNECTOR_TIMEOUT_MS"), DEFAULT_TIMEOUT_MS, 1_000, 15 * 60_000),
    maxConcurrentBridges: positiveInt(
      firstEnv(env, "CAD_CONNECTOR_MAX_CONCURRENT_BRIDGES", "PLATFORM_CAD_CONNECTOR_MAX_CONCURRENT_BRIDGES"),
      DEFAULT_MAX_CONCURRENT_BRIDGES,
      1,
      16
    ),
    maxQueuedRequests: positiveInt(firstEnv(env, "CAD_CONNECTOR_MAX_QUEUED_REQUESTS"), 32, 0, 1024),
    persistentAgentCache: !/^(0|false|no)$/i.test(firstEnv(
      env,
      "CAD_CONNECTOR_PERSISTENT_AGENT_CACHE",
      "PLATFORM_CAD_CONNECTOR_PERSISTENT_AGENT_CACHE"
    ) ?? "true")
  };
}

export function cadServiceConfigGaps(config: CadTakeoffConnectorServiceConfig): string[] {
  return [
    ...(!config.sourceRoot ? ["CAD_CONNECTOR_SOURCE_ROOT is required."] : []),
    ...(config.sourceRoot && !existsSync(config.sourceRoot) ? [`CAD source root does not exist: ${config.sourceRoot}`] : []),
    ...(!existsSync(config.nativeRuntimePath) ? [`CAD native runtime does not exist: ${config.nativeRuntimePath}`] : [])
  ];
}

function firstEnv(env: NodeJS.ProcessEnv, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

export function cadProducerSceneVersion(value: unknown): "cad-scene.v2" {
  if (value === undefined || value === "cad-scene.v2") return "cad-scene.v2";
  throw new Error("CAD_CONNECTOR_SCENE_VERSION must be cad-scene.v2 for the current producer.");
}

/** Validate new producers without changing caller-owned configuration or historical decoders. */
export function normalizeCadProducerConfig(config: CadTakeoffConnectorServiceConfig): CadTakeoffConnectorServiceConfig {
  const sceneVersion = cadProducerSceneVersion(config.sceneVersion);
  const negotiation = normalizeCadSourceDisplayRequest({ operation: "probe", sourceRoot: "",
    artifactRoot: config.artifactRoot, sceneVersion, sourceDisplayCapabilities: config.sourceDisplayCapabilities });
  return {
    ...config,
    ...(config.ac1018InlineProducer ? { ac1018InlineProducer: Object.freeze({ ...config.ac1018InlineProducer }) } : {}),
    ...(negotiation.sourceDisplayCapabilities === undefined ? {} : { sourceDisplayCapabilities: negotiation.sourceDisplayCapabilities }),
    sceneVersion,
    nativeRuntimePath: resolveNativeRuntimePath(config.nativeRuntimePath)
  };
}

function positiveInt(value: string | undefined, fallback: number, minimum: number, maximum: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= minimum && parsed <= maximum ? parsed : fallback;
}

function resolveNativeRuntimePath(configured: string | undefined): string {
  const path = configured?.trim();
  if (!path) throw new Error("CAD_NATIVE_GEOMETRY_KERNEL_PATH (or PLATFORM_CAD_NATIVE_GEOMETRY_KERNEL_PATH) is required.");
  return resolve(path);
}
