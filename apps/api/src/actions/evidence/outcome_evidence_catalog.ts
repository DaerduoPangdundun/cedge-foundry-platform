import type {
  WriteOutcomeEvidenceSourceCandidate,
  WriteOutcomeEvidenceSourceCatalogResponse,
  WriteProposalRecord
} from "#shared/actions";
import type { PlatformObjectRecord } from "#shared/objects";
import { HttpRouteError } from "../../http/route_helpers.js";
import type { PlatformObjectService } from "../../core/runtime/services/platform_runtime_object_services.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { propagatedProjectAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import type { PlatformOutcomeEvidenceVerificationInput } from "../proposals/write_proposal_service.js";
import {
  ontologyObjectOutcomeSourceId,
  platformOutcomeEvidenceDigest,
  projectDatasetOutcomeSourceId
} from "./outcome_evidence_resolver.js";

type CatalogSourceKind = WriteOutcomeEvidenceSourceCatalogResponse["sourceKind"];

export async function listPlatformOutcomeEvidenceSources(options: {
  objects?: PlatformObjectService;
  projects?: PlatformProjectService;
}, input: {
  proposal: WriteProposalRecord;
  sourceKind: CatalogSourceKind;
  query?: string;
  limit?: number;
  scope?: PlatformOutcomeEvidenceVerificationInput["scope"];
}): Promise<WriteOutcomeEvidenceSourceCatalogResponse> {
  const limit = Math.max(1, Math.min(Math.floor(input.limit ?? 20), 50));
  const query = input.query?.trim() ?? "";
  const result = input.sourceKind === "ontology_object_version"
    ? await ontologyCandidates(options.objects, input.proposal, query, limit, input.scope)
    : await datasetCandidates(options.projects, input.proposal, query, limit, input.scope);
  return {
    ok: true,
    kind: "write_outcome_evidence_source_catalog",
    generatedAt: new Date().toISOString(),
    proposalId: input.proposal.proposalId,
    ...(input.proposal.projectId ? { projectId: input.proposal.projectId } : {}),
    sourceKind: input.sourceKind,
    ...(query ? { query } : {}),
    total: result.candidates.length,
    candidates: result.candidates,
    diagnostics: result.diagnostics
  };
}

async function ontologyCandidates(
  objects: PlatformObjectService | undefined,
  proposal: WriteProposalRecord,
  query: string,
  limit: number,
  scope: PlatformOutcomeEvidenceVerificationInput["scope"]
) {
  if (!objects?.history) throw new HttpRouteError("ontology object history is unavailable for outcome source discovery", 503);
  const access = objectAccess(scope);
  const records = query
    ? (await objects.search(query, limit, access)).items
    : proposalTargetRecords(proposal);
  const diagnostics: string[] = [];
  if (!query && !records.length) {
    diagnostics.push("No Proposal-bound Ontology targets are available; search for a visible object before selecting evidence.");
  }
  const candidates: WriteOutcomeEvidenceSourceCandidate[] = [];
  for (const record of uniqueObjectRecords(records).slice(0, limit)) {
    try {
      const history = await objects.history(
        record.objectTypeId,
        record.objectId,
        { limit: 100 },
        access,
        { scope: "project" }
      );
      const version = history?.items
        .filter((candidate) => candidate.state === "present" && candidate.record)
        .sort((left, right) => right.indexedAt.localeCompare(left.indexedAt) || right.snapshotId.localeCompare(left.snapshotId))[0];
      if (!version?.record) {
        diagnostics.push(`${record.objectTypeId}/${record.objectId}: no retained present version is available.`);
        continue;
      }
      assertObjectIdentity(version.record, record.objectTypeId, record.objectId);
      candidates.push({
        kind: "ontology_object_version",
        sourceId: ontologyObjectOutcomeSourceId(record.objectTypeId, record.objectId),
        sourceVersion: version.snapshotId,
        evidenceDigest: platformOutcomeEvidenceDigest(version.record),
        label: version.record.displayName?.trim() || `${record.objectTypeId} · ${record.objectId}`,
        description: `${record.objectTypeId} · retained ${version.indexedAt}`,
        observedIdentity: {
          objectTypeId: record.objectTypeId,
          objectId: record.objectId,
          indexedAt: version.indexedAt
        }
      });
    } catch (error) {
      if (error instanceof HttpRouteError && (error.status === 401 || error.status === 403)) throw error;
      diagnostics.push(`${record.objectTypeId}/${record.objectId}: ${error instanceof Error ? error.message : "history unavailable"}`);
    }
  }
  return { candidates, diagnostics };
}

