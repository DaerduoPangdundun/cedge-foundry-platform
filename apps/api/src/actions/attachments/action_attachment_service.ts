import { randomUUID } from "node:crypto";
import type {
  ActionAttachmentReference,
  ActionTypeDefinition,
  WriteExecutionOutboxRecord,
  WriteProposalRecord
} from "#shared/actions";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformActionAttachmentPersistence } from "../../core/persistence/platform_action_attachment_persistence.js";

export const ACTION_ATTACHMENT_MAX_BYTES = 200 * 1024 * 1024;
export const ACTION_ATTACHMENT_STAGING_TTL_MS = 24 * 60 * 60 * 1000;
export const ACTION_ATTACHMENT_LINK_RECONCILIATION_GRACE_MS = 60 * 60 * 1000;
const ACTION_ATTACHMENT_PROPOSAL_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface ActionAttachmentScope {
  actionTypeId: string;
  parameterId: string;
  projectId: string;
  organizationId: string;
  spaceId: string;
  principalId: string;
}

interface ActionAttachmentRecord extends ActionAttachmentReference {
  blobRef: string;
  actionTypeId: string;
  parameterId: string;
  projectId: string;
  organizationId: string;
  spaceId: string;
  uploadedBy: string;
  status: "staged" | "proposal_bound" | "linked" | "deleted";
  proposalId?: string;
  linkedObjects?: ActionAttachmentObjectLink[];
  createdAt: string;
  expiresAt: string;
}

export interface ActionAttachmentObjectLink {
  objectTypeId: string;
  objectId: string;
  propertyId: string;
  linkedAt: string;
  linkedBy?: string;
  unlinkedAt?: string;
}

export interface ActionAttachmentObjectReader {
  get(
    objectTypeId: string,
    objectId: string,
    access: PlatformObjectSetAccessRequest,
    scope?: { scope?: "all" | "global" | "project" }
  ): Promise<{ properties: Record<string, unknown> } | null>;
}

export type ActionAttachmentObjectAccessResolver = (
  principalId: string,
  scope: Pick<ActionAttachmentScope, "projectId" | "organizationId" | "spaceId">
) => Promise<PlatformObjectSetAccessRequest | null>;

export interface ActionAttachmentReconciliationResult {
  scanned: number;
  updated: number;
  deleted: number;
  failed: number;
}

export class ActionAttachmentService {
  private readonly attachments: PlatformActionAttachmentPersistence;
  private resolveObjectAccess?: ActionAttachmentObjectAccessResolver;

  constructor(
    private readonly blobStore: PlatformBlobStore,
    private readonly persistence: PlatformPersistenceService,
    private readonly namespace: string,
    private readonly now: () => Date = () => new Date()
  ) {
    if (!persistence.actionAttachments) {
      throw new Error("Action attachment persistence is required");
    }
    this.attachments = persistence.actionAttachments;
  }

  attachObjectAccessResolver(resolver: ActionAttachmentObjectAccessResolver): void {
    this.resolveObjectAccess = resolver;
  }

  async stage(
    content: Buffer,
    fileName: string,
    contentType: string,
    scope: ActionAttachmentScope
  ): Promise<{ attachment: ActionAttachmentReference; expiresAt: string }> {
    if (!content.length) throw new Error("attachment file is empty");
    if (content.length > ACTION_ATTACHMENT_MAX_BYTES) {
      throw new Error(`attachment exceeds the ${ACTION_ATTACHMENT_MAX_BYTES} byte file limit`);
    }
    await this.registerTenantScope(scope);
    await this.cleanupExpired(scope);
    const attachmentId = randomUUID();
    const createdAt = this.now().toISOString();
    const expiresAt = new Date(this.now().getTime() + ACTION_ATTACHMENT_STAGING_TTL_MS).toISOString();
    const blob = await this.blobStore.write({
      collection: `action-attachment-${attachmentId}`,
      content,
      fileName: normalizedFileName(fileName),
      mediaType: normalizedContentType(contentType),
      metadata: {
        actionTypeId: scope.actionTypeId,
        parameterId: scope.parameterId,
        projectId: scope.projectId
      }
    });
    const attachment: ActionAttachmentReference = {
      kind: "action_attachment",
      attachmentId,
      fileName: normalizedFileName(fileName),
      contentType: normalizedContentType(contentType),
      sizeBytes: blob.sizeBytes,
      sha256: blob.sha256
    };
    const payload: ActionAttachmentRecord = {
      ...attachment,
      blobRef: blob.blobRef,
      ...scope,
      uploadedBy: scope.principalId,
      status: "staged",
      createdAt,
      expiresAt
    };
    await this.attachments.upsertAttachment(this.namespace, scope, {
      recordId: attachmentId,
      payload,
      createdAt,
      updatedAt: createdAt
    });
    return { attachment, expiresAt };
  }

