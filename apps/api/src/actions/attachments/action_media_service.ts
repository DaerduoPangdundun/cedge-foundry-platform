import { randomUUID } from "node:crypto";
import type {
  ActionMediaReference,
  ActionMediaUploadReference,
  ActionTypeDefinition,
  WriteProposalRecord
} from "#shared/actions";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformActionMediaPersistence,
  PlatformActionMediaUploadRecord
} from "../../core/persistence/platform_action_media_persistence.js";

export const ACTION_MEDIA_UPLOAD_MAX_BYTES = 200 * 1024 * 1024;
const MEDIA_STAGING_TTL_MS = 24 * 60 * 60 * 1000;
const MEDIA_PROPOSAL_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface ActionMediaScope {
  actionTypeId: string;
  parameterId: string;
  projectId: string;
  organizationId: string;
  spaceId: string;
  principalId: string;
}

export class ActionMediaService {
  private readonly mediaPersistence: PlatformActionMediaPersistence;

  constructor(
    private readonly blobStore: PlatformBlobStore,
    persistence: PlatformPersistenceService,
    private readonly namespace: string,
    private readonly now: () => Date = () => new Date()
  ) {
    if (!persistence.actionMedia) {
      throw new Error("Action Media persistence extension is unavailable");
    }
    this.mediaPersistence = persistence.actionMedia;
  }

  async stage(
    content: Buffer,
    fileName: string,
    contentType: string,
    mediaSourceRid: string,
    scope: ActionMediaScope
  ): Promise<{ media: ActionMediaUploadReference; expiresAt: string }> {
    if (!content.length) throw new Error("media file is empty");
    if (content.length > ACTION_MEDIA_UPLOAD_MAX_BYTES) {
      throw new Error(`media file exceeds the ${ACTION_MEDIA_UPLOAD_MAX_BYTES} byte upload limit`);
    }
    await this.cleanupExpired(scope);
    const uploadId = randomUUID();
    const mediaId = randomUUID();
    const createdAt = this.now().toISOString();
    const expiresAt = new Date(this.now().getTime() + MEDIA_STAGING_TTL_MS).toISOString();
    const blob = await this.blobStore.write({
      collection: `action-media-${uploadId}`,
      content,
      fileName: normalizedFileName(fileName),
      mediaType: normalizedContentType(contentType),
      metadata: { mediaSourceRid, projectId: scope.projectId }
    });
    const media: ActionMediaUploadReference = {
      kind: "action_media_upload",
      uploadId,
      mediaSourceRid,
      fileName: normalizedFileName(fileName),
      contentType: normalizedContentType(contentType),
      sizeBytes: blob.sizeBytes,
      sha256: blob.sha256
    };
    const payload: PlatformActionMediaUploadRecord = {
      ...media,
      blobRef: blob.blobRef,
      actionTypeId: scope.actionTypeId,
      parameterId: scope.parameterId,
      projectId: scope.projectId,
      uploadedBy: scope.principalId,
      status: "staged",
      mediaId,
      createdAt,
      expiresAt
    };
    await this.mediaPersistence.upsertUpload(this.namespace, scope, {
      recordId: uploadId,
      payload,
      createdAt,
      updatedAt: createdAt
    });
    return { media, expiresAt };
  }

