import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import type { GovernedExternalTaskSchedulingPolicy } from "./governed_external_task_service.js";
import type { GovernedExternalTaskAlertThresholds } from "#shared";

const DEFAULT_REGISTRY_PATH = "config/governed-external-tasks.json";

export function loadGovernedExternalTaskSchedulingPolicies(
  appRoot: string,
  registryPath = process.env.PLATFORM_GOVERNED_TASK_REGISTRY?.trim() || DEFAULT_REGISTRY_PATH
): GovernedExternalTaskSchedulingPolicy[] {
  const path = isAbsolute(registryPath) ? registryPath : resolve(appRoot, registryPath);
  return parseGovernedExternalTaskSchedulingPolicies(JSON.parse(readFileSync(path, "utf8")) as unknown);
}

export function loadGovernedExternalTaskAlertThresholds(
  appRoot: string,
  registryPath = process.env.PLATFORM_GOVERNED_TASK_REGISTRY?.trim() || DEFAULT_REGISTRY_PATH
): GovernedExternalTaskAlertThresholds {
  const path = isAbsolute(registryPath) ? registryPath : resolve(appRoot, registryPath);
  return parseGovernedExternalTaskAlertThresholds(JSON.parse(readFileSync(path, "utf8")) as unknown);
}

export function parseGovernedExternalTaskAlertThresholds(value: unknown): GovernedExternalTaskAlertThresholds {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("governed external task registry must be an object");
  }
  const registry = value as { kind?: unknown; version?: unknown; alerts?: unknown };
  if (registry.kind !== "governed_external_task_registry" || registry.version !== 1) {
    throw new Error("governed external task registry must use kind governed_external_task_registry and version 1");
  }
  if (!registry.alerts || typeof registry.alerts !== "object" || Array.isArray(registry.alerts)) {
    throw new Error("governed external task registry alerts must be an object");
  }
  const alerts = registry.alerts as Record<string, unknown>;
  return {
    workerHeartbeatStaleAfterMs: boundedThreshold(alerts.workerHeartbeatStaleAfterMs, "workerHeartbeatStaleAfterMs", 30_000, 24 * 60 * 60_000),
    queueAgeWarningMs: boundedThreshold(alerts.queueAgeWarningMs, "queueAgeWarningMs", 60_000, 7 * 24 * 60 * 60_000)
  };
}

function boundedThreshold(value: unknown, label: string, min: number, max: number): number {
  if (!Number.isInteger(value) || Number(value) < min || Number(value) > max) {
    throw new Error(`${label} must be an integer between ${min} and ${max}`);
  }
  return Number(value);
}

export function parseGovernedExternalTaskSchedulingPolicies(value: unknown): GovernedExternalTaskSchedulingPolicy[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("governed external task registry must be an object");
  }
  const registry = value as { kind?: unknown; version?: unknown; tasks?: unknown };
  if (registry.kind !== "governed_external_task_registry" || registry.version !== 1 || !Array.isArray(registry.tasks)) {
    throw new Error("governed external task registry must use kind governed_external_task_registry, version 1, and a tasks array");
  }
  const seen = new Set<string>();
  return registry.tasks.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error("governed external task registry entries must be objects");
    }
    const task = entry as { id?: unknown; maxConcurrentRuns?: unknown; claimEnabled?: unknown };
    if (typeof task.id !== "string" || !/^[a-zA-Z0-9_.:/-]+$/.test(task.id)) {
      throw new Error("governed external task registry task id is invalid");
    }
    if (seen.has(task.id)) throw new Error(`duplicate governed external task id: ${task.id}`);
    seen.add(task.id);
    const maxConcurrentRuns = task.maxConcurrentRuns ?? 1;
    if (!Number.isInteger(maxConcurrentRuns) || Number(maxConcurrentRuns) < 1 || Number(maxConcurrentRuns) > 32) {
      throw new Error(`maxConcurrentRuns for ${task.id} must be an integer between 1 and 32`);
    }
    if (task.claimEnabled !== undefined && typeof task.claimEnabled !== "boolean") {
      throw new Error(`claimEnabled for ${task.id} must be a boolean`);
    }
    return {
      taskId: task.id,
      maxConcurrentRuns: Number(maxConcurrentRuns),
      ...(task.claimEnabled === false ? { claimEnabled: false } : {})
    };
  });
}