  async stageStream(
    content: AsyncIterable<Uint8Array>,
    fileName: string,
    contentType: string,
    scope: ActionAttachmentScope
  ): Promise<{ attachment: ActionAttachmentReference; expiresAt: string }> {
    if (!this.blobStore.writeStream) throw new Error("streaming attachment blob storage is unavailable");
    await this.registerTenantScope(scope);
    await this.cleanupExpired(scope);
    const attachmentId = randomUUID();
    const createdAt = this.now().toISOString();
    const expiresAt = new Date(this.now().getTime() + ACTION_ATTACHMENT_STAGING_TTL_MS).toISOString();
    const blob = await this.blobStore.writeStream({
      collection: `action-attachment-${attachmentId}`,
      content,
      fileName: normalizedFileName(fileName),
      mediaType: normalizedContentType(contentType),
      metadata: {
        actionTypeId: scope.actionTypeId,
        parameterId: scope.parameterId,
        projectId: scope.projectId
      },
      validateBeforePublish: ({ sizeBytes }) => {
        if (!sizeBytes) throw new Error("attachment file is empty");
        if (sizeBytes > ACTION_ATTACHMENT_MAX_BYTES) {
          throw new Error(`attachment exceeds the ${ACTION_ATTACHMENT_MAX_BYTES} byte file limit`);
        }
      }
    });
    const attachment: ActionAttachmentReference = {
      kind: "action_attachment",
      attachmentId,
      fileName: normalizedFileName(fileName),
      contentType: normalizedContentType(contentType),
      sizeBytes: blob.sizeBytes,
      sha256: blob.sha256
    };
    const payload: ActionAttachmentRecord = {
      ...attachment,
      blobRef: blob.blobRef,
      ...scope,
      uploadedBy: scope.principalId,
      status: "staged",
      createdAt,
      expiresAt
    };
    await this.attachments.upsertAttachment(this.namespace, scope, {
      recordId: attachmentId,
      payload,
      createdAt,
      updatedAt: createdAt
    });
    return { attachment, expiresAt };
  }

  async cleanupExpired(
    scope: Pick<ActionAttachmentScope, "organizationId" | "spaceId">,
    limit = 100
  ): Promise<number> {
    const records = await this.attachments.listAttachments<ActionAttachmentRecord>(this.namespace, {
      ...scope,
      limit
    });
    let deleted = 0;
    for (const record of records) {
      if (!["staged", "proposal_bound"].includes(record.payload.status)
        || Date.parse(record.payload.expiresAt) > this.now().getTime()) continue;
      await this.blobStore.delete(record.payload.blobRef);
      const updatedAt = this.now().toISOString();
      await this.attachments.upsertAttachment(this.namespace, scope, {
        ...record,
        payload: { ...record.payload, status: "deleted" },
        updatedAt
      }, { updatedAt: record.updatedAt });
      deleted += 1;
    }
    return deleted;
  }

  async validateAndNormalizeParameters(
    actionType: ActionTypeDefinition,
    parameters: Record<string, unknown> | undefined,
    scope: Omit<ActionAttachmentScope, "parameterId">
  ): Promise<
    | { ok: true; parameters: Record<string, unknown> | undefined; attachmentIds: string[] }
    | { ok: false; error: string }
  > {
    if (!parameters) return { ok: true, parameters, attachmentIds: [] };
    const normalized = { ...parameters };
    const attachmentIds: string[] = [];
    for (const parameter of actionType.parameters.filter((item) => item.type === "attachment")) {
      const value = parameters[parameter.id];
      if (value === undefined || value === null || value === "") continue;
      const references = parsedAttachmentReferences(value);
      if (!references || (!parameter.allowMultiple && references.length !== 1)) {
        return {
          ok: false,
          error: parameter.allowMultiple
            ? `Action parameter '${parameter.id}' requires uploaded attachment references.`
            : `Action parameter '${parameter.id}' requires exactly one uploaded attachment reference.`
        };
      }
      for (const reference of references) {
        const validated = await this.validateReference(reference, { ...scope, parameterId: parameter.id });
        if (!validated.ok) return validated;
        attachmentIds.push(reference.attachmentId);
      }
      normalized[parameter.id] = parameter.allowMultiple ? references : references[0];
    }
    return { ok: true, parameters: normalized, attachmentIds };
  }

