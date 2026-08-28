import { createHash } from "node:crypto";
import type { DataConnectionSecurityMarkings } from "#shared/data-connection";
import type {
  PipelineDeploymentArtifact,
  PipelineLocalOutputRecord,
  PipelineWorkspaceState
} from "#shared/pipeline";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";

type MediaArtifactError = Error & { status?: number };
const MAX_MEDIA_ITEM_BYTES = 200 * 1024 * 1024;

function mediaError(message: string, status = 422): MediaArtifactError {
  const error = new Error(message) as MediaArtifactError;
  error.status = status;
  return error;
}

export async function materializePipelineMediaSetArtifact(input: {
  access: PlatformProjectAccessOptions;
  materializedAt: string;
  output: PipelineLocalOutputRecord;
  projectId: string;
  projects: PlatformProjectService;
  workspace: PipelineWorkspaceState;
}): Promise<PipelineDeploymentArtifact> {
  const actor = input.access.actor?.trim();
  if (!actor) throw mediaError("media set materialization requires verified project access", 403);
  const access = { ...input.access, actor };
  const definition = input.output.mediaSetOutput;
  if (!definition || input.output.preview.kind !== "unstructured") {
    throw mediaError(`pipeline output ${input.output.id} is not a configured media set output`);
  }
  if (definition.transactionMode !== "transactional") {
    throw mediaError(`media set ${definition.mediaSetId} must use transactional mode`);
  }
  const source = localUploadNodeParts(input.output.sourceNodeId);
  if (!source) throw mediaError(`media set ${definition.mediaSetId} requires a project media upload source`);
  const upload = input.workspace.localUploads.find((candidate) => candidate.resourceId === source.resourceId);
  const preview = upload?.files[source.fileIndex];
  if (!upload || !preview || preview.kind !== "unstructured") {
    throw mediaError(`media set ${definition.mediaSetId} source ${input.output.sourceNodeId} is unavailable`);
  }
  if (!input.projects.getResource) throw mediaError("media set materialization requires project resource lookup", 503);
  const resource = (await input.projects.getResource(input.projectId, upload.resourceId, access)).resource;
  const listed = await input.projects.listResourceFiles(input.projectId, upload.resourceId, { ...access, limit: 100 });
  const file = listed.items.find((candidate) => candidate.fileName === preview.fileName);
  if (!file) throw mediaError(`media set source file ${preview.fileName} was not found`);
  if (file.sizeBytes > MAX_MEDIA_ITEM_BYTES) throw mediaError(`media set source file ${file.fileName} exceeds the 200 MB item limit`);
  const readable = await input.projects.readResourceFile(input.projectId, upload.resourceId, file.fileId, access);
  const sha256 = createHash("sha256").update(readable.content).digest("hex");
  if (sha256 !== file.sha256) throw mediaError(`media set source file ${file.fileName} failed SHA-256 verification`, 409);
  const mimeType = normalizedMimeType(file.mimeType ?? preview.mimeType, file.fileName);
  assertMediaContract(definition.mediaSetId, definition.mediaType, definition.format, mimeType);
  const security = mergedSecurity(
    securityFromUnknown(resource.metadata?.security),
    input.output.materializationProvenance?.security
  );
  return {
    targetId: input.output.id,
    nodeKind: "localOutput",
    datasetName: definition.title,
    materializedAt: input.materializedAt,
    rowCount: 1,
    columns: [],
    rows: [],
    mediaSetOutput: definition,
    mediaSetItems: [{
      fileName: file.fileName,
      mimeType,
      sizeBytes: readable.content.byteLength,
      sha256,
      contentBase64: readable.content.toString("base64")
    }],
    provenance: {
      provider: "pipeline_media_set_project_upload",
      sourceIds: [upload.resourceId, file.fileId],
      syncIds: input.output.materializationProvenance?.syncIds ?? [],
      security,
      diagnostics: [
        `Materialized transactional Media Set item from project file ${file.fileName}.`,
        `Project file SHA-256 ${sha256}.`
      ]
    }
  };
}

function localUploadNodeParts(nodeId: string): { resourceId: string; fileIndex: number } | null {
  const match = /^local-upload:(.+):(\d+)$/.exec(nodeId);
  return match ? { resourceId: match[1]!, fileIndex: Number(match[2]) } : null;
}

function normalizedMimeType(value: string | undefined, fileName: string): string {
  const declared = value?.split(";", 1)[0]?.trim().toLowerCase();
  if (declared) return declared;
  const extension = fileName.toLowerCase().split(".").pop();
  const inferred: Record<string, string> = {
    pdf: "application/pdf", txt: "text/plain", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
    webp: "image/webp", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", mp4: "video/mp4", webm: "video/webm"
  };
  const mimeType = extension ? inferred[extension] : undefined;
  if (!mimeType) throw mediaError(`media set source ${fileName} has no supported MIME type`);
  return mimeType;
}

function assertMediaContract(id: string, mediaType: string, format: string, mimeType: string): void {
  const normalizedFormat = format.trim().toLowerCase();
  if (!normalizedFormat || normalizedFormat !== mimeType) {
    throw mediaError(`media set ${id} format ${format || "(blank)"} does not match source MIME type ${mimeType}`);
  }
  const valid = mediaType === "image" ? mimeType.startsWith("image/")
    : mediaType === "audio" ? mimeType.startsWith("audio/")
      : mediaType === "video" ? mimeType.startsWith("video/")
        : mediaType === "document" ? mimeType === "application/pdf" || mimeType.startsWith("text/")
          : mediaType === "multimodal";
  if (!valid) throw mediaError(`media set ${id} media type ${mediaType} is incompatible with ${mimeType}`);
}

function securityFromUnknown(value: unknown): DataConnectionSecurityMarkings | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const candidate = value as { policyId?: unknown; markings?: unknown };
  const policyId = typeof candidate.policyId === "string" && candidate.policyId.trim() ? candidate.policyId.trim() : undefined;
  const markings = Array.isArray(candidate.markings)
    ? candidate.markings.filter((marking): marking is string => typeof marking === "string" && Boolean(marking.trim()))
    : [];
  return { ...(policyId ? { policyId } : {}), markings: [...new Set(markings.map((marking) => marking.trim()))].sort() };
}

function mergedSecurity(
  left: DataConnectionSecurityMarkings | undefined,
  right: DataConnectionSecurityMarkings | undefined
): DataConnectionSecurityMarkings {
  const policies = [...new Set([left?.policyId, right?.policyId].filter((value): value is string => Boolean(value)))];
  if (policies.length > 1) throw mediaError("media set source has conflicting security policies", 409);
  return {
    ...(policies[0] ? { policyId: policies[0] } : {}),
    markings: [...new Set([...(left?.markings ?? []), ...(right?.markings ?? [])])].sort()
  };
}
