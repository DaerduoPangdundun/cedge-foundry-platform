import { createHash } from "node:crypto";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import type {
  PipelineDeploymentArtifact,
  PipelineProjectBinding,
  PipelineVirtualTableOutputPublication
} from "#shared/pipeline";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { withS3Client } from "../../data_connection/connectors/s3/s3_connector_client.js";
import { S3_SOURCE_ID, s3SourceConfig } from "../../data_connection/connectors/s3/s3_connector_config.js";
import {
  pipelineOutputArtifactBuffer,
  validatePipelineOutputArtifactFormat
} from "./output_file_format.js";

const RESOURCE_TYPE = "virtual-table";
const OWNER_KEY = "pipelineVirtualTableOwner";
type VirtualTableError = Error & { status?: number };

export interface PipelineVirtualTableObjectWrite {
  bucket: string;
  key: string;
  body: Buffer;
  contentType: string;
  contractDigest: string;
}

export async function publishPipelineVirtualTableOutputs(input: {
  accessOptions?: PlatformProjectAccessOptions;
  actor: string;
  artifacts: PipelineDeploymentArtifact[];
  binding: PipelineProjectBinding;
  branchName: string;
  projects: PlatformProjectService;
  storage?: { bucket: string; prefix: string };
  writeObject?: (write: PipelineVirtualTableObjectWrite) => Promise<{ etag?: string }>;
}): Promise<PipelineVirtualTableOutputPublication[]> {
  const virtualTableArtifacts = input.artifacts.filter((artifact) => artifact.virtualTableOutput);
  if (!virtualTableArtifacts.length) return [];
  if (input.branchName !== "main") {
    throw virtualTableError("Virtual Table outputs do not support Pipeline branches; deploy the main branch", 409);
  }
  const prepared = validateVirtualTableArtifacts(virtualTableArtifacts, input.storage);
  if (!input.projects.getResource) throw virtualTableError("Virtual Table output requires project resource lookup", 503);
  const accessOptions = input.accessOptions ?? {};
  const publications: PipelineVirtualTableOutputPublication[] = [];
  for (const item of prepared) {
    const owner = `${input.binding.resourceId}:${item.artifact.targetId}`;
    const existing = await optionalResource(input.projects, input.binding, item.definition.virtualTableId, input.actor, accessOptions);
    if (existing && (existing.resourceType !== RESOURCE_TYPE || existing.metadata?.[OWNER_KEY] !== owner)) {
      throw virtualTableError(`Virtual Table resource ${item.definition.virtualTableId} is owned by another resource`, 409);
    }
    if (existing && stableSecurity(existing.metadata?.security) !== stableSecurity(item.artifact.provenance.security)) {
      throw virtualTableError(`Virtual Table ${item.definition.virtualTableId} security changed; publish a new Virtual Table instead`, 409);
    }
    const appendEligible = item.artifact.defaultWriteModeEvidence?.appendEligible === true
      && item.artifact.defaultWriteModeEvidence.deltaMaterialized === true;
    const transactionType: "SNAPSHOT" | "APPEND" = existing && appendEligible ? "APPEND" : "SNAPSHOT";
    if (transactionType === "APPEND") {
      const existingPrefix = typeof existing?.metadata?.externalPrefix === "string"
        ? existing.metadata.externalPrefix
        : undefined;
      if (existingPrefix !== item.externalPrefix) {
        throw virtualTableError(
          `Virtual Table ${item.definition.virtualTableId} has no compatible append-only external prefix; rebuild a snapshot first`,
          409
        );
      }
    }
    const body = await pipelineOutputArtifactBuffer(item.artifact, "parquet");
    const contractDigest = virtualTableContractDigest(item.artifact, item.definition, body);
    const key = transactionType === "APPEND"
      ? appendPartKey(item.prefixPath, item.artifact.materializedAt, contractDigest)
      : item.baseKey;
    const written = await (input.writeObject ?? writeS3Object)({
      bucket: item.bucket,
      key,
      body,
      contentType: "application/vnd.apache.parquet",
      contractDigest
    });
    const builtAt = new Date().toISOString();
    const externalLocation = `s3://${item.bucket}/${key}`;
    const metadata = {
      [OWNER_KEY]: owner,
      pipelineResourceId: input.binding.resourceId,
      sourceOutputId: item.artifact.targetId,
      sourceId: item.definition.sourceId,
      locator: item.definition.locator,
      externalLocation,
      format: "parquet",
      transactionType,
      externalPrefix: item.externalPrefix,
      schema: item.artifact.columns,
      rowCount: item.artifact.rowCount,
      typeDisplay: "Virtual Table",
      locationDisplay: externalLocation,
      updatedViaDisplay: transactionType === "APPEND"
        ? "Pipeline Builder external append-only incremental build"
        : "Pipeline Builder external snapshot",
      description: "Governed external Parquet pointer published by Pipeline Builder.",
      security: item.artifact.provenance.security,
      contractDigest,
      ...(item.artifact.outputContract ? { outputContract: item.artifact.outputContract } : {}),
      ...(written.etag ? { objectEtag: written.etag } : {}),
      builtAt
    };
    if (!existing) {
      await input.projects.createResource(input.binding.projectId, {
        ...accessOptions,
        resourceId: item.definition.virtualTableId,
        name: item.definition.title,
        kind: "link",
        resourceType: RESOURCE_TYPE,
        icon: "panel-table",
        status: "active",
        section: "datasetPreview",
        tags: ["virtual-table", "pipeline-output", "external"],
        metadata,
        actor: input.actor
      });
    } else {
      await input.projects.updateResource(input.binding.projectId, item.definition.virtualTableId, {
        ...accessOptions,
        actor: input.actor,
        expectedUpdatedAt: existing.updatedAt,
        name: item.definition.title,
        status: "active",
        tags: ["virtual-table", "pipeline-output", "external"],
        metadata
      });
    }
    publications.push({
      virtualTableId: item.definition.virtualTableId,
      sourceOutputId: item.artifact.targetId,
      sourceId: item.definition.sourceId,
      status: "built",
      transactionType,
      contractDigest,
      externalLocation,
      externalPrefix: item.externalPrefix,
      ...(written.etag ? { objectEtag: written.etag } : {}),
      builtAt
    });
  }
  return publications;
}