  async stageStream(
    content: AsyncIterable<Uint8Array>,
    fileName: string,
    contentType: string,
    mediaSourceRid: string,
    scope: ActionMediaScope
  ): Promise<{ media: ActionMediaUploadReference; expiresAt: string }> {
    if (!this.blobStore.writeStream) throw new Error("streaming Action Media blob storage is unavailable");
    await this.cleanupExpired(scope);
    const uploadId = randomUUID();
    const mediaId = randomUUID();
    const createdAt = this.now().toISOString();
    const expiresAt = new Date(this.now().getTime() + MEDIA_STAGING_TTL_MS).toISOString();
    const blob = await this.blobStore.writeStream({
      collection: `action-media-${uploadId}`,
      content,
      fileName: normalizedFileName(fileName),
      mediaType: normalizedContentType(contentType),
      metadata: { mediaSourceRid, projectId: scope.projectId },
      validateBeforePublish: ({ sizeBytes }) => {
        if (!sizeBytes) throw new Error("media file is empty");
        if (sizeBytes > ACTION_MEDIA_UPLOAD_MAX_BYTES) {
          throw new Error(`media file exceeds the ${ACTION_MEDIA_UPLOAD_MAX_BYTES} byte upload limit`);
        }
      }
    });
    const media: ActionMediaUploadReference = {
      kind: "action_media_upload",
      uploadId,
      mediaSourceRid,
      fileName: normalizedFileName(fileName),
      contentType: normalizedContentType(contentType),
      sizeBytes: blob.sizeBytes,
      sha256: blob.sha256
    };
    const payload: PlatformActionMediaUploadRecord = {
      ...media,
      blobRef: blob.blobRef,
      actionTypeId: scope.actionTypeId,
      parameterId: scope.parameterId,
      projectId: scope.projectId,
      uploadedBy: scope.principalId,
      status: "staged",
      mediaId,
      createdAt,
      expiresAt
    };
    await this.mediaPersistence.upsertUpload(this.namespace, scope, {
      recordId: uploadId,
      payload,
      createdAt,
      updatedAt: createdAt
    });
    return { media, expiresAt };
  }

  async validateAndNormalizeParameters(
    actionType: ActionTypeDefinition,
    parameters: Record<string, unknown> | undefined,
    scope: Omit<ActionMediaScope, "parameterId">
  ): Promise<
    | { ok: true; parameters: Record<string, unknown> | undefined; mediaUploadIds: string[] }
    | { ok: false; error: string }
  > {
    if (!parameters) return { ok: true, parameters, mediaUploadIds: [] };
    const normalized = { ...parameters };
    const mediaUploadIds: string[] = [];
    for (const parameter of actionType.parameters.filter((item) => item.type === "media_reference")) {
      const reference = parsedUploadReference(parameters[parameter.id]);
      if (!reference) {
        if (parameters[parameter.id] === undefined || parameters[parameter.id] === null || parameters[parameter.id] === "") continue;
        return { ok: false, error: `Action parameter '${parameter.id}' requires one staged media upload.` };
      }
      const record = await this.mediaPersistence.getUpload(
        this.namespace,
        reference.uploadId,
        scope
      );
      if (!record
        || record.payload.status === "deleted"
        || record.payload.uploadedBy !== scope.principalId
        || record.payload.actionTypeId !== scope.actionTypeId
        || record.payload.parameterId !== parameter.id
        || record.payload.projectId !== scope.projectId
        || record.payload.mediaSourceRid !== parameter.mediaSourceRid
        || record.payload.sha256 !== reference.sha256
        || record.payload.sizeBytes !== reference.sizeBytes
        || Date.parse(record.payload.expiresAt) <= this.now().getTime()) {
        return { ok: false, error: `Media upload '${reference.uploadId}' is unavailable in this governed Action scope.` };
      }
      normalized[parameter.id] = mediaReference(record.payload);
      mediaUploadIds.push(reference.uploadId);
    }
    return { ok: true, parameters: normalized, mediaUploadIds };
  }

  async bindToProposal(
    uploadIds: string[],
    proposalId: string,
    scope: Omit<ActionMediaScope, "parameterId">
  ): Promise<void> {
    for (const uploadId of new Set(uploadIds)) {
      const record = await this.findUpload(uploadId, scope);
      if (!record) throw new Error(`media upload '${uploadId}' is unavailable`);
      if (record.payload.proposalId && record.payload.proposalId !== proposalId) {
        throw new Error(`media upload '${uploadId}' is already bound to another proposal`);
      }
      const updatedAt = this.now().toISOString();
      await this.mediaPersistence.upsertUpload(this.namespace, scope, {
        ...record,
        payload: {
          ...record.payload,
          status: "proposal_bound",
          proposalId,
          expiresAt: new Date(this.now().getTime() + MEDIA_PROPOSAL_TTL_MS).toISOString()
        },
        updatedAt
      }, { updatedAt: record.updatedAt });
    }
  }

