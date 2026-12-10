import { createHash } from "node:crypto";
import type {
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest
} from "#shared/objects";
import type { PlatformObjectService } from "../../../../core/runtime/services/platform_runtime_object_services.js";
import { SimulationServiceError } from "../../platform_simulation.js";
import {
  freezeSimulationObjectEvidence,
  type SimulationFrozenObjectEvidenceSet
} from "../../evidence/platform_simulation_object_evidence.js";
import {
  MARITIME_PORT_CALL_INPUT_VERSION,
  MARITIME_PORT_CALL_SCENARIO_PARAMETER,
  type MaritimeBerthPlan,
  type MaritimeDocumentScenario,
  type MaritimeEconomics,
  type MaritimePortCallDecisionScenario,
  type MaritimeQueueScenario,
  type MaritimeServiceScenario,
  type MaritimeTideWindow,
  type MaritimeVesselScenarioAssumptions,
  type MaritimeWeatherScenario,
  validateMaritimePortCallParameters
} from "./maritime_port_call_input.js";

const SOURCE_OBJECT_LIMIT = 500;
const ONTOLOGY_BINDING_SCHEMA = "platform.simulation-maritime-ontology-bindings/v1";
const ONTOLOGY_RELATION_ROLES = ["vessel", "arrival_port", "origin_location", "destination_location"] as const;

type MaritimePortCallOntologyRelationRole = typeof ONTOLOGY_RELATION_ROLES[number];

export interface MaritimePortCallOntologyBindingContract {
  readonly schemaVersion: typeof ONTOLOGY_BINDING_SCHEMA;
  readonly primaryObjectTypeId: string;
  readonly relations: readonly MaritimePortCallOntologyRelationBinding[];
}

export interface MaritimePortCallOntologyRelationBinding {
  readonly role: MaritimePortCallOntologyRelationRole;
  readonly propertyId: string;
  readonly fallbackPropertyId?: string;
  readonly linkTypeId: string;
  readonly targetObjectTypeId: string;
}

export interface MaritimePortCallScenarioPerturbations {
  readonly vesselAssumptions: MaritimeVesselScenarioAssumptions;
  readonly weather: MaritimeWeatherScenario;
  readonly berthPlan: MaritimeBerthPlan;
  readonly tideWindows: readonly MaritimeTideWindow[];
  readonly documents: MaritimeDocumentScenario;
  readonly services: MaritimeServiceScenario;
  readonly queue: MaritimeQueueScenario;
  readonly economics: MaritimeEconomics;
  readonly dataConfidenceScore: number;
  readonly minDataConfidenceScore: number;
}

export interface MaritimePortCallOntologyMaterializeRequest {
  readonly savedObjectSetId: string;
  readonly portCallId: string;
  readonly perturbations: MaritimePortCallScenarioPerturbations;
  readonly ontologyBindings: unknown;
  readonly evidenceBindings?: unknown;
  readonly objects: MaritimePortCallObjectReader;
  readonly objectSetAccess: PlatformObjectSetAccessRequest;
}

export interface MaritimePortCallObjectReader {
  readonly query: PlatformObjectService["query"];
  readonly get: PlatformObjectService["get"];
  readonly getSavedObjectSet: NonNullable<PlatformObjectService["getSavedObjectSet"]>;
}

export interface MaritimePortCallOntologyMaterialization {
  readonly scenario: MaritimePortCallDecisionScenario;
  readonly records: readonly PlatformObjectRecord[];
  readonly subject: {
    readonly objectTypeId: string;
    readonly objectId: string;
    readonly displayName: string;
  };
  readonly lineage: {
    readonly source: "saved_object_set";
    readonly sourceSavedObjectSetId: string;
    readonly membershipVersion: string;
    readonly frozenAt: string;
    readonly evidenceDigest: string;
    readonly materializationDigest: string;
    readonly objectRecordDigests: Readonly<Record<string, string>>;
    readonly relationshipEvidence: readonly MaritimePortCallRelationshipEvidence[];
    readonly ontologyBindingContract: {
      readonly schemaVersion: typeof ONTOLOGY_BINDING_SCHEMA;
      readonly source: "request_v1";
      readonly digest: string;
    };
    readonly observationEvidence?: SimulationFrozenObjectEvidenceSet;
  };
}

export interface MaritimePortCallRelationshipEvidence {
  readonly sourceObjectTypeId: string;
  readonly sourceObjectId: string;
  readonly role: MaritimePortCallOntologyRelationRole;
  readonly linkTypeId: string;
  readonly targetObjectTypeId: string;
  readonly targetObjectId: string;
}