  async bindToProposal(
    attachmentIds: string[],
    proposalId: string,
    scope: Omit<ActionAttachmentScope, "parameterId">
  ): Promise<void> {
    for (const attachmentId of new Set(attachmentIds)) {
      const record = await this.findInActionParameters(attachmentId, scope);
      if (!record) throw new Error(`attachment '${attachmentId}' is unavailable`);
      if (record.payload.proposalId && record.payload.proposalId !== proposalId) {
        throw new Error(`attachment '${attachmentId}' is already bound to another proposal`);
      }
      const updatedAt = this.now().toISOString();
      await this.attachments.upsertAttachment(this.namespace, scope, {
        ...record,
        payload: {
          ...record.payload,
          status: "proposal_bound",
          proposalId,
          expiresAt: new Date(this.now().getTime() + ACTION_ATTACHMENT_PROPOSAL_TTL_MS).toISOString()
        },
        updatedAt
      }, { updatedAt: record.updatedAt });
    }
  }

  async discardProposal(
    proposalId: string,
    scope: Pick<ActionAttachmentScope, "organizationId" | "spaceId">
  ): Promise<number> {
    const records = await this.attachments.listAttachments<ActionAttachmentRecord>(this.namespace, {
      ...scope,
      limit: 1000,
      payloadTextFilters: [{ path: ["proposalId"], equals: proposalId }]
    });
    let deleted = 0;
    for (const record of records) {
      if (record.payload.status !== "proposal_bound") continue;
      await this.blobStore.delete(record.payload.blobRef);
      const updatedAt = this.now().toISOString();
      await this.attachments.upsertAttachment(this.namespace, scope, {
        ...record,
        payload: { ...record.payload, status: "deleted" },
        updatedAt
      }, { updatedAt: record.updatedAt });
      deleted += 1;
    }
    return deleted;
  }

  async linkExecutedProposal(
    proposal: WriteProposalRecord,
    outbox?: WriteExecutionOutboxRecord
  ): Promise<number> {
    const scope = proposalAttachmentScope(proposal);
    if (!scope) throw new Error("executed attachment proposal requires tenant, project, and principal scope");
    const links = proposalAttachmentLinks(proposal, this.now().toISOString(), outbox);
    let linked = 0;
    for (const [attachmentId, requestedLinks] of links) {
      const record = await this.findInActionParameters(attachmentId, scope);
      if (!record) throw new Error(`attachment '${attachmentId}' is unavailable`);
      if (record.payload.proposalId !== proposal.proposalId) {
        throw new Error(`attachment '${attachmentId}' is not bound to proposal '${proposal.proposalId}'`);
      }
      const existing = record.payload.linkedObjects ?? [];
      const merged = uniqueObjectLinks([...existing, ...requestedLinks]);
      if (merged.length > 10) {
        throw new Error(`attachment '${attachmentId}' exceeds the 10-object lifetime link limit`);
      }
      const updatedAt = this.now().toISOString();
      await this.attachments.upsertAttachment(this.namespace, scope, {
        ...record,
        payload: {
          ...record.payload,
          status: "linked",
          linkedObjects: merged
        },
        updatedAt
      }, { updatedAt: record.updatedAt });
      linked += merged.length - existing.length;
    }
    return linked;
  }

  async readLinked(
    attachmentId: string,
    objectTypeId: string,
    objectId: string,
    scope: Pick<ActionAttachmentScope, "organizationId" | "spaceId">
  ): Promise<{ content: Buffer; attachment: ActionAttachmentReference } | null> {
    const record = await this.linkedRecord(attachmentId, objectTypeId, objectId, scope);
    if (!record) return null;
    return {
      content: await this.blobStore.read(record.payload.blobRef),
      attachment: attachmentReference(record.payload)
    };
  }

  async streamLinked(
    attachmentId: string,
    objectTypeId: string,
    objectId: string,
    scope: Pick<ActionAttachmentScope, "organizationId" | "spaceId">
  ): Promise<{ stream: AsyncIterable<Buffer>; attachment: ActionAttachmentReference } | null> {
    const record = await this.linkedRecord(attachmentId, objectTypeId, objectId, scope);
    if (!record) return null;
    return {
      stream: this.blobStore.stream(record.payload.blobRef),
      attachment: attachmentReference(record.payload)
    };
  }