  async discardProposal(
    proposalId: string,
    scope: Pick<ActionMediaScope, "organizationId" | "spaceId">
  ): Promise<number> {
    const records = await this.mediaPersistence.listUploads(this.namespace, {
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      limit: 1000,
      proposalId
    });
    let deleted = 0;
    for (const record of records) {
      if (record.payload.status !== "proposal_bound") continue;
      await this.blobStore.delete(record.payload.blobRef);
      const updatedAt = this.now().toISOString();
      await this.mediaPersistence.upsertUpload(this.namespace, scope, {
        ...record,
        payload: { ...record.payload, status: "deleted" },
        updatedAt
      }, { updatedAt: record.updatedAt });
      deleted += 1;
    }
    return deleted;
  }

  async commitExecutedProposal(proposal: WriteProposalRecord): Promise<number> {
    const scope = proposalMediaScope(proposal);
    if (!scope) throw new Error("executed media proposal requires tenant, project, and principal scope");
    const references = mediaReferencesInProposal(proposal);
    let committed = 0;
    for (const reference of references) {
      const record = await this.findUpload(reference.uploadId, scope);
      if (!record || record.payload.proposalId !== proposal.proposalId) {
        throw new Error(`media upload '${reference.uploadId}' is not bound to executed proposal`);
      }
      const existing = await this.mediaPersistence.getMedia(
        this.namespace,
        reference.mediaSourceRid,
        reference.mediaId,
        scope
      );
      if (!existing) {
        const createdAt = this.now().toISOString();
        await this.mediaPersistence.upsertMedia(this.namespace, scope, {
          recordId: `${encodeURIComponent(reference.mediaSourceRid)}:${reference.mediaId}`,
          payload: {
            ...reference,
            blobRef: record.payload.blobRef,
            projectId: scope.projectId,
            proposalId: proposal.proposalId,
            actionTypeId: scope.actionTypeId,
            createdBy: scope.principalId,
            createdAt
          },
          createdAt,
          updatedAt: createdAt
        });
        committed += 1;
      }
      const updatedAt = this.now().toISOString();
      await this.mediaPersistence.upsertUpload(this.namespace, scope, {
        ...record,
        payload: { ...record.payload, status: "committed" },
        updatedAt
      }, { updatedAt: record.updatedAt });
    }
    return committed;
  }

  async listCommitted(
    mediaSourceRid: string,
    projectId: string,
    scope: Pick<ActionMediaScope, "organizationId" | "spaceId">,
    limit = 100
  ): Promise<ActionMediaReference[]> {
    const source = mediaSourceRid.trim();
    const project = projectId.trim();
    if (!source || !project) return [];
    const records = await this.mediaPersistence.listMedia(this.namespace, {
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      limit: Math.min(500, Math.max(1, Math.round(limit))),
      mediaSourceRid: source,
      projectId: project
    });
    return records
      .sort((left, right) => right.payload.createdAt.localeCompare(left.payload.createdAt))
      .map((record) => mediaReference(record.payload));
  }

  async streamCommitted(
    mediaSourceRid: string,
    mediaId: string,
    projectId: string,
    scope: Pick<ActionMediaScope, "organizationId" | "spaceId">
  ): Promise<{ stream: AsyncIterable<Buffer>; media: ActionMediaReference } | null> {
    const record = await this.mediaPersistence.getMedia(
      this.namespace,
      mediaSourceRid.trim(),
      mediaId.trim(),
      scope
    );
    if (
      !record
      || record.payload.mediaSourceRid !== mediaSourceRid.trim()
      || record.payload.mediaId !== mediaId.trim()
      || record.payload.projectId !== projectId.trim()
    ) {
      return null;
    }
    return {
      stream: this.blobStore.stream(record.payload.blobRef),
      media: mediaReference(record.payload)
    };
  }

