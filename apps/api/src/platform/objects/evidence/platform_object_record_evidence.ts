import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import type { PlatformObjectRecord, PlatformObjectSetAccessRequest, PlatformObjectSetPrincipal } from "#shared/objects";
import { projectObjectEditDigest } from "../../projects/model/platform_project_object_edit_journal.js";
import { validateObjectSourceEvidenceProperties } from "../../../ontology/security/ontology_object_source_evidence.js";

export type ObjectRecordEvidenceContract = Pick<OntologyObjectTypeDefinition,
  "id" | "projectId" | "primaryKey" | "properties" | "dataSources" | "security">;
export interface PlatformObjectRecordEvidence {
  organizationId: string;
  spaceId: string;
  projectId: string;
  principal: PlatformObjectSetPrincipal;
  /** Current source rows constrain dependent semi-joins as well as their logs. */
  currentSources?: Record<string, { objectType: ObjectRecordEvidenceContract; dataSourceId: string;
    records: Record<string, Record<string, unknown>> }>;
  types: Record<string, {
    objectType: ObjectRecordEvidenceContract;
    dataSourceId: string;
    /** Pinned source/policy identity; also participates in saved-set cache identity. */
    revision: string;
    records: Record<string, Record<string, unknown>>;
  }>;
}

const tokenKey = Symbol("server-owned Object source evidence");
const evidenceByToken = new WeakMap<object, PlatformObjectRecordEvidence>();
type EvidenceAccess = PlatformObjectSetAccessRequest & { [tokenKey]?: object };

export function objectRecordEvidenceContract(object: OntologyObjectTypeDefinition): ObjectRecordEvidenceContract {
  return { id: object.id, projectId: object.projectId, primaryKey: object.primaryKey, properties: object.properties,
    dataSources: object.dataSources, security: object.security };
}

/** Only trusted server code can create this token. JSON request fields cannot
 * forge it; scope copies retain it, while release invalidates every copy. */
export function bindObjectRecordEvidence(access: PlatformObjectSetAccessRequest, evidence: PlatformObjectRecordEvidence): PlatformObjectSetAccessRequest {
  if (!authorityMatches(evidence, access)) throw new Error("Object source evidence authority mismatch");
  const json = JSON.stringify(evidence);
  if (Buffer.byteLength(json) > 2 * 1024 * 1024) throw new Error("Object source evidence exceeds the native security context budget");
  const token = {};
  const owned = JSON.parse(json) as PlatformObjectRecordEvidence;
  freeze(owned); evidenceByToken.set(token, owned);
  return { ...access, [tokenKey]: token } as EvidenceAccess;
}

export function objectRecordEvidenceFromAccess(access?: PlatformObjectSetAccessRequest): PlatformObjectRecordEvidence | undefined {
  const token = (access as EvidenceAccess | undefined)?.[tokenKey];
  const evidence = token && evidenceByToken.get(token);
  return evidence && authorityMatches(evidence, access) ? evidence : undefined;
}

export function releaseObjectRecordEvidence(access: PlatformObjectSetAccessRequest): void {
  const token = (access as EvidenceAccess)[tokenKey];
  if (token) evidenceByToken.delete(token);
}

export function objectRecordEvidenceForType(object: OntologyObjectTypeDefinition,
  principal: PlatformObjectSetPrincipal | undefined, evidence: PlatformObjectRecordEvidence | undefined) {
  if (!evidence?.principal?.id || !principal?.id || !evidence.organizationId || !evidence.spaceId || !evidence.projectId
    || !evidence.types || typeof evidence.types !== "object" || Array.isArray(evidence.types)
    || evidence.projectId !== object.projectId || projectObjectEditDigest(evidence.principal) !== projectObjectEditDigest(principal)
    || validateObjectSourceEvidenceProperties(object).length || !Object.hasOwn(evidence.types, object.id)) return;
  const entry = evidence.types[object.id]!;
  if (!entry || typeof entry !== "object" || typeof entry.revision !== "string" || !entry.revision.trim()
    || !entry.records || typeof entry.records !== "object" || Array.isArray(entry.records)
    || !entry.objectType || object.dataSources.length !== 1 || entry.dataSourceId !== object.dataSources[0]
    || projectObjectEditDigest(entry.objectType) !== projectObjectEditDigest(objectRecordEvidenceContract(object))) return;
  return entry;
}

export function objectRecordSourceEvidenceAllows(record: PlatformObjectRecord, object: OntologyObjectTypeDefinition,
  principal: PlatformObjectSetPrincipal | undefined, evidence: PlatformObjectRecordEvidence | undefined): boolean {
  if (evidence?.currentSources && Object.hasOwn(evidence.currentSources, object.id)) {
    const source = objectRecordCurrentSourceForType(object, principal, evidence);
    if (!source || record.source?.dataSourceId !== source.dataSourceId || record.objectTypeId !== object.id
      || String(record.properties[object.primaryKey] ?? "") !== record.objectId
      || !Object.hasOwn(source.records, record.objectId)
      || projectObjectEditDigest(record.properties) !== projectObjectEditDigest(source.records[record.objectId])) return false;
  }
  if (object.security?.sourceEvidence === undefined) return true;
  const entry = objectRecordEvidenceForType(object, principal, evidence);
  return Boolean(entry && record.objectTypeId === object.id && record.source?.dataSourceId === entry.dataSourceId
    && Object.hasOwn(entry.records, record.objectId)
    && String(record.properties[object.primaryKey] ?? "") === record.objectId
    && projectObjectEditDigest(record.properties) === projectObjectEditDigest(entry.records[record.objectId]));
}

export function objectRecordCurrentSourceForType(object: OntologyObjectTypeDefinition,
  principal: PlatformObjectSetPrincipal | undefined, evidence: PlatformObjectRecordEvidence | undefined) {
  const source = evidence?.currentSources && Object.hasOwn(evidence.currentSources, object.id)
    ? evidence.currentSources[object.id] : undefined;
  if (!source || !principal?.id || !evidence?.principal?.id || !evidence.organizationId || !evidence.spaceId
    || evidence.projectId !== object.projectId || projectObjectEditDigest(principal) !== projectObjectEditDigest(evidence.principal)
    || object.dataSources.length !== 1 || source.dataSourceId !== object.dataSources[0]
    || !source.records || typeof source.records !== "object" || Array.isArray(source.records)
    || projectObjectEditDigest(source.objectType ?? null) !== projectObjectEditDigest(objectRecordEvidenceContract(object))) return;
  return source;
}

function authorityMatches(evidence: PlatformObjectRecordEvidence, access?: PlatformObjectSetAccessRequest): boolean {
  return Boolean(evidence?.principal?.id && access?.principal?.id && access.organizationId && access.spaceId && access.projectId
    && evidence.organizationId === access.organizationId && evidence.spaceId === access.spaceId && evidence.projectId === access.projectId
    && projectObjectEditDigest(evidence.principal) === projectObjectEditDigest(access.principal));
}

function freeze(value: unknown): void {
  if (!value || typeof value !== "object") return;
  for (const child of Object.values(value)) freeze(child);
  Object.freeze(value);
}