export async function materializeMaritimePortCallScenario(
  request: MaritimePortCallOntologyMaterializeRequest
): Promise<MaritimePortCallOntologyMaterialization> {
  const savedObjectSetId = requiredText(request.savedObjectSetId, "savedObjectSetId");
  const portCallId = requiredText(request.portCallId, "portCallId");
  const ontologyBinding = resolveOntologyBindingContract(request.ontologyBindings);
  const savedObjectSetAccess: PlatformObjectSetAccessRequest = {
    ...request.objectSetAccess,
    scope: "project"
  };
  const saved = await request.objects.getSavedObjectSet!(savedObjectSetId, savedObjectSetAccess, {
    objectIdsLimit: SOURCE_OBJECT_LIMIT
  });
  if (!saved) throw new SimulationServiceError("maritime source Saved ObjectSet was not found", 404);
  if (saved.access && !saved.access.ok) {
    throw new SimulationServiceError(saved.access.reason ?? "maritime source Saved ObjectSet access denied", 403);
  }
  if (saved.objectSet.objectTypeId !== ontologyBinding.contract.primaryObjectTypeId) {
    throw new SimulationServiceError(`maritime source Saved ObjectSet must contain ${ontologyBinding.contract.primaryObjectTypeId} objects`, 422);
  }
  const portCall = saved.records.find((record) => (
    record.objectTypeId === ontologyBinding.contract.primaryObjectTypeId && record.objectId === portCallId
  ));
  if (!portCall) {
    throw new SimulationServiceError("selected maritime subject is not a member of the frozen Saved ObjectSet", 422);
  }

  const resolvedRelationships = ONTOLOGY_RELATION_ROLES.map((role) => (
    relatedId(portCall, ontologyBinding.contract.relations.find((relation) => relation.role === role)!)
  ));
  const [vessel, arrivalPort, originLocation, destinationLocation] = resolvedRelationships;
  const vesselId = vessel!.targetObjectId;
  const arrivalPortId = arrivalPort!.targetObjectId;
  const originLocationId = originLocation!.targetObjectId;
  const destinationLocationId = destinationLocation!.targetObjectId;
  const projectObjectAccess: PlatformObjectSetAccessRequest = {
    ...request.objectSetAccess,
    resourceId: undefined,
    resourceType: undefined,
    scope: "project"
  };
  const referenced = await Promise.all(resolvedRelationships.map((relationship) => (
    requiredObject(request.objects, relationship.targetObjectTypeId, relationship.targetObjectId, projectObjectAccess)
  )));
  const baselineRecords = uniqueRecords([portCall, ...referenced]);
  const objectRecordDigests = Object.fromEntries(baselineRecords.map((record) => [
    `${record.objectTypeId}:${record.objectId}`,
    recordVersion(record)
  ]));
  const frozenAt = new Date().toISOString();
  const eventTime = timestampText(portCall.properties.ata);
  const observationEvidence = await freezeSimulationObjectEvidence({
    bindings: request.evidenceBindings,
    objects: request.objects,
    access: projectObjectAccess,
    referenceAt: eventTime ?? frozenAt
  });
  const records = uniqueRecords([...baselineRecords, ...observationEvidence.records]);
  const relationshipEvidence: MaritimePortCallRelationshipEvidence[] = resolvedRelationships.flatMap((relationship) => (
    relationship.linkObserved
      ? [{
          sourceObjectTypeId: portCall.objectTypeId,
          sourceObjectId: portCall.objectId,
          role: relationship.role,
          linkTypeId: relationship.linkTypeId,
          targetObjectTypeId: relationship.targetObjectTypeId,
          targetObjectId: relationship.targetObjectId
        }]
      : []
  ));
  const scenario: MaritimePortCallDecisionScenario = {
    version: MARITIME_PORT_CALL_INPUT_VERSION,
    dataClass: "mixed_real_baseline_synthetic_scenario",
    baseline: {
      dataClass: "licensed_current_baseline",
      portCallId,
      vesselId,
      arrivalPortId,
      originLocationId,
      destinationLocationId,
      sourceSavedObjectSetId: savedObjectSetId,
      membershipVersion: saved.objectSet.membershipVersion,
      frozenAt,
      ...(eventTime ? { eventTime } : {})
    },
    ...(observationEvidence.entries.length ? { observedContext: observationEvidence.entries } : {}),
    vesselAssumptions: request.perturbations.vesselAssumptions,
    weather: request.perturbations.weather,
    berthPlan: request.perturbations.berthPlan,
    tideWindows: request.perturbations.tideWindows,
    documents: request.perturbations.documents,
    services: request.perturbations.services,
    queue: request.perturbations.queue,
    economics: request.perturbations.economics,
    governance: {
      licensedUseAllowed: licensedBaseline(baselineRecords),
      dataConfidenceScore: request.perturbations.dataConfidenceScore,
      minDataConfidenceScore: request.perturbations.minDataConfidenceScore,
      snapshotObjectVersions: objectRecordDigests,
      ...(observationEvidence.entries.length ? { observationEvidenceDigest: observationEvidence.digest } : {})
    }
  };
  const issues = validateMaritimePortCallParameters({
    [MARITIME_PORT_CALL_SCENARIO_PARAMETER]: scenario
  });
  if (issues.length) {
    throw new SimulationServiceError(`maritime scenario perturbations are invalid: ${issues.map((issue) => issue.code).join(",")}`, 422);
  }
  if (!scenario.governance.licensedUseAllowed) {
    throw new SimulationServiceError("maritime baseline is missing licensed data classification", 422);
  }
  const evidenceDigest = `sha256:${createHash("sha256").update(canonicalJson({
    inputVersion: MARITIME_PORT_CALL_INPUT_VERSION,
    sourceSavedObjectSetId: savedObjectSetId,
    membershipVersion: saved.objectSet.membershipVersion,
    selectedObjectId: portCallId,
    ontologyBindingDigest: ontologyBinding.digest,
    objectRecordDigests,
    relationshipEvidence,
    observationEvidenceDigest: observationEvidence.entries.length ? observationEvidence.digest : undefined
  })).digest("hex")}`;
  const materializationDigest = `sha256:${createHash("sha256").update(canonicalJson({
    evidenceDigest,
    perturbations: request.perturbations
  })).digest("hex")}`;
  return {
    scenario,
    records,
    subject: {
      objectTypeId: portCall.objectTypeId,
      objectId: portCall.objectId,
      displayName: portCall.displayName?.trim() || portCall.objectId
    },
    lineage: {
      source: "saved_object_set",
      sourceSavedObjectSetId: savedObjectSetId,
      membershipVersion: saved.objectSet.membershipVersion,
      frozenAt,
      evidenceDigest,
      materializationDigest,
      objectRecordDigests,
      relationshipEvidence,
      ontologyBindingContract: {
        schemaVersion: ONTOLOGY_BINDING_SCHEMA,
        source: ontologyBinding.source,
        digest: ontologyBinding.digest
      },
      ...(observationEvidence.entries.length ? { observationEvidence } : {})
    }
  };
}