  async cleanupExpired(
    scope: Pick<ActionMediaScope, "organizationId" | "spaceId">,
    limit = 100
  ): Promise<number> {
    const records = await this.mediaPersistence.listUploads(this.namespace, {
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      limit
    });
    let deleted = 0;
    for (const record of records) {
      if (!["staged", "proposal_bound"].includes(record.payload.status)
        || Date.parse(record.payload.expiresAt) > this.now().getTime()) continue;
      await this.blobStore.delete(record.payload.blobRef);
      const updatedAt = this.now().toISOString();
      await this.mediaPersistence.upsertUpload(this.namespace, scope, {
        ...record,
        payload: { ...record.payload, status: "deleted" },
        updatedAt
      }, { updatedAt: record.updatedAt });
      deleted += 1;
    }
    return deleted;
  }

  private async findUpload(uploadId: string, scope: Omit<ActionMediaScope, "parameterId">) {
    const record = await this.mediaPersistence.getUpload(this.namespace, uploadId, {
      organizationId: scope.organizationId,
      spaceId: scope.spaceId
    });
    return record
      && record.payload.actionTypeId === scope.actionTypeId
      && record.payload.projectId === scope.projectId
      && record.payload.uploadedBy === scope.principalId
      ? record
      : null;
  }
}


function parsedUploadReference(value: unknown): ActionMediaUploadReference | undefined {
  let candidate = value;
  if (typeof candidate === "string") {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return undefined;
    }
  }
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return undefined;
  const record = candidate as Record<string, unknown>;
  return record.kind === "action_media_upload"
    && typeof record.uploadId === "string"
    && typeof record.mediaSourceRid === "string"
    && typeof record.fileName === "string"
    && typeof record.contentType === "string"
    && typeof record.sizeBytes === "number"
    && typeof record.sha256 === "string"
    ? record as unknown as ActionMediaUploadReference
    : undefined;
}

function mediaReference(
  record: Pick<
    PlatformActionMediaUploadRecord,
    | "mediaId"
    | "uploadId"
    | "mediaSourceRid"
    | "fileName"
    | "contentType"
    | "sizeBytes"
    | "sha256"
  >
): ActionMediaReference {
  return {
    kind: "media_reference",
    mediaId: record.mediaId,
    uploadId: record.uploadId,
    mediaSourceRid: record.mediaSourceRid,
    fileName: record.fileName,
    contentType: record.contentType,
    sizeBytes: record.sizeBytes,
    sha256: record.sha256
  };
}

function mediaReferencesInProposal(proposal: WriteProposalRecord): ActionMediaReference[] {
  const references: ActionMediaReference[] = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    if (record.kind === "media_reference"
      && typeof record.mediaId === "string"
      && typeof record.uploadId === "string"
      && typeof record.mediaSourceRid === "string") {
      references.push(record as unknown as ActionMediaReference);
    }
  };
  Object.values(proposal.parameters ?? {}).forEach(visit);
  return [...new Map(references.map((reference) => [reference.uploadId, reference])).values()];
}

function proposalMediaScope(proposal: WriteProposalRecord): Omit<ActionMediaScope, "parameterId"> | undefined {
  if (!proposal.actionTypeId || !proposal.projectId || !proposal.organizationId || !proposal.spaceId || !proposal.requestedBy) {
    return undefined;
  }
  return {
    actionTypeId: proposal.actionTypeId,
    projectId: proposal.projectId,
    organizationId: proposal.organizationId,
    spaceId: proposal.spaceId,
    principalId: proposal.requestedBy
  };
}

function normalizedFileName(value: string): string {
  return value.trim().replace(/[\u0000-\u001f]/g, "").slice(0, 255) || "media";
}

function normalizedContentType(value: string): string {
  return value.trim().slice(0, 255) || "application/octet-stream";
}
