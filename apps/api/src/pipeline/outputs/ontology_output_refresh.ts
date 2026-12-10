import type {
  PipelineDeploymentArtifact,
  PipelineDeploymentRecord,
  PipelineLocalOutputRecord,
  PipelineOntologyLinkOutputDefinition,
  PipelineProjectBinding
} from "#shared/pipeline";
import type { PipelineDeploymentScope, PipelineWorkspaceState } from "#shared/pipeline";
import type { PlatformFoundryConfigService, PlatformOntologyService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { objectTypeFromPayload, linkFromPayload } from "../../ontology/promotion/platform_ontology_promotion_validation_payload.js";
import { projectObjectEditDigest } from "../../platform/projects/model/platform_project_object_edit_journal.js";
import { pipelineObjectTypeContract } from "./object_type_output.js";
import { pipelineLinkTypeContract } from "./link_type_output.js";
import { PIPELINE_ONTOLOGY_OUTPUT_MAX_RESOURCES, type PipelineOntologyOutputPublicationResult } from "./ontology_output_publication.js";
import { applyPipelineOutputContracts } from "./output_contract.js";
import { pipelineOutputDatasetResourceId } from "./output_dataset_persistence.js";

interface RefreshInput {
  artifacts: PipelineDeploymentArtifact[];
  binding: PipelineProjectBinding;
  definitions: PipelineOntologyLinkOutputDefinition[];
  outputs: PipelineLocalOutputRecord[];
  tenant: PlatformTenantScope;
  previousDeployment?: PipelineDeploymentRecord;
  foundryConfig?: PlatformFoundryConfigService;
  ontology?: Pick<PlatformOntologyService, "registry">;
}

/** Pre-execution check uses schema only. Deployment checks the actual artifacts
 * again before writes; a preview can never authorize a changed runtime schema. */
export async function canRefreshPipelineOntologyContract(input: Omit<RefreshInput, "artifacts" | "definitions" | "outputs"> & {
  workspace: PipelineWorkspaceState;
  scope?: PipelineDeploymentScope;
  dataBranchName: string;
}): Promise<boolean> {
  const selected = input.scope?.mode === "selectedOutputs" ? new Set(input.scope.outputIds) : undefined;
  const outputs = input.workspace.localOutputs.map(output => ({ ...output, preview: { ...output.preview, rows: [], rowCount: 0 } }));
  const declared: PipelineDeploymentArtifact[] = outputs.filter(output => !selected || selected.has(output.id)).map(output => ({
    targetId: output.id, nodeKind: "localOutput", datasetName: output.targetName || output.preview.datasetName,
    columns: output.preview.columns, rows: [], rowCount: 0, materializedAt: output.createdAt,
    ...(output.ontologyOutput ? { ontologyOutput: output.ontologyOutput } : {}),
    provenance: { provider: "pipeline_contract_preflight", sourceIds: [], syncIds: [], diagnostics: [], security: { markings: [] } }
  }));
  const artifacts = applyPipelineOutputContracts(declared, input.workspace.datasetOutputSettings).map(artifact => ({
    ...artifact, datasetResourceId: pipelineOutputDatasetResourceId(input.binding, artifact, input.dataBranchName)
  }));
  const definitions = (input.workspace.ontologyLinkOutputs ?? []).filter(link => !selected
    || (selected.has(link.fromOutputId) && selected.has(link.toOutputId) && (link.joinMethod !== "dataset" || selected.has(link.backingOutputId))));
  return Boolean(await preparePipelineOntologyDataRefresh({ ...input, artifacts, definitions, outputs }));
}

/** A data build may reuse a publication only when its actual output contract,
 * immutable publication receipt and current tenant registry all agree. This is
 * an internal closure, never a client supplied permission or scheduler role. */
export async function preparePipelineOntologyDataRefresh(input: RefreshInput): Promise<{
  assertCurrent(): void;
  publications(artifacts: PipelineDeploymentArtifact[]): PipelineOntologyOutputPublicationResult;
} | undefined> {
  const { binding, tenant, previousDeployment, foundryConfig, ontology } = input;
  if (!foundryConfig || !ontology || !tenant.organizationId || !tenant.spaceId
    || !previousDeployment || (previousDeployment.branchName ?? "main") !== "main") return;
  const objects = input.artifacts.filter(artifact => artifact.ontologyOutput).map(artifact => ({
    targetId: artifact.targetId,
    ...pipelineObjectTypeContract(binding, artifact)
  }));
  const links = input.definitions.map(definition => pipelineLinkTypeContract(binding, definition, input.outputs, input.artifacts));
  if (!objects.length && !links.length) return;
  if (objects.length + links.length > PIPELINE_ONTOLOGY_OUTPUT_MAX_RESOURCES) return;
  const oldObjects = new Map((previousDeployment.artifacts ?? []).map(artifact => [artifact.targetId, artifact.ontologyPublication]));
  const oldLinks = new Map((previousDeployment.ontologyLinkPublications ?? []).map(publication => [publication.linkTypeId, publication]));
  const receipts = [
    ...objects.map(contract => ({ contract, kind: "objectTypes" as const, receipt: oldObjects.get(contract.targetId) })),
    ...links.map(contract => ({ contract, kind: "links" as const, receipt: oldLinks.get(contract.linkTypeId) }))
  ];
  if (receipts.some(({ contract, receipt }) => receipt?.status !== "published"
    || !receipt.draftId || !receipt.publishedVersion || receipt.contractDigest !== contract.contractDigest)) return;

  const scoped = foundryConfig.forTenant(tenant);
  const drafts = new Map<string, Awaited<ReturnType<typeof scoped.getDraft>>>();
  for (const { receipt } of receipts) {
    if (drafts.has(receipt!.draftId!)) continue;
    try {
      drafts.set(receipt!.draftId!, await scoped.getDraft(receipt!.draftId!, { ...binding, ...tenant }));
    } catch (error) {
      if ((error as { status?: number }).status === 404) return;
      throw error;
    }
  }
  for (const { contract, kind, receipt } of receipts) {
    const draft = drafts.get(receipt!.draftId!)!;
    const payloads = draft.payload[kind];
    if (draft.kind !== "ontology" || draft.status !== "published"
      || draft.createdBy !== `pipeline:${binding.resourceId}`
      || draft.projectId !== binding.projectId || draft.resourceId !== binding.resourceId
      || draft.resourceType !== binding.resourceType || draft.publishedVersion !== receipt!.publishedVersion
      || !Array.isArray(payloads)) return;
    const matching = payloads.filter(value => value && typeof value === "object" && value.id === contract.payload.id);
    if (matching.length !== 1 || projectObjectEditDigest(matching[0]) !== projectObjectEditDigest(contract.payload)) return;
  }

  // Use the publication parser on both sides, including security and source
  // policy. Runtime counts and other derived presentation metadata do not change
  // the governed contract. A security or source edit invalidates reuse.
  const normalized = (kind: "objectTypes" | "links", value: Record<string, unknown>) => {
    const issues: Parameters<typeof objectTypeFromPayload>[1] = [];
    const result = kind === "objectTypes" ? objectTypeFromPayload(value, issues) : linkFromPayload(value, issues);
    if (!result || issues.some(issue => issue.severity === "error")) return null;
    if (kind === "objectTypes") {
      const { sampleCount: _count, sampleIds: _ids, ...contract } = result as ReturnType<typeof objectTypeFromPayload> & {};
      return projectObjectEditDigest(contract);
    }
    return projectObjectEditDigest(result);
  };
  const matchesCurrent = () => {
    const registry = ontology.registry({ ...tenant, projectId: binding.projectId, scope: "project" });
    return receipts.every(({ contract, kind }) => {
      const matching = registry[kind].filter(value => value.id === contract.payload.id);
      if (matching.length !== 1) return false;
      const expected = normalized(kind, { ...contract.payload, ...tenant });
      return expected !== null && expected === normalized(kind, matching[0] as unknown as Record<string, unknown>);
    });
  };
  if (!matchesCurrent()) return;
  const assertCurrent = () => {
    if (!matchesCurrent()) throw Object.assign(new Error("Published Pipeline Ontology changed during data refresh; rebuild against the current contract"), { status: 409 });
  };
  const preservedObjects = new Map(objects.map(contract => [contract.targetId, structuredClone(oldObjects.get(contract.targetId)!)]));
  const preservedLinks = links.map(contract => structuredClone(oldLinks.get(contract.linkTypeId)!));
  return {
    assertCurrent,
    publications: artifacts => {
      assertCurrent();
      for (const artifact of artifacts.filter(item => item.ontologyOutput)) {
        const receipt = preservedObjects.get(artifact.targetId);
        if (!receipt || pipelineObjectTypeContract(binding, artifact).contractDigest !== receipt.contractDigest)
          throw Object.assign(new Error("Pipeline output changed after its publication was verified"), { status: 409 });
      }
      return {
        artifacts: artifacts.map(artifact => preservedObjects.has(artifact.targetId)
          ? { ...artifact, ontologyPublication: structuredClone(preservedObjects.get(artifact.targetId)!) } : artifact),
        linkPublications: structuredClone(preservedLinks)
      };
    }
  };
}
