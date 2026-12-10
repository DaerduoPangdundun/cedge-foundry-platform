import {readPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import type {SimulationSnapshotReference} from "#shared/simulation";
import type {PlatformSavedObjectSetRecord, PlatformObjectSetAccessRequest} from "#shared/objects";
const receipts = new WeakMap<SimulationSnapshotReference, {access: PlatformObjectSetAccessRequest; authorityPrincipal: PlatformObjectSetAccessRequest["principal"]; witness: ReturnType<typeof simulationObjectSetAdmissionWitness>}>();
export function simulationObjectSetAdmissionWitness(record: PlatformSavedObjectSetRecord) {
  return {objectSetId: record.objectSetId, sourceObjectSetId: record.sourceObjectSetId, objectTypeId: record.objectTypeId,
    membershipVersion: record.membershipVersion, lineageVersion: record.lineageVersion, savedAt: record.savedAt, updatedAt: record.updatedAt,
    query: record.query, total: record.objectIdsTotal ?? record.total};
}
/** Native producer receipt cannot be supplied by HTTP/JSON, copied lineage or a mode label. Never persisted. */
export function captureSimulationSnapshotAdmission(snapshot: SimulationSnapshotReference, record: PlatformSavedObjectSetRecord, access: PlatformObjectSetAccessRequest, originalAccess?: PlatformObjectSetAccessRequest) {
  const original = originalAccess && readPlatformModelAccessContext(originalAccess);
  receipts.set(snapshot, {access: {...access, principal: access.principal && structuredClone(access.principal)},
    authorityPrincipal: original && structuredClone(original.principal), witness: structuredClone(simulationObjectSetAdmissionWitness(record))});
  return snapshot;
}
export function transferSimulationSnapshotAdmission(source: SimulationSnapshotReference, target: SimulationSnapshotReference) {
  const receipt = receipts.get(source); if (receipt) receipts.set(target, receipt); return target;
}
export const simulationSnapshotAdmission = (snapshot: SimulationSnapshotReference) => receipts.get(snapshot);