  async objectPropertyReferencesAttachment(
    attachmentId: string,
    objectTypeId: string,
    objectId: string,
    properties: Record<string, unknown>,
    scope: Pick<ActionAttachmentScope, "organizationId" | "spaceId">
  ): Promise<boolean> {
    const record = await this.linkedRecord(attachmentId, objectTypeId, objectId, scope);
    if (!record) return false;
    return (record.payload.linkedObjects ?? []).some((link) =>
      link.objectTypeId === objectTypeId
      && link.objectId === objectId
      && attachmentIdWithin(properties[link.propertyId], attachmentId)
    );
  }

  async reconcileLinkedOrphans(
    objects: ActionAttachmentObjectReader,
    limit = 100
  ): Promise<ActionAttachmentReconciliationResult> {
    const tenants = await this.attachments.listTenantScopes(this.namespace, 1000);
    const result: ActionAttachmentReconciliationResult = {
      scanned: 0,
      updated: 0,
      deleted: 0,
      failed: 0
    };
    for (const tenant of tenants) {
      if (result.scanned >= limit) break;
      const tenantScope = {
        organizationId: tenant.payload.organizationId,
        spaceId: tenant.payload.spaceId
      };
      const records = await this.attachments.listAttachments<ActionAttachmentRecord>(this.namespace, {
        ...tenantScope,
        limit: limit - result.scanned,
        payloadTextFilters: [{ path: ["status"], equals: "linked" }]
      });
      result.scanned += records.length;
      for (const record of records) {
        try {
          const links = record.payload.linkedObjects ?? [];
          let changed = false;
          const reconciled: ActionAttachmentObjectLink[] = [];
          for (const link of links) {
            if (link.unlinkedAt
              || Date.parse(link.linkedAt) + ACTION_ATTACHMENT_LINK_RECONCILIATION_GRACE_MS > this.now().getTime()) {
              reconciled.push(link);
              continue;
            }
            if (!this.resolveObjectAccess) {
              throw new Error("action attachment background authorization refresh is unavailable");
            }
            const linkedBy = link.linkedBy ?? record.payload.uploadedBy;
            if (!linkedBy) {
              throw new Error("action attachment link has no authoritative principal reference");
            }
            const access = await this.resolveObjectAccess(linkedBy, {
              projectId: record.payload.projectId,
              organizationId: record.payload.organizationId,
              spaceId: record.payload.spaceId
            });
            if (!access
              || access.principal?.id !== linkedBy
              || access.projectId !== record.payload.projectId
              || access.organizationId !== record.payload.organizationId
              || access.spaceId !== record.payload.spaceId
              || access.scope !== "project"
              || access.mode !== "read") {
              throw new Error("action attachment background authorization refresh was rejected");
            }
            const object = await objects.get(link.objectTypeId, link.objectId, access, { scope: "project" });
            if (object && attachmentIdWithin(object.properties[link.propertyId], record.payload.attachmentId)) {
              reconciled.push(link);
              continue;
            }
            reconciled.push({ ...link, unlinkedAt: this.now().toISOString() });
            changed = true;
          }
          if (!changed) continue;
          const allUnlinked = reconciled.length > 0 && reconciled.every((link) => Boolean(link.unlinkedAt));
          if (allUnlinked) await this.blobStore.delete(record.payload.blobRef);
          const updatedAt = this.now().toISOString();
          await this.attachments.upsertAttachment(this.namespace, tenantScope, {
            ...record,
            payload: {
              ...record.payload,
              status: allUnlinked ? "deleted" : "linked",
              linkedObjects: reconciled,
              ...(allUnlinked ? { expiresAt: updatedAt } : {})
            },
            updatedAt
          }, { updatedAt: record.updatedAt });
          result.updated += 1;
          if (allUnlinked) result.deleted += 1;
        } catch {
          result.failed += 1;
        }
      }
    }
    return result;
  }

