import type { ResolvedPlatformTenantScope } from "../../../platform/tenancy/platform_tenant_scope.js";

const positive = (key: string, fallback: number, min: number, max: number) => {
  const raw = process.env[key]?.trim(); if (!raw) return fallback;
  if (!/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) < min || Number(raw) > max) throw new Error(`${key} is outside its supported range`);
  return Number(raw);
};
export function pipelineBuildWorkerConfig() {
  const raw = process.env.PLATFORM_PIPELINE_BUILD_WORKER_ENABLED?.trim().toLowerCase();
  if (raw && !["true", "1", "false", "0"].includes(raw)) throw new Error("PLATFORM_PIPELINE_BUILD_WORKER_ENABLED must be true or false");
  return { enabled: raw !== "false" && raw !== "0", intervalMs: positive("PLATFORM_PIPELINE_BUILD_WORKER_INTERVAL_MS", 1000, 100, 3600000),
    maxJobsPerTick: positive("PLATFORM_PIPELINE_BUILD_WORKER_MAX_JOBS_PER_TICK", 5, 1, 100) };
}
export function pipelineBuildWorkerTenants(fallback: ResolvedPlatformTenantScope): ResolvedPlatformTenantScope[] {
  const raw = process.env.PLATFORM_PIPELINE_BUILD_WORKER_TENANTS_JSON;
  let value: unknown;
  try { value = raw === undefined ? [fallback] : JSON.parse(raw); } catch { throw new Error("Invalid Pipeline build worker tenant configuration"); }
  if (!Array.isArray(value) || !value.length || value.length > 100 || value.some(item => !item || typeof item !== "object" || Array.isArray(item)
    || Object.keys(item).length !== 2 || !["organizationId", "spaceId"].every(key => typeof item[key] === "string" && item[key].trim() === item[key] && item[key].length > 0 && item[key].length <= 200))) {
    throw new Error("Pipeline build workers require an explicit bounded tenant allowlist");
  }
  return [...new Map((value as ResolvedPlatformTenantScope[]).map(tenant => [JSON.stringify([tenant.organizationId, tenant.spaceId]), { organizationId: tenant.organizationId, spaceId: tenant.spaceId }])).values()];
}
