import { createHash } from "node:crypto";
import type {
  PipelineDeploymentArtifact,
  PipelineLocalOutputRecord,
  PipelineOntologyLinkOutputDefinition,
  PipelineOntologyLinkOutputPublication,
  PipelineProjectBinding
} from "#shared/pipeline";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { pipelineLinkTypeContract } from "./link_type_output.js";
import { pipelineObjectTypeContract } from "./object_type_output.js";

type OntologyOutputPublicationError = Error & { status?: number };

export const PIPELINE_ONTOLOGY_OUTPUT_MAX_RESOURCES = 100;

export interface PreparedPipelineOntologyOutputs {
  draftId: string;
  expectedStatus: "draft" | "validated" | "in_review" | "published" | "rejected";
  expectedUpdatedAt: string;
  expectedRevision?: number;
}

export interface PipelineOntologyOutputPublicationResult {
  artifacts: PipelineDeploymentArtifact[];
  linkPublications: PipelineOntologyLinkOutputPublication[];
}

interface PipelineOntologyOutputContracts {
  links: ReturnType<typeof pipelineLinkTypeContract>[];
  objects: Array<ReturnType<typeof pipelineObjectTypeContract> & { targetId: string }>;
}

function publicationError(message: string, status = 422): OntologyOutputPublicationError {
  const error = new Error(message) as OntologyOutputPublicationError;
  error.status = status;
  return error;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function ontologyOutputContracts(input: {
  artifacts: PipelineDeploymentArtifact[];
  binding: PipelineProjectBinding;
  definitions: PipelineOntologyLinkOutputDefinition[];
  outputs: PipelineLocalOutputRecord[];
}): PipelineOntologyOutputContracts {
  const objectCount = input.artifacts.reduce(
    (count, artifact) => count + (artifact.ontologyOutput ? 1 : 0),
    0
  );
  const resourceCount = objectCount + input.definitions.length;
  if (resourceCount > PIPELINE_ONTOLOGY_OUTPUT_MAX_RESOURCES) {
    throw publicationError(
      `pipeline deployment supports at most ${PIPELINE_ONTOLOGY_OUTPUT_MAX_RESOURCES} Ontology Object and Link outputs per change set`
    );
  }
  return {
    objects: input.artifacts
      .filter((artifact) => artifact.ontologyOutput)
      .map((artifact) => ({
        targetId: artifact.targetId,
        ...pipelineObjectTypeContract(input.binding, artifact)
      })),
    links: input.definitions.map((definition) =>
      pipelineLinkTypeContract(input.binding, definition, input.outputs, input.artifacts)
    )
  };
}

function ontologyDraftPayload(contracts: PipelineOntologyOutputContracts): Record<string, unknown> {
  return {
    objectTypes: contracts.objects
      .map((contract) => contract.payload)
      .sort((left, right) => String(left.id).localeCompare(String(right.id))),
    links: contracts.links
      .map((contract) => contract.payload)
      .sort((left, right) => String(left.id).localeCompare(String(right.id)))
  };
}

export async function preparePipelineOntologyOutputs(input: {
  actor: string;
  artifacts: PipelineDeploymentArtifact[];
  binding: PipelineProjectBinding;
  branchName: string;
  definitions: PipelineOntologyLinkOutputDefinition[];
  foundryConfig?: PlatformFoundryConfigService;
  outputs: PipelineLocalOutputRecord[];
  tenant: PlatformTenantScope;
}): Promise<PreparedPipelineOntologyOutputs | undefined> {
  const contracts = ontologyOutputContracts(input);
  if (input.branchName !== "main" || (!contracts.objects.length && !contracts.links.length)) return undefined;
  if (!input.foundryConfig) throw publicationError("pipeline Ontology outputs require Foundry Config", 503);

  const scoped = input.foundryConfig.forTenant(input.tenant);
  const payload = ontologyDraftPayload(contracts);
  const digest = createHash("sha256").update(canonical(payload)).digest("hex");
  const deterministicDraftId = `pipeline-ontology-v1-${digest.slice(0, 32)}`;
  const pipelineDraftActor = `pipeline:${input.binding.resourceId}`;
  const projectScope = { ...input.binding, ...input.tenant };
  let created: Awaited<ReturnType<PlatformFoundryConfigService["createDraft"]>> | undefined;

  for (let retry = 0; retry <= 8; retry += 1) {
    created = await scoped.createDraft({
      kind: "ontology",
      title: `Pipeline Ontology outputs (${contracts.objects.length} Object types, ${contracts.links.length} Link types)`,
      payload,
      createdBy: pipelineDraftActor,
      projectId: input.binding.projectId,
      resourceId: input.binding.resourceId,
      resourceType: input.binding.resourceType,
      notes: [`Managed atomically by Pipeline Builder ${input.binding.resourceId}.`]
    }, {
      deterministicDraftId: retry === 0 ? deterministicDraftId : `${deterministicDraftId}-retry-${retry}`
    });
    // A published draft proves a past publication, not the current registry.
    // Exact current contracts take the data-refresh path before this function.
    if (created.draft.status !== "rejected" && created.draft.status !== "published"
      && created.draft.createdBy === pipelineDraftActor) break;
  }
  if (!created || created.draft.status === "rejected" || created.draft.status === "published"
    || created.draft.createdBy !== pipelineDraftActor) {
    throw publicationError("pipeline Ontology outputs exhausted deterministic draft retries after rejected or foreign drafts", 409);
  }

  let checked = await scoped.validateDraft(created.draft.draftId, projectScope);
  const conflicts = checked.draft.ontologyWorkingState?.conflicts ?? [];
  if (
    checked.validation
    && !checked.validation.ok
    && conflicts.length > 0
    && conflicts.every((conflict) => conflict.code === "base_version_stale")
  ) {
    await scoped.rebaseOntologyWorkingState(checked.draft.draftId, {
      actor: input.actor,
      ...(checked.draft.revision === undefined ? {} : { expectedRevision: checked.draft.revision })
    }, projectScope);
    checked = await scoped.validateDraft(checked.draft.draftId, projectScope);
  }
  if (checked.validation && !checked.validation.ok) {
    throw publicationError(`pipeline Ontology outputs failed Foundry Config validation: ${checked.validation.errors.join("; ")}`);
  }

  let readyDraft = checked.draft;
  if (readyDraft.status !== "published") {
    if (readyDraft.status !== "in_review") {
      readyDraft = (await scoped.requestReview(readyDraft.draftId, {
        actor: input.actor,
        expectedStatus: readyDraft.status,
        expectedUpdatedAt: readyDraft.updatedAt,
        expectedRevision: readyDraft.revision,
        notes: ["Pipeline main-branch deployment review for one atomic Ontology change set."]
      }, projectScope)).draft;
    }
    let expectedRevision = readyDraft.revision;
    for (const resource of readyDraft.ontologyWorkingState?.affectedResources ?? []) {
      const reviewed = await scoped.reviewOntologyWorkingStateResource(readyDraft.draftId, {
        actor: input.actor,
        resource,
        decision: "approved",
        comment: "Approved by the verified Pipeline deploy actor for the atomic deployment change set.",
        expectedRevision
      }, projectScope);
      expectedRevision = reviewed.workingState.revision;
    }
    readyDraft = await scoped.getDraft(readyDraft.draftId, input.tenant);
  }

  return {
    draftId: readyDraft.draftId,
    expectedStatus: readyDraft.status,
    expectedUpdatedAt: readyDraft.updatedAt,
    ...(readyDraft.revision === undefined ? {} : { expectedRevision: readyDraft.revision })
  };
}

export async function publishPipelineOntologyOutputs(input: {
  actor: string;
  artifacts: PipelineDeploymentArtifact[];
  binding: PipelineProjectBinding;
  branchName: string;
  definitions: PipelineOntologyLinkOutputDefinition[];
  foundryConfig?: PlatformFoundryConfigService;
  outputs: PipelineLocalOutputRecord[];
  prepared?: PreparedPipelineOntologyOutputs;
  tenant: PlatformTenantScope;
}): Promise<PipelineOntologyOutputPublicationResult> {
  const contracts = ontologyOutputContracts(input);
  let draftId: string | undefined;
  let publishedVersion: string | undefined;

  if (input.branchName === "main" && (contracts.objects.length || contracts.links.length)) {
    if (!input.foundryConfig) throw publicationError("pipeline Ontology outputs require Foundry Config", 503);
    if (!input.prepared) throw publicationError("pipeline Ontology outputs were not prepared", 500);
    const scoped = input.foundryConfig.forTenant(input.tenant);
    const published = input.prepared.expectedStatus === "published"
      ? { draft: await scoped.getDraft(input.prepared.draftId, input.tenant) }
      : await scoped.publishDraft(input.prepared.draftId, {
          actor: input.actor,
          expectedStatus: input.prepared.expectedStatus,
          expectedUpdatedAt: input.prepared.expectedUpdatedAt,
          expectedRevision: input.prepared.expectedRevision
        }, { ...input.binding, ...input.tenant });
    draftId = published.draft.draftId;
    publishedVersion = published.draft.publishedVersion;
  }

  const objectContracts = new Map(contracts.objects.map((contract) => [contract.targetId, contract]));
  const artifacts = input.artifacts.map((artifact) => {
    const contract = objectContracts.get(artifact.targetId);
    if (!contract) return artifact;
    return {
      ...artifact,
      ontologyPublication: {
        objectTypeId: contract.objectTypeId,
        datasourceId: contract.datasourceId,
        status: input.branchName === "main" ? "published" as const : "branchPreview" as const,
        contractDigest: contract.contractDigest,
        ...(draftId ? { draftId } : {}),
        ...(publishedVersion ? { publishedVersion } : {})
      }
    };
  });
  const linkPublications = contracts.links.map((contract): PipelineOntologyLinkOutputPublication => ({
    linkTypeId: contract.linkTypeId,
    fromObjectTypeId: contract.fromObjectTypeId,
    toObjectTypeId: contract.toObjectTypeId,
    status: input.branchName === "main" ? "published" : "branchPreview",
    contractDigest: contract.contractDigest,
    ...(draftId ? { draftId } : {}),
    ...(publishedVersion ? { publishedVersion } : {})
  }));
  return { artifacts, linkPublications };
}
