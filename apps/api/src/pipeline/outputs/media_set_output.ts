import { createHash } from "node:crypto";
import type {
  PipelineDeploymentArtifact,
  PipelineMediaSetOutputPublication,
  PipelineProjectBinding
} from "#shared/pipeline";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";

type MediaSetOutputError = Error & { status?: number };
const MEDIA_SET_RESOURCE_TYPE = "media-set";
const MEDIA_SET_OWNER_KEY = "pipelineMediaSetOwner";

function mediaSetError(message: string, status = 422): MediaSetOutputError {
  const error = new Error(message) as MediaSetOutputError;
  error.status = status;
  return error;
}

export function validatePipelineMediaSetOutputs(artifacts: PipelineDeploymentArtifact[]): void {
  prepare(artifacts);
}

export async function publishPipelineMediaSetOutputs(input: {
  accessOptions?: PlatformProjectAccessOptions;
  actor: string;
  artifacts: PipelineDeploymentArtifact[];
  binding: PipelineProjectBinding;
  branchName: string;
  projects: PlatformProjectService;
}): Promise<PipelineMediaSetOutputPublication[]> {
  const prepared = prepare(input.artifacts);
  if (input.branchName !== "main") {
    return prepared.map((item) => publication(item, "branchPreview"));
  }
  const accessOptions = input.accessOptions ?? {};
  const publications: PipelineMediaSetOutputPublication[] = [];
  for (const item of prepared) {
    if (!input.projects.getResource) throw mediaSetError("media set output requires project resource lookup", 503);
    const owner = `${input.binding.resourceId}:${item.artifact.targetId}`;
    const existing = await optionalResource(input.projects, input.binding, item.mediaSetId, input.actor, accessOptions);
    if (existing && (existing.resourceType !== MEDIA_SET_RESOURCE_TYPE || existing.metadata?.[MEDIA_SET_OWNER_KEY] !== owner)) {
      throw mediaSetError(`media set resource ${item.mediaSetId} is owned by another resource`, 409);
    }
    if (existing && stableSecurity(existing.metadata?.security) !== stableSecurity(item.artifact.provenance.security)) {
      throw mediaSetError(`media set ${item.mediaSetId} security markings changed; publish a new Media Set instead`, 409);
    }
    const builtAt = new Date().toISOString();
    const files = item.items.map((media) => ({
      fileName: media.fileName,
      mimeType: media.mimeType,
      sizeBytes: media.sizeBytes,
      contentBase64: media.contentBase64
    }));
    const metadata = {
      [MEDIA_SET_OWNER_KEY]: owner,
      pipelineResourceId: input.binding.resourceId,
      sourceOutputId: item.artifact.targetId,
      transactional: true,
      transactionMode: "transactional",
      mediaType: item.definition.mediaType,
      format: item.definition.format,
      security: item.artifact.provenance.security,
      contractDigest: item.contractDigest,
      items: item.items.map(({ contentBase64: _content, ...media }) => media),
      builtAt
    };
    let transactionId: string | undefined;
    if (!existing) {
      const created = await input.projects.createResource(input.binding.projectId, {
        ...accessOptions,
        resourceId: item.mediaSetId,
        name: item.definition.title,
        kind: "file",
        resourceType: MEDIA_SET_RESOURCE_TYPE,
        icon: "media",
        status: "active",
        section: "datasetPreview",
        tags: ["media-set", "pipeline-output", "transactional"],
        metadata,
        fileCount: files.length,
        fileNames: files.map((file) => file.fileName),
        files,
        actor: input.actor
      });
      transactionId = created.activeView?.transactionId;
    } else {
      if (!input.projects.replaceResourceFiles) throw mediaSetError("media set transactional refresh service is unavailable", 503);
      const replaced = await input.projects.replaceResourceFiles(input.binding.projectId, item.mediaSetId, {
        ...accessOptions,
        actor: input.actor,
        expectedUpdatedAt: existing.updatedAt,
        files,
        activationEvidence: { kind: "pipeline_media_set_build", contractDigest: item.contractDigest }
      });
      transactionId = replaced.activeView.transactionId;
      const refreshed = await input.projects.getResource(input.binding.projectId, item.mediaSetId, { ...accessOptions, actor: input.actor });
      await input.projects.updateResource(input.binding.projectId, item.mediaSetId, {
        ...accessOptions,
        actor: input.actor,
        expectedUpdatedAt: refreshed.resource.updatedAt,
        name: item.definition.title,
        status: "active",
        tags: ["media-set", "pipeline-output", "transactional"],
        metadata
      });
    }
    publications.push({ ...publication(item, "built"), ...(transactionId ? { transactionId } : {}), builtAt });
  }
  return publications;
}