  private async validateReference(
    reference: ActionAttachmentReference,
    scope: ActionAttachmentScope
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const record = await this.attachments.getAttachment<ActionAttachmentRecord>(
      this.namespace,
      reference.attachmentId,
      scope
    );
    if (!record) return { ok: false, error: `Attachment '${reference.attachmentId}' is unavailable in this Action scope.` };
    const stored = record.payload;
    if (stored.status === "deleted" || Date.parse(stored.expiresAt) <= this.now().getTime()) {
      return { ok: false, error: `Attachment '${reference.attachmentId}' has expired.` };
    }
    if (stored.uploadedBy !== scope.principalId
      || stored.actionTypeId !== scope.actionTypeId
      || stored.parameterId !== scope.parameterId
      || stored.projectId !== scope.projectId
      || stored.sha256 !== reference.sha256
      || stored.sizeBytes !== reference.sizeBytes) {
      return { ok: false, error: `Attachment '${reference.attachmentId}' does not match its governed upload record.` };
    }
    return { ok: true };
  }

  private async findInActionParameters(
    attachmentId: string,
    scope: Omit<ActionAttachmentScope, "parameterId">
  ) {
    const records = await this.attachments.listAttachments<ActionAttachmentRecord>(this.namespace, {
      ...scope,
      limit: 1000,
      payloadTextFilters: [
        { path: ["attachmentId"], equals: attachmentId },
        { path: ["actionTypeId"], equals: scope.actionTypeId },
        { path: ["projectId"], equals: scope.projectId },
        { path: ["uploadedBy"], equals: scope.principalId }
      ]
    });
    return records.find((record) => record.recordId === attachmentId);
  }

  private async linkedRecord(
    attachmentId: string,
    objectTypeId: string,
    objectId: string,
    scope: Pick<ActionAttachmentScope, "organizationId" | "spaceId">
  ) {
    const record = await this.attachments.getAttachment<ActionAttachmentRecord>(
      this.namespace,
      attachmentId,
      scope
    );
    if (!record || record.payload.status !== "linked") return null;
    return (record.payload.linkedObjects ?? []).some((link) =>
      !link.unlinkedAt && link.objectTypeId === objectTypeId && link.objectId === objectId
    ) ? record : null;
  }

  private async registerTenantScope(
    scope: Pick<ActionAttachmentScope, "organizationId" | "spaceId">
  ): Promise<void> {
    const registeredAt = this.now().toISOString();
    await this.attachments.registerTenantScope(this.namespace, scope, registeredAt);
  }
}


function parsedAttachmentReferences(value: unknown): ActionAttachmentReference[] | undefined {
  let candidate = value;
  if (typeof candidate === "string") {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return undefined;
    }
  }
  const values = Array.isArray(candidate) ? candidate : [candidate];
  if (!values.length || values.some((item) => !isAttachmentReference(item))) return undefined;
  return values as ActionAttachmentReference[];
}

function isAttachmentReference(value: unknown): value is ActionAttachmentReference {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return record.kind === "action_attachment"
    && typeof record.attachmentId === "string"
    && typeof record.fileName === "string"
    && typeof record.contentType === "string"
    && typeof record.sizeBytes === "number"
    && typeof record.sha256 === "string";
}

function normalizedFileName(value: string): string {
  const name = value.trim().replace(/[\u0000-\u001f]/g, "").slice(0, 255);
  return name || "attachment";
}

function normalizedContentType(value: string): string {
  return value.trim().slice(0, 255) || "application/octet-stream";
}

function attachmentReference(record: ActionAttachmentRecord): ActionAttachmentReference {
  return {
    kind: record.kind,
    attachmentId: record.attachmentId,
    fileName: record.fileName,
    contentType: record.contentType,
    sizeBytes: record.sizeBytes,
    sha256: record.sha256
  };
}

function proposalAttachmentScope(
  proposal: WriteProposalRecord
): Omit<ActionAttachmentScope, "parameterId"> | undefined {
  if (!proposal.actionTypeId
    || !proposal.projectId
    || !proposal.organizationId
    || !proposal.spaceId
    || !proposal.requestedBy) return undefined;
  return {
    actionTypeId: proposal.actionTypeId,
    projectId: proposal.projectId,
    organizationId: proposal.organizationId,
    spaceId: proposal.spaceId,
    principalId: proposal.requestedBy
  };
}