async function requiredObject(
  objects: Pick<PlatformObjectService, "get">,
  objectTypeId: string,
  objectId: string,
  access: PlatformObjectSetAccessRequest
): Promise<PlatformObjectRecord> {
  const record = await objects.get(objectTypeId, objectId, access, { scope: "project" });
  if (!record) throw new SimulationServiceError(`referenced ${objectTypeId} object is unavailable: ${objectId}`, 422);
  return record;
}

function relatedId(
  record: PlatformObjectRecord,
  binding: MaritimePortCallOntologyRelationBinding
): {
  readonly targetObjectId: string;
  readonly targetObjectTypeId: string;
  readonly linkTypeId: string;
  readonly role: MaritimePortCallOntologyRelationRole;
  readonly linkObserved: boolean;
} {
  const propertyValue = text(record.properties[binding.propertyId])
    ?? (binding.fallbackPropertyId ? text(record.properties[binding.fallbackPropertyId]) : undefined);
  const linkValue = record.links?.[binding.linkTypeId]?.map(text).find((value): value is string => Boolean(value));
  const value = propertyValue ?? linkValue;
  if (!value) throw new SimulationServiceError(`maritime subject is missing required relation ${binding.role}`, 422);
  if (propertyValue && linkValue && propertyValue !== linkValue) {
    throw new SimulationServiceError(`maritime subject property and link disagree for ${binding.role}`, 422);
  }
  return {
    targetObjectId: value,
    targetObjectTypeId: binding.targetObjectTypeId,
    linkTypeId: binding.linkTypeId,
    role: binding.role,
    linkObserved: Boolean(linkValue)
  };
}

