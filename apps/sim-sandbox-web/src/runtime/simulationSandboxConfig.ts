export interface SimulationSandboxConfig {
  readonly apiBasePath: string;
  readonly ontologyVersion?: string;
  readonly pollIntervalMs: number;
  readonly requireReady?: boolean;
  readonly runId?: string;
  readonly savedObjectSetId?: string;
  readonly snapshotId?: string;
  readonly projectId?: string;
  readonly resourceId?: string;
  readonly resourceType?: string;
}

interface SimulationSandboxEnv {
  readonly [key: string]: string | boolean | undefined;
  readonly VITE_SIM_SANDBOX_API_BASE_PATH?: string | boolean;
  readonly VITE_SIM_SANDBOX_ONTOLOGY_VERSION?: string | boolean;
  readonly VITE_SIM_SANDBOX_POLL_INTERVAL_MS?: string | boolean;
  readonly VITE_SIM_SANDBOX_REQUIRE_READY?: string | boolean;
  readonly VITE_SIM_SANDBOX_RUN_ID?: string | boolean;
  readonly VITE_SIM_SANDBOX_SAVED_OBJECT_SET_ID?: string | boolean;
  readonly VITE_SIM_SANDBOX_SNAPSHOT_ID?: string | boolean;
  readonly VITE_SIM_SANDBOX_PROJECT_ID?: string | boolean;
  readonly VITE_SIM_SANDBOX_RESOURCE_ID?: string | boolean;
  readonly VITE_SIM_SANDBOX_RESOURCE_TYPE?: string | boolean;
}

export function resolveSimulationSandboxConfig(
  search = "",
  env: SimulationSandboxEnv = {}
): SimulationSandboxConfig {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const pollIntervalMs = positiveInteger(
    params.get("pollIntervalMs") ?? envText(env.VITE_SIM_SANDBOX_POLL_INTERVAL_MS),
    3000
  );

  return {
    apiBasePath: cleanPath(params.get("apiBasePath") ?? envText(env.VITE_SIM_SANDBOX_API_BASE_PATH) ?? "/api"),
    ontologyVersion: firstText(params.get("ontologyVersion"), envText(env.VITE_SIM_SANDBOX_ONTOLOGY_VERSION)),
    pollIntervalMs,
    requireReady: optionalBoolean(params.get("requireReady"), envText(env.VITE_SIM_SANDBOX_REQUIRE_READY)),
    runId: firstText(params.get("runId"), envText(env.VITE_SIM_SANDBOX_RUN_ID)),
    savedObjectSetId: firstText(params.get("savedObjectSetId"), envText(env.VITE_SIM_SANDBOX_SAVED_OBJECT_SET_ID)),
    snapshotId: firstText(params.get("snapshotId"), envText(env.VITE_SIM_SANDBOX_SNAPSHOT_ID)),
    projectId: firstText(params.get("projectId"), envText(env.VITE_SIM_SANDBOX_PROJECT_ID)),
    resourceId: firstText(params.get("resourceId"), envText(env.VITE_SIM_SANDBOX_RESOURCE_ID)),
    resourceType: firstText(params.get("resourceType"), envText(env.VITE_SIM_SANDBOX_RESOURCE_TYPE))
  };
}

export function simulationScopeQuery(config: Pick<SimulationSandboxConfig, "projectId" | "resourceId" | "resourceType">): string {
  const params = new URLSearchParams();
  appendText(params, "projectId", config.projectId);
  appendText(params, "resourceId", config.resourceId);
  appendText(params, "resourceType", config.resourceType);
  return params.toString();
}

function appendText(params: URLSearchParams, name: string, value?: string): void {
  if (value) params.set(name, value);
}

function firstText(...values: Array<string | null | undefined>): string | undefined {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

function envText(value: string | boolean | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function cleanPath(path: string): string {
  const trimmed = path.trim() || "/api";
  return trimmed.endsWith("/") && trimmed !== "/" ? trimmed.slice(0, -1) : trimmed;
}

function positiveInteger(value: string | null | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function optionalBoolean(...values: Array<string | null | undefined>): boolean | undefined {
  const value = firstText(...values)?.toLowerCase();
  if (value === "true" || value === "1" || value === "yes") return true;
  if (value === "false" || value === "0" || value === "no") return false;
  return undefined;
}
