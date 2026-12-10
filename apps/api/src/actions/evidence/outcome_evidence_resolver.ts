import { createHash } from "node:crypto";
import type { PlatformObjectRecord, PlatformObjectSetAccessRequest } from "#shared/objects";
import type { WriteOutcomeObservationSource } from "#shared/actions";
import { HttpRouteError } from "../../http/route_helpers.js";
import type { PlatformObjectService } from "../../core/runtime/services/platform_runtime_object_services.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { propagatedProjectAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import type {
  PlatformOutcomeEvidenceVerificationInput,
  PlatformOutcomeEvidenceVerifier
} from "../proposals/write_proposal_service.js";

const ONTOLOGY_SOURCE_PREFIX = "ontology-object:";
const DATASET_SOURCE_PREFIX = "project-dataset:";

export function createPlatformOutcomeEvidenceVerifier(options: {
  objects?: PlatformObjectService;
  projects?: PlatformProjectService;
}): PlatformOutcomeEvidenceVerifier {
  return async (input) => {
    if (input.source.kind === "ontology_object_version") {
      return verifyOntologyObjectVersion(options.objects, input);
    }
    if (input.source.kind === "dataset_release") {
      return verifyProjectDatasetRelease(options.projects, input);
    }
    throw new HttpRouteError("external outcome records require signer attestation", 409);
  };
}

export function ontologyObjectOutcomeSourceId(objectTypeId: string, objectId: string): string {
  return `${ONTOLOGY_SOURCE_PREFIX}${encodeURIComponent(requiredText(objectTypeId, "objectTypeId"))}:${encodeURIComponent(requiredText(objectId, "objectId"))}`;
}

export function projectDatasetOutcomeSourceId(projectId: string, resourceId: string): string {
  return `${DATASET_SOURCE_PREFIX}${encodeURIComponent(requiredText(projectId, "projectId"))}:${encodeURIComponent(requiredText(resourceId, "resourceId"))}`;
}