function proposalAttachmentLinks(
  proposal: WriteProposalRecord,
  linkedAt: string,
  outbox?: WriteExecutionOutboxRecord
): Map<string, ActionAttachmentObjectLink[]> {
  const linkedBy = outbox?.requestedBy ?? proposal.requestedBy;
  if (!linkedBy) {
    throw new Error("executed attachment proposal requires an authoritative requester");
  }
  if (outbox?.requestedBy && proposal.requestedBy && outbox.requestedBy !== proposal.requestedBy) {
    throw new Error("executed attachment proposal requester mismatch");
  }
  const links = new Map<string, ActionAttachmentObjectLink[]>();
  for (const action of proposal.actions) {
    if (!action.payloadPreview || typeof action.payloadPreview !== "object" || Array.isArray(action.payloadPreview)) continue;
    const target = parsedObjectTarget(action.target);
    if (!target) continue;
    for (const [propertyId, value] of Object.entries(action.payloadPreview as Record<string, unknown>)) {
      for (const reference of attachmentReferencesWithin(value)) {
        const current = links.get(reference.attachmentId) ?? [];
        current.push({ ...target, propertyId, linkedAt, linkedBy });
        links.set(reference.attachmentId, current);
      }
    }
  }
  const authoritativeLinks = new Map<string, ActionAttachmentObjectLink[]>();
  for (const created of outbox?.executorExecution?.createdObjects ?? []) {
    const edit = createdObjectEdit(outbox?.executorDryRun?.payloadPreview, created.editId)
      ?? proposalCreatedObjectEdit(proposal, created.editId, created.objectTypeId);
    if (!edit || edit.objectTypeId !== created.objectTypeId) continue;
    for (const [propertyId, value] of Object.entries(edit.properties)) {
      for (const reference of attachmentReferencesWithin(value)) {
        const current = authoritativeLinks.get(reference.attachmentId) ?? [];
        current.push({
          objectTypeId: created.objectTypeId,
          objectId: created.objectId,
          propertyId,
          linkedAt,
          linkedBy
        });
        authoritativeLinks.set(reference.attachmentId, current);
      }
    }
  }
  for (const [attachmentId, requestedLinks] of authoritativeLinks) {
    // A create rule's proposal target may contain a client-generated placeholder.
    // Once the executor returns authoritative identities, only those identities
    // may become durable attachment links.
    links.set(attachmentId, requestedLinks);
  }
  return links;
}

function proposalCreatedObjectEdit(
  proposal: WriteProposalRecord,
  editId: string,
  objectTypeId: string
): { objectTypeId: string; properties: Record<string, unknown> } | undefined {
  const action = proposal.actions.find((candidate) =>
    candidate.id === editId
    && isRecord(candidate.payloadPreview)
  );
  return action && isRecord(action.payloadPreview)
    ? { objectTypeId, properties: action.payloadPreview }
    : undefined;
}

function createdObjectEdit(
  payloadPreview: unknown,
  editId: string
): { objectTypeId: string; properties: Record<string, unknown> } | undefined {
  if (!isRecord(payloadPreview) || !isRecord(payloadPreview.editPlan)) return undefined;
  const edits = payloadPreview.editPlan.edits;
  if (!Array.isArray(edits)) return undefined;
  const edit = edits.find((candidate) =>
    isRecord(candidate)
    && candidate.kind === "create_object"
    && candidate.id === editId
    && typeof candidate.objectTypeId === "string"
    && isRecord(candidate.properties)
  );
  return edit && typeof edit.objectTypeId === "string" && isRecord(edit.properties)
    ? { objectTypeId: edit.objectTypeId, properties: edit.properties }
    : undefined;
}

function attachmentReferencesWithin(value: unknown): ActionAttachmentReference[] {
  if (isAttachmentReference(value)) return [value];
  if (Array.isArray(value)) return value.flatMap(attachmentReferencesWithin);
  return [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function attachmentIdWithin(value: unknown, attachmentId: string): boolean {
  if (isAttachmentReference(value)) return value.attachmentId === attachmentId;
  if (Array.isArray(value)) return value.some((item) => attachmentIdWithin(item, attachmentId));
  return false;
}

function parsedObjectTarget(value: string): Pick<ActionAttachmentObjectLink, "objectTypeId" | "objectId"> | undefined {
  const separator = value.indexOf("/");
  if (separator <= 0 || separator === value.length - 1) return undefined;
  return {
    objectTypeId: value.slice(0, separator),
    objectId: value.slice(separator + 1)
  };
}

function uniqueObjectLinks(links: ActionAttachmentObjectLink[]): ActionAttachmentObjectLink[] {
  const unique = new Map<string, ActionAttachmentObjectLink>();
  for (const link of links) {
    const key = `${link.objectTypeId}\u0000${link.objectId}`;
    const existing = unique.get(key);
    unique.set(key, existing?.unlinkedAt ? existing : link);
  }
  return [...unique.values()];
}