function prepare(artifacts: PipelineDeploymentArtifact[]) {
  const ids = new Set<string>();
  return artifacts.filter((artifact) => artifact.mediaSetOutput).map((artifact) => {
    const definition = artifact.mediaSetOutput!;
    const mediaSetId = definition.mediaSetId.trim();
    if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(mediaSetId)) throw mediaSetError("media set output requires an explicit valid ID");
    if (ids.has(mediaSetId)) throw mediaSetError(`pipeline deploy contains duplicate media set ${mediaSetId}`);
    ids.add(mediaSetId);
    if (!definition.title.trim()) throw mediaSetError(`media set ${mediaSetId} requires a title`);
    if (definition.transactionMode !== "transactional") throw mediaSetError(`media set ${mediaSetId} must be transactional`);
    if (!definition.format.trim()) throw mediaSetError(`media set ${mediaSetId} requires a format`);
    const items = artifact.mediaSetItems ?? [];
    if (!items.length) throw mediaSetError(`media set ${mediaSetId} contains no materialized media items`);
    const names = new Set<string>();
    for (const item of items) {
      if (!item.fileName.trim() || names.has(item.fileName)) throw mediaSetError(`media set ${mediaSetId} contains an invalid or duplicate file name`);
      names.add(item.fileName);
      const content = Buffer.from(item.contentBase64, "base64");
      const sha256 = createHash("sha256").update(content).digest("hex");
      if (content.byteLength !== item.sizeBytes || sha256 !== item.sha256) throw mediaSetError(`media set ${mediaSetId} item ${item.fileName} failed content verification`, 409);
    }
    const normalized = { ...definition, mediaSetId, title: definition.title.trim(), format: definition.format.trim().toLowerCase() };
    const contractDigest = createHash("sha256").update(JSON.stringify({
      definition: normalized,
      sourceOutputId: artifact.targetId,
      security: artifact.provenance.security,
      items: items.map(({ contentBase64: _content, ...item }) => item)
    })).digest("hex");
    return { artifact, contractDigest, definition: normalized, items, mediaSetId };
  });
}

function publication(
  item: ReturnType<typeof prepare>[number],
  status: PipelineMediaSetOutputPublication["status"]
): PipelineMediaSetOutputPublication {
  return {
    mediaSetId: item.mediaSetId,
    sourceOutputId: item.artifact.targetId,
    status,
    contractDigest: item.contractDigest,
    itemCount: item.items.length
  };
}

async function optionalResource(
  projects: PlatformProjectService,
  binding: PipelineProjectBinding,
  resourceId: string,
  actor: string,
  accessOptions: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceRecord | null> {
  try {
    return (await projects.getResource!(binding.projectId, resourceId, { ...accessOptions, actor })).resource;
  } catch (error) {
    if (typeof error === "object" && error && "status" in error && Number((error as { status?: unknown }).status) === 404) return null;
    throw error;
  }
}

function stableSecurity(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return JSON.stringify({ markings: [] });
  const candidate = value as { policyId?: unknown; markings?: unknown };
  const policyId = typeof candidate.policyId === "string" && candidate.policyId.trim() ? candidate.policyId.trim() : undefined;
  const markings = Array.isArray(candidate.markings)
    ? [...new Set(candidate.markings.filter((marking): marking is string => typeof marking === "string" && Boolean(marking.trim())).map((marking) => marking.trim()))].sort()
    : [];
  return JSON.stringify({ ...(policyId ? { policyId } : {}), markings });
}
