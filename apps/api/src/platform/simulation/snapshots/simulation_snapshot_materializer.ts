import type {
  SimulationSnapshotReference
} from "#shared/simulation";
import type {
  SimulationSnapshotMaterializeInput,
  SimulationSnapshotMaterializer
} from "../runtime/simulation_adapters.js";
import { SimulationServiceError } from "../contracts/simulation_errors.js";
import {
  generatedId,
  nowIso,
  responseClone,
  scopePatch
} from "../runtime/simulation_runtime_helpers.js";

export const MANUAL_SIMULATION_SNAPSHOT_MATERIALIZER_ID = "manual-snapshot-materializer";
export const MANUAL_SIMULATION_SNAPSHOT_MATERIALIZER_VERSION = "1";

export interface ManualSimulationSnapshotMaterializerOptions {
  materializerId?: string;
  materializerVersion?: string;
  now?: () => string;
}

export function createManualSimulationSnapshotMaterializer(
  options: ManualSimulationSnapshotMaterializerOptions = {}
): SimulationSnapshotMaterializer {
  return {
    mode: "manual",
    async materialize(input) {
      return materializeManualSimulationSnapshot(input, options);
    }
  };
}

export function materializeManualSimulationSnapshot(
  input: SimulationSnapshotMaterializeInput,
  options: ManualSimulationSnapshotMaterializerOptions = {}
): SimulationSnapshotReference {
  const snapshot = input.snapshot;
  if (!snapshot) {
    throw new SimulationServiceError("manual snapshot materializer requires a snapshot request", 400);
  }

  const generatedAt = options.now?.() ?? nowIso();
  const frozenAt = normalizeSnapshotTimestamp(snapshot.frozenAt, "snapshot.frozenAt") ?? generatedAt;
  const baseLineage = snapshot.lineage ?? {};
  const scoped = scopePatch(input.scope);

  return responseClone({
    ...snapshot,
    snapshotId: snapshot.snapshotId ?? generatedId("simulation-snapshot"),
    sourceSavedObjectSetId: snapshot.sourceSavedObjectSetId ?? input.scenario.savedObjectSetId,
    objectCount: requiredSnapshotCount(snapshot.objectCount, "snapshot.objectCount"),
    linkCount: requiredSnapshotCount(snapshot.linkCount, "snapshot.linkCount"),
    ontologyVersion: snapshot.ontologyVersion ?? input.scenario.ontologyVersion,
    frozenAt,
    lineage: {
      ...baseLineage,
      source: baseLineage.source ?? "manual",
      materializer: options.materializerId ?? MANUAL_SIMULATION_SNAPSHOT_MATERIALIZER_ID,
      materializerVersion: options.materializerVersion ?? MANUAL_SIMULATION_SNAPSHOT_MATERIALIZER_VERSION,
      generatedBy: input.actor ?? baseLineage.generatedBy,
      generatedAt,
      scenarioId: input.scenario.scenarioId,
      runId: input.runId,
      ...(Object.keys(scoped).length ? { scope: scoped } : {})
    }
  });
}

function requiredSnapshotCount(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new SimulationServiceError(`${field} must be a non-negative integer`, 400);
  }
  return value;
}

function normalizeSnapshotTimestamp(value: string | undefined, field: string): string | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.valueOf())) {
    throw new SimulationServiceError(`${field} must be a valid ISO timestamp`, 400);
  }
  return parsed.toISOString();
}