export function platformOutcomeEvidenceDigest(value: unknown): string {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(canonicalJson(value), "utf8");
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

async function verifyOntologyObjectVersion(
  objects: PlatformObjectService | undefined,
  input: PlatformOutcomeEvidenceVerificationInput
): Promise<WriteOutcomeObservationSource> {
  if (!objects?.history) throw new HttpRouteError("ontology object history is unavailable for platform outcome verification", 503);
  const [objectTypeId, objectId] = parsedSourceId(input.source.sourceId, ONTOLOGY_SOURCE_PREFIX, 2);
  const version = await retainedObjectVersion(objects, objectTypeId, objectId, input.source.sourceVersion, input.scope);
  if (!version || version.state !== "present" || !version.record) {
    throw new HttpRouteError("ontology outcome evidence version is not retained", 409);
  }
  assertObjectIdentity(version.record, objectTypeId, objectId);
  const evidenceDigest = platformOutcomeEvidenceDigest(version.record);
  requireExpectedDigest(input.source.evidenceDigest, evidenceDigest);
  return {
    kind: "ontology_object_version",
    sourceId: ontologyObjectOutcomeSourceId(objectTypeId, objectId),
    sourceVersion: version.snapshotId,
    evidenceDigest,
    verification: "platform_verified"
  };
}

async function retainedObjectVersion(
  objects: PlatformObjectService,
  objectTypeId: string,
  objectId: string,
  snapshotId: string,
  scope: PlatformOutcomeEvidenceVerificationInput["scope"]
) {
  let cursor: string | undefined;
  for (let pageIndex = 0; pageIndex < 50; pageIndex += 1) {
    const history = await objects.history!(
      objectTypeId,
      objectId,
      { limit: 100, ...(cursor ? { cursor } : {}) },
      objectAccess(scope),
      { scope: "project" }
    );
    if (!history || history.coverage === "unavailable") {
      throw new HttpRouteError("ontology outcome evidence history is unavailable", 409);
    }
    const version = history.items.find((candidate) => candidate.snapshotId === snapshotId);
    if (version) return version;
    if (history.page.nextCursor === null) break;
    if (!history.page.nextCursor || history.page.nextCursor === cursor) {
      throw new HttpRouteError("ontology outcome evidence history cursor did not advance", 409);
    }
    cursor = history.page.nextCursor;
  }
  throw new HttpRouteError("ontology outcome evidence version is not retained within the bounded history", 409);
}

async function verifyProjectDatasetRelease(
  projects: PlatformProjectService | undefined,
  input: PlatformOutcomeEvidenceVerificationInput
): Promise<WriteOutcomeObservationSource> {
  if (!projects?.getResource) throw new HttpRouteError("project Dataset service is unavailable for platform outcome verification", 503);
  const [projectId, resourceId] = parsedSourceId(input.source.sourceId, DATASET_SOURCE_PREFIX, 2);
  if (!input.proposal.projectId || projectId !== input.proposal.projectId || (input.scope?.projectId && projectId !== input.scope.projectId)) {
    throw new HttpRouteError("outcome Dataset release must belong to the Proposal project", 409);
  }
  const access = projectAccess(input.scope);
  const resource = (await projects.getResource(projectId, resourceId, access)).resource;
  if (resource.resourceType !== "dataset" || resource.status !== "active") {
    throw new HttpRouteError("outcome Dataset source must be an active project Dataset", 409);
  }
  const listed = await projects.listResourceFiles(projectId, resourceId, { ...access, limit: 2 });
  if (listed.page.nextCursor || listed.total !== 1 || listed.items.length !== 1) {
    throw new HttpRouteError("outcome Dataset must contain exactly one immutable release file", 409);
  }
  const file = listed.items[0]!;
  if (file.fileId !== input.source.sourceVersion || file.sizeBytes <= 0 || !/^[a-f0-9]{64}$/i.test(file.sha256)) {
    throw new HttpRouteError("outcome Dataset release version does not match its immutable file", 409);
  }
  const content = await projects.readResourceFile(projectId, resourceId, file.fileId, access);
  const evidenceDigest = platformOutcomeEvidenceDigest(content.content);
  const expectedFileDigest = `sha256:${file.sha256.toLowerCase()}`;
  if (
    evidenceDigest !== expectedFileDigest
    || content.file.sha256.toLowerCase() !== file.sha256.toLowerCase()
    || content.file.fileId !== file.fileId
    || content.content.byteLength !== file.sizeBytes
  ) {
    throw new HttpRouteError("outcome Dataset release failed immutable file verification", 409);
  }
  requireExpectedDigest(input.source.evidenceDigest, evidenceDigest);
  return {
    kind: "dataset_release",
    sourceId: projectDatasetOutcomeSourceId(projectId, resourceId),
    sourceVersion: file.fileId,
    evidenceDigest,
    verification: "platform_verified"
  };
}

function parsedSourceId(sourceId: string, prefix: string, partCount: number): string[] {
  const normalized = sourceId.trim();
  if (!normalized.startsWith(prefix)) throw new HttpRouteError(`platform-verifiable sourceId must start with ${prefix}`, 400);
  const encoded = normalized.slice(prefix.length).split(":");
  if (encoded.length !== partCount || encoded.some((part) => !part)) {
    throw new HttpRouteError("platform-verifiable sourceId has an invalid canonical identity", 400);
  }
  try {
    return encoded.map((part) => decodeURIComponent(part));
  } catch {
    throw new HttpRouteError("platform-verifiable sourceId has invalid encoding", 400);
  }
}

function objectAccess(scope: PlatformOutcomeEvidenceVerificationInput["scope"]): PlatformObjectSetAccessRequest {
  return {
    mode: "read",
    ...(scope?.projectId ? { projectId: scope.projectId } : {}),
    ...(scope?.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope?.resourceType ? { resourceType: scope.resourceType } : {}),
    ...((scope?.actor || scope?.actorGroups?.length) ? {
      principal: {
        ...(scope.actor ? { id: scope.actor } : {}),
        ...(scope.actorGroups?.length ? { groups: scope.actorGroups } : {}),
        source: "verified_session" as const
      }
    } : {})
  };
}

function projectAccess(scope: PlatformOutcomeEvidenceVerificationInput["scope"]): PlatformProjectAccessOptions {
  return {
    ...(scope?.actor ? { actor: scope.actor } : {}),
    ...(scope?.actorGroups ? { actorGroups: scope.actorGroups } : {}),
    ...(scope?.organizationId ? { organizationId: scope.organizationId } : {}),
    ...(scope?.spaceId ? { spaceId: scope.spaceId } : {}),
    ...propagatedProjectAccessElevation(scope ?? {})
  };
}

function assertObjectIdentity(record: PlatformObjectRecord, objectTypeId: string, objectId: string): void {
  if (record.objectTypeId !== objectTypeId || record.objectId !== objectId) {
    throw new HttpRouteError("retained ontology outcome evidence identity does not match the requested object", 409);
  }
}

function requireExpectedDigest(requested: string, verified: string): void {
  if (requested.trim().toLowerCase() !== verified) {
    throw new HttpRouteError("outcome evidence digest does not match the retained platform source", 409);
  }
}

function requiredText(value: string | undefined, field: string): string {
  const normalized = value?.trim();
  if (!normalized) throw new HttpRouteError(`${field} is required`, 400);
  return normalized;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object" && !Buffer.isBuffer(value)) {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