async function datasetCandidates(
  projects: PlatformProjectService | undefined,
  proposal: WriteProposalRecord,
  query: string,
  limit: number,
  scope: PlatformOutcomeEvidenceVerificationInput["scope"]
) {
  if (!projects) throw new HttpRouteError("project Dataset service is unavailable for outcome source discovery", 503);
  const projectId = proposal.projectId?.trim();
  if (!projectId || (scope?.projectId && scope.projectId !== projectId)) {
    throw new HttpRouteError("outcome source discovery requires the Proposal project scope", 409);
  }
  const access = projectAccess(scope);
  const candidates: WriteOutcomeEvidenceSourceCandidate[] = [];
  const diagnostics: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20 && candidates.length < limit; page += 1) {
    const resources = await projects.listResources(projectId, {
      limit: 100,
      status: "active",
      ...(cursor ? { cursor } : {}),
      ...access
    });
    for (const resource of resources.items) {
      if (resource.resourceType !== "dataset") continue;
      if (query && !`${resource.name} ${resource.resourceId}`.toLowerCase().includes(query.toLowerCase())) continue;
      const files = await projects.listResourceFiles(projectId, resource.resourceId, { limit: 2, ...access });
      const file = files.items[0];
      if (files.page.nextCursor || files.total !== 1 || files.items.length !== 1 || !file || file.sizeBytes <= 0 || !/^[a-f0-9]{64}$/i.test(file.sha256)) {
        diagnostics.push(`${resource.name}: skipped because it is not an active single-file immutable Dataset release.`);
        continue;
      }
      candidates.push({
        kind: "dataset_release",
        sourceId: projectDatasetOutcomeSourceId(projectId, resource.resourceId),
        sourceVersion: file.fileId,
        evidenceDigest: `sha256:${file.sha256.toLowerCase()}`,
        label: resource.name,
        description: `${file.fileName} · ${file.sizeBytes} bytes`,
        observedIdentity: {
          projectId,
          resourceId: resource.resourceId,
          fileId: file.fileId,
          sizeBytes: file.sizeBytes
        }
      });
      if (candidates.length >= limit) break;
    }
    if (!resources.page.nextCursor || resources.page.nextCursor === cursor) break;
    cursor = resources.page.nextCursor;
  }
  return { candidates, diagnostics };
}

function proposalTargetRecords(proposal: WriteProposalRecord): PlatformObjectRecord[] {
  if (proposal.executionTarget?.kind !== "saved_object_set") return [];
  return (proposal.executionTarget.objectPreview ?? []).map((preview) => ({
    objectTypeId: preview.objectTypeId,
    objectId: preview.objectId,
    ...(preview.displayName ? { displayName: preview.displayName } : {}),
    properties: preview.properties ?? {},
    ...(preview.source ? { source: preview.source } : {})
  }));
}

function uniqueObjectRecords(records: PlatformObjectRecord[]): PlatformObjectRecord[] {
  const seen = new Set<string>();
  return records.filter((record) => {
    const key = `${record.objectTypeId}\u0000${record.objectId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function assertObjectIdentity(record: PlatformObjectRecord, objectTypeId: string, objectId: string): void {
  if (record.objectTypeId !== objectTypeId || record.objectId !== objectId) {
    throw new HttpRouteError("retained outcome source identity does not match the selected object", 409);
  }
}

function objectAccess(scope: PlatformOutcomeEvidenceVerificationInput["scope"]) {
  return {
    mode: "read" as const,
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

function projectAccess(scope: PlatformOutcomeEvidenceVerificationInput["scope"]) {
  return {
    ...(scope?.actor ? { actor: scope.actor } : {}),
    ...(scope?.actorGroups ? { actorGroups: scope.actorGroups } : {}),
    ...(scope?.organizationId ? { organizationId: scope.organizationId } : {}),
    ...(scope?.spaceId ? { spaceId: scope.spaceId } : {}),
    ...propagatedProjectAccessElevation(scope ?? {})
  };
}
