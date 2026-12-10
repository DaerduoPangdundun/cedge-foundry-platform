import { randomUUID } from "node:crypto";
import type {
  SimulationIsolationPolicy,
  SimulationProjectScope
} from "#shared/simulation";

export const SIMULATION_ISOLATION_POLICY: SimulationIsolationPolicy = {
  mode: "detached",
  externalWrites: "proposal_only",
  snapshotPolicy: "none"
};

export function nowIso(): string {
  return new Date().toISOString();
}

export function generatedId(prefix: string): string {
  return `${prefix}:${randomUUID()}`;
}

export function simulationObjectStateKey(objectTypeId: string, objectId: string): string {
  return JSON.stringify([objectTypeId, objectId]);
}

export function scopePatch(scope: SimulationProjectScope = {}): SimulationProjectScope {
  return {
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
    ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
    ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
  };
}

export function responseClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