function validateVirtualTableArtifacts(
  artifacts: PipelineDeploymentArtifact[],
  storage?: { bucket: string; prefix: string }
) {
  const ids = new Set<string>();
  return artifacts.filter((artifact) => artifact.virtualTableOutput).map((artifact) => {
    const definition = artifact.virtualTableOutput!;
    if (ids.has(definition.virtualTableId)) throw virtualTableError(`duplicate Virtual Table ${definition.virtualTableId}`, 400);
    ids.add(definition.virtualTableId);
    if (definition.sourceId !== S3_SOURCE_ID || definition.locator.kind !== "object_storage" || definition.locator.format !== "parquet") {
      throw virtualTableError(`Virtual Table ${definition.virtualTableId} has no installed external writer`, 422);
    }
    const config = storage ?? s3SourceConfig();
    const relativePath = safeRelativePath(definition.locator.path);
    const prefix = config.prefix.replace(/^\/+|\/+$/g, "");
    const prefixPath = [prefix, relativePath].filter(Boolean).join("/");
    const baseKey = `${prefixPath}/part-00000.parquet`;
    validatePipelineOutputArtifactFormat(artifact, "parquet");
    return {
      artifact,
      baseKey,
      bucket: config.bucket,
      definition,
      externalPrefix: `s3://${config.bucket}/${prefixPath}`,
      prefixPath
    };
  });
}

function virtualTableContractDigest(
  artifact: PipelineDeploymentArtifact,
  definition: NonNullable<PipelineDeploymentArtifact["virtualTableOutput"]>,
  body: Buffer
): string {
  return createHash("sha256").update(JSON.stringify({
    definition,
    columns: artifact.columns,
    rowCount: artifact.rowCount,
    security: artifact.provenance.security,
    contentSha256: createHash("sha256").update(body).digest("hex"),
    outputContract: artifact.outputContract
  })).digest("hex");
}

function appendPartKey(prefixPath: string, materializedAt: string, contractDigest: string): string {
  const timestamp = materializedAt.replace(/[^A-Za-z0-9_-]+/g, "-");
  return `${prefixPath}/part-${timestamp}-${contractDigest.slice(0, 16)}.parquet`;
}

async function writeS3Object(write: PipelineVirtualTableObjectWrite): Promise<{ etag?: string }> {
  const config = s3SourceConfig();
  if (config.bucket !== write.bucket) throw virtualTableError("Virtual Table S3 bucket changed during publication", 409);
  return withS3Client(config, async (client) => {
    const response = await client.send(new PutObjectCommand({
      Bucket: write.bucket,
      Key: write.key,
      Body: write.body,
      ContentType: write.contentType,
      Metadata: { "pipeline-contract-digest": write.contractDigest }
    }));
    return response.ETag ? { etag: response.ETag.replace(/^"|"$/g, "") } : {};
  });
}

function safeRelativePath(value: string): string {
  const path = value.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  if (!path || path.split("/").some((segment) => !segment || segment === "." || segment === "..")) {
    throw virtualTableError("Virtual Table object-storage path must be a safe relative prefix", 400);
  }
  return path;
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

function virtualTableError(message: string, status = 422): VirtualTableError {
  const error = new Error(message) as VirtualTableError;
  error.status = status;
  return error;
}