function uniqueRecords(records: readonly PlatformObjectRecord[]): PlatformObjectRecord[] {
  const unique = new Map<string, PlatformObjectRecord>();
  for (const record of records) unique.set(`${record.objectTypeId}:${record.objectId}`, record);
  return [...unique.values()];
}

function resolveOntologyBindingContract(value: unknown): {
  readonly contract: MaritimePortCallOntologyBindingContract;
  readonly source: "request_v1";
  readonly digest: string;
} {
  const candidate = value;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    throw new SimulationServiceError("ontologyBindings must be an object", 400);
  }
  const record = candidate as Record<string, unknown>;
  if (record.schemaVersion !== ONTOLOGY_BINDING_SCHEMA) {
    throw new SimulationServiceError(`ontologyBindings.schemaVersion must be ${ONTOLOGY_BINDING_SCHEMA}`, 400);
  }
  const primaryObjectTypeId = requiredUnknownText(record.primaryObjectTypeId, "ontologyBindings.primaryObjectTypeId");
  if (!Array.isArray(record.relations) || record.relations.length !== ONTOLOGY_RELATION_ROLES.length) {
    throw new SimulationServiceError(`ontologyBindings.relations must define exactly ${ONTOLOGY_RELATION_ROLES.length} roles`, 400);
  }
  const roles = new Set<string>();
  const linkTypeIds = new Set<string>();
  const relations = record.relations.map((item, index): MaritimePortCallOntologyRelationBinding => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new SimulationServiceError(`ontologyBindings.relations[${index}] must be an object`, 400);
    }
    const relation = item as Record<string, unknown>;
    const role = requiredUnknownText(relation.role, `ontologyBindings.relations[${index}].role`);
    if (!ONTOLOGY_RELATION_ROLES.includes(role as MaritimePortCallOntologyRelationRole) || roles.has(role)) {
      throw new SimulationServiceError(`ontologyBindings relation role ${role} is unknown or duplicated`, 400);
    }
    roles.add(role);
    const linkTypeId = requiredUnknownText(relation.linkTypeId, `ontologyBindings.relations[${index}].linkTypeId`);
    if (linkTypeIds.has(linkTypeId)) throw new SimulationServiceError(`ontologyBindings LinkType ${linkTypeId} is duplicated`, 400);
    linkTypeIds.add(linkTypeId);
    const fallbackPropertyId = optionalUnknownText(relation.fallbackPropertyId, `ontologyBindings.relations[${index}].fallbackPropertyId`);
    return {
      role: role as MaritimePortCallOntologyRelationRole,
      propertyId: requiredUnknownText(relation.propertyId, `ontologyBindings.relations[${index}].propertyId`),
      ...(fallbackPropertyId ? { fallbackPropertyId } : {}),
      linkTypeId,
      targetObjectTypeId: requiredUnknownText(relation.targetObjectTypeId, `ontologyBindings.relations[${index}].targetObjectTypeId`)
    };
  });
  for (const role of ONTOLOGY_RELATION_ROLES) {
    if (!roles.has(role)) throw new SimulationServiceError(`ontologyBindings relation role ${role} is missing`, 400);
  }
  const contract: MaritimePortCallOntologyBindingContract = {
    schemaVersion: ONTOLOGY_BINDING_SCHEMA,
    primaryObjectTypeId,
    relations
  };
  return {
    contract,
    source: "request_v1",
    digest: `sha256:${createHash("sha256").update(canonicalJson(contract)).digest("hex")}`
  };
}

function licensedBaseline(records: readonly PlatformObjectRecord[]): boolean {
  return records.every((record) => text(record.properties.dataClass)?.toLowerCase() === "licensed");
}

function recordVersion(record: PlatformObjectRecord): string {
  const digest = createHash("sha256").update(canonicalJson(record)).digest("hex");
  return `${record.updatedAt ?? "unversioned"}:${digest}`;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function requiredText(value: string, field: string): string {
  const normalized = value?.trim();
  if (!normalized) throw new SimulationServiceError(`${field} is required`, 400);
  return normalized;
}

function requiredUnknownText(value: unknown, field: string): string {
  const normalized = text(value);
  if (!normalized) throw new SimulationServiceError(`${field} is required`, 400);
  return normalized;
}

function optionalUnknownText(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  return requiredUnknownText(value, field);
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function timestampText(value: unknown): string | undefined {
  const candidate = text(value);
  return candidate && Number.isFinite(Date.parse(candidate)) ? candidate : undefined;
}
