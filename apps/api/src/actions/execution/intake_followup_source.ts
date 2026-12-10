import { createHash } from "node:crypto";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { PlatformObjectService, PlatformObjectSetPrincipal } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { pipelineOutputFileRows } from "../../pipeline/outputs/output_file_format.js";
import type { IntakeFollowupWorkflow } from "./intake_followup_worker.js";

export interface IntakeFollowupSourceBinding {
  operationsDatasetResourceId: string;
}

export function createIntakeFollowupSource(options: {
  projects: Pick<PlatformProjectService, "getResource" | "listResourceFiles" | "readResourceFile">;
  objects: Pick<PlatformObjectService, "get">;
  binding: (workflow: IntakeFollowupWorkflow) => IntakeFollowupSourceBinding;
}) {
  const getResource = options.projects.getResource?.bind(options.projects);
  if (!getResource) throw new Error("Follow-up source requires project resource reads");
  // The scheduler owns one adapter per pass. Retain at most one verified data
  // snapshot, never a permission decision or a negative existence result.
  let latest: { key: string; proof: string; identities: ReadonlySet<string> } | undefined;
  return {
    verifyApplication: async (workflow: IntakeFollowupWorkflow, _proposal: unknown, requestId: string, principal: PlatformObjectSetPrincipal) => {
      const application = await options.objects.get(workflow.applicationObjectTypeId, requestId, {
        organizationId: workflow.organizationId, spaceId: workflow.spaceId, projectId: workflow.projectId,
        principal, mode: "read", scope: "project"
      }, { scope: "project" });
      if (!application || application.objectId !== requestId || application.objectTypeId !== workflow.applicationObjectTypeId
        || application.properties[workflow.sourceIdentityPropertyId] !== requestId) throw new Error("Accepted application is not currently readable with the expected identity");
    },
    followupExists: async (workflow: IntakeFollowupWorkflow, requestId: string, principal: PlatformObjectSetPrincipal) => {
      const {operationsDatasetResourceId: datasetId} = options.binding(workflow);
      if (!datasetId?.trim()) throw new Error("Follow-up Dataset binding is required");
      const access = { organizationId: workflow.organizationId, spaceId: workflow.spaceId,
        actor: principal.id, actorGroups: principal.groups ? [...principal.groups] : undefined,
        actorPermissions: principal.permissions ? [...principal.permissions] : undefined };
      const projectId = workflow.operationsProjectId;
      const sourceProjectId = workflow.projectId;
      const identityColumn = workflow.targetIdentityColumn;
      const sourceProjectColumn = workflow.targetSourceProjectColumn;
      const key = JSON.stringify([access, principal, projectId, datasetId, sourceProjectId, identityColumn, sourceProjectColumn]);
      const {resource} = await getResource(projectId, datasetId, access);
      if (resource.projectId !== projectId || resource.resourceId !== datasetId || resource.resourceType !== "dataset"
        || resource.status !== "active" || !resource.metadata?.pipelineOutputKey) throw new Error("Follow-up Dataset is not an active governed output");
      const output = resource.metadata.pipelineOutput as { columns?: PipelinePreviewColumn[] } | undefined;
      const columns = output?.columns ? structuredClone(output.columns) : undefined;
      if (!Array.isArray(columns) || columns.some(c => !c || typeof c.key !== "string" || !c.key || typeof c.type !== "string")
        || new Set(columns.map(c => c.key)).size !== columns.length
        || ![identityColumn, sourceProjectColumn].every(key => columns.some(c => c.key === key))) throw new Error("Follow-up source identity schema is invalid");
      const resourceProof = JSON.stringify([resource.updatedAt, resource.metadata]);
      const files = await options.projects.listResourceFiles(projectId, datasetId, { ...access, limit: 100 });
      const filesProof = JSON.stringify(files.items);
      if (files.items.length >= 100) throw new Error("Follow-up source file listing may be incomplete");
      const snapshots = files.items.filter(f => /\.(csv|parquet)$/i.test(f.fileName));
      if (snapshots.length !== 1) throw new Error("Follow-up source requires exactly one snapshot");
      const proof = JSON.stringify([resourceProof, filesProof]);
      if (latest?.key === key && latest.proof === proof && latest.identities.has(requestId)) return true;
      latest = undefined;
      const file = structuredClone(snapshots[0]);
      const content = await options.projects.readResourceFile(projectId, datasetId, file.fileId, access);
      const reliableDigest = typeof file.sha256 === "string" && /^[a-f0-9]{64}$/i.test(file.sha256);
      if (reliableDigest && createHash("sha256").update(content.content).digest("hex") !== file.sha256.toLowerCase()) {
        throw new Error("Follow-up snapshot digest differs from its immutable file identity.");
      }
      const rows = await pipelineOutputFileRows(content.content, file.fileName, columns);
      const idColumn = columns.findIndex(c => c.key === identityColumn);
      const projectColumn = columns.findIndex(c => c.key === sourceProjectColumn);
      const identities = new Set<string>();
      for (const row of rows) {
        const id = row[idColumn];
        if (typeof id !== "string" || !id.trim() || identities.has(id)
          || row[projectColumn] !== sourceProjectId) throw new Error("Follow-up snapshot contains ambiguous identities or a foreign source project");
        identities.add(id);
      }
      const after = (await getResource(projectId, datasetId, access)).resource;
      const afterResourceProof = JSON.stringify([after.updatedAt, after.metadata]);
      const afterFiles = await options.projects.listResourceFiles(projectId, datasetId, { ...access, limit: 100 });
      if (afterResourceProof !== resourceProof || JSON.stringify(afterFiles.items) !== filesProof) {
        throw new Error("Follow-up snapshot changed during existence check; retry required");
      }
      if (reliableDigest) latest = { key, proof, identities };
      return identities.has(requestId);
    }
  };
}
