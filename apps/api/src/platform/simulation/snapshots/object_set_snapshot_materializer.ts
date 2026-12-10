import {captureSimulationSnapshotAdmission} from "./simulation_snapshot_admission.js";
import type {
  PlatformObjectSetAccessRequest,
  PlatformSavedObjectSetResponse
} from "#shared/objects";
import type { SimulationSnapshotReference } from "#shared/simulation";
import type { PlatformObjectService } from "../../../core/runtime/platform_runtime_services.js";
import type {
  SimulationSnapshotMaterializeInput,
  SimulationSnapshotMaterializer
} from "../runtime/simulation_adapters.js";
import { SimulationServiceError } from "../contracts/simulation_errors.js";
import {
  nowIso,
  responseClone,
  scopePatch
} from "../runtime/simulation_runtime_helpers.js";
import { simulationObjectSetAccess } from "../access/simulation_object_access.js";

export const OBJECT_SET_SIMULATION_SNAPSHOT_MATERIALIZER_ID = "object-set-snapshot-materializer";
export const OBJECT_SET_SIMULATION_SNAPSHOT_MATERIALIZER_VERSION = "1";

export interface ObjectSetSimulationSnapshotMaterializerOptions {
  materializerId?: string;
  materializerVersion?: string;
  objectIdsLimit?: number;
  objects: Pick<PlatformObjectService, "getSavedObjectSet">;
  now?: () => string;
  access?: PlatformObjectSetAccessRequest;
}

export function createObjectSetSimulationSnapshotMaterializer(
  options: ObjectSetSimulationSnapshotMaterializerOptions
): SimulationSnapshotMaterializer {
  return {
    mode: "object_set",
    async materialize(input) {
      return materializeObjectSetSimulationSnapshot(input, options);
    }
  };
}

export async function materializeObjectSetSimulationSnapshot(
  input: SimulationSnapshotMaterializeInput,
  options: ObjectSetSimulationSnapshotMaterializerOptions
): Promise<SimulationSnapshotReference> {
  if (!options.objects.getSavedObjectSet) {
    throw new SimulationServiceError("object set snapshot materializer requires getSavedObjectSet", 503);
  }
  const savedObjectSetId = input.snapshot?.sourceSavedObjectSetId ?? input.scenario.savedObjectSetId;
  if (!savedObjectSetId) {
    throw new SimulationServiceError("object_set snapshot materializer requires savedObjectSetId", 400);
  }

  const access = simulationObjectSetAccess({
    requestAccess: input.objectSetAccess,
    defaultAccess: options.access,
    scope: input.scope,
    actor: input.actor,
    mode: input.objectSetAccess?.mode ?? options.access?.mode ?? "use"
  });
  const saved = await options.objects.getSavedObjectSet(savedObjectSetId, access, {
    objectIdsLimit: boundedObjectIdsLimit(options.objectIdsLimit)
  });
  if (!saved) {
    throw new SimulationServiceError("saved object set not found", 404);
  }
  if (saved.access && !saved.access.ok) {
    throw new SimulationServiceError(saved.access.reason ?? "saved object set access denied", 403);
  }

  return captureSimulationSnapshotAdmission(objectSetSnapshotReference(input, saved, options), saved.objectSet, access, input.objectSetAccess);
}

function objectSetSnapshotReference(
  input: SimulationSnapshotMaterializeInput,
  response: PlatformSavedObjectSetResponse,
  options: ObjectSetSimulationSnapshotMaterializerOptions
): SimulationSnapshotReference {
  const generatedAt = options.now?.() ?? nowIso();
  const saved = response.objectSet;
  const objectCount = saved.objectIdsTotal ?? saved.total;
  const scoped = scopePatch(input.scope);
  const lineage = {
    ...(input.snapshot?.lineage ?? {}),
    source: "saved_object_set",
    sourceObjectSetId: saved.sourceObjectSetId,
    savedObjectSetId: saved.objectSetId,
    membershipVersion: saved.membershipVersion,
    lineageVersion: saved.lineageVersion,
    savedAt: saved.savedAt,
    updatedAt: saved.updatedAt,
    query: responseClone(saved.query),
    objectTypeId: saved.objectTypeId,
    objectIdsTotal: objectCount,
    objectIdsTotalMode: saved.objectIdsTotalMode,
    objectIdsHasMore: saved.objectIdsHasMore,
    materializer: options.materializerId ?? OBJECT_SET_SIMULATION_SNAPSHOT_MATERIALIZER_ID,
    materializerVersion: options.materializerVersion ?? OBJECT_SET_SIMULATION_SNAPSHOT_MATERIALIZER_VERSION,
    generatedAt,
    generatedBy: input.actor,
    scenarioId: input.scenario.scenarioId,
    runId: input.runId,
    ...(Object.keys(scoped).length ? { scope: scoped } : {}),
    ...(response.kernel?.lineage ? { kernelLineage: responseClone(response.kernel.lineage) } : {})
  };

  return responseClone({
    ...(input.snapshot ?? {}),
    snapshotId: input.snapshot?.snapshotId ?? `object-set-snapshot:${input.runId}:${saved.membershipVersion}`,
    sourceSavedObjectSetId: saved.objectSetId,
    objectCount,
    ontologyVersion: input.snapshot?.ontologyVersion ?? input.scenario.ontologyVersion,
    frozenAt: input.snapshot?.frozenAt ?? generatedAt,
    lineage
  });
}

function boundedObjectIdsLimit(value: number | undefined): number {
  if (value === undefined) return 100;
  if (!Number.isInteger(value) || value <= 0) {
    throw new SimulationServiceError("objectIdsLimit must be a positive integer", 400);
  }
  return Math.min(value, 500);
}
