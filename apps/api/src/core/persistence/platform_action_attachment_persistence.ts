import { createHash } from "node:crypto";
import type {
  PlatformPersistenceRecord,
  PlatformPersistenceRecordPayloadTextFilter,
  PlatformPersistenceRecordWriteExpectation
} from "./platform_persistence_primitives.js";

const ATTACHMENT_AREA = "action-attachments";
const ATTACHMENT_RECORD_TYPE = "action_attachment";
const ATTACHMENT_TENANT_RECORD_TYPE = "action_attachment_tenant";

export interface PlatformActionAttachmentTenantRecord {
  organizationId: string;
  spaceId: string;
  registeredAt: string;
}

export interface PlatformActionAttachmentScope {
  organizationId: string;
  spaceId: string;
}

export interface PlatformActionAttachmentListOptions extends PlatformActionAttachmentScope {
  limit: number;
  payloadTextFilters?: PlatformPersistenceRecordPayloadTextFilter[];
}

export interface PlatformActionAttachmentPersistence {
  getAttachment<T>(
    namespace: string,
    attachmentId: string,
    scope: PlatformActionAttachmentScope
  ): Promise<PlatformPersistenceRecord<T> | null>;
  listAttachments<T>(
    namespace: string,
    options: PlatformActionAttachmentListOptions
  ): Promise<Array<PlatformPersistenceRecord<T>>>;
  upsertAttachment<T>(
    namespace: string,
    scope: PlatformActionAttachmentScope,
    record: PlatformActionAttachmentStoredRecord<T>,
    expected?: PlatformPersistenceRecordWriteExpectation
  ): Promise<void>;
  listTenantScopes(
    namespace: string,
    limit: number
  ): Promise<Array<PlatformPersistenceRecord<PlatformActionAttachmentTenantRecord>>>;
  registerTenantScope(
    namespace: string,
    scope: PlatformActionAttachmentScope,
    registeredAt: string
  ): Promise<void>;
}

export type PlatformActionAttachmentStoredRecord<T> =
  Omit<PlatformPersistenceRecord<T>, "namespace" | "area" | "recordType" | "organizationId" | "spaceId">
  & Partial<Pick<PlatformPersistenceRecord<T>, "namespace" | "area" | "recordType" | "organizationId" | "spaceId">>;

interface PlatformActionAttachmentPrimitiveStore {
  getRecord<T>(key: {
    namespace: string;
    area: string;
    organizationId: string;
    spaceId: string;
    recordType: string;
    recordId: string;
  }): Promise<PlatformPersistenceRecord<T> | null>;
  listRecords<T>(query: {
    namespace: string;
    area: string;
    organizationId?: string;
    spaceId?: string;
    recordType: string;
    limit: number;
    payloadTextFilters?: PlatformPersistenceRecordPayloadTextFilter[];
  }): Promise<Array<PlatformPersistenceRecord<T>>>;
  upsertRecord<T>(
    record: PlatformPersistenceRecord<T>,
    expected?: PlatformPersistenceRecordWriteExpectation
  ): Promise<void>;
}

export function createPlatformActionAttachmentPersistence(
  store: PlatformActionAttachmentPrimitiveStore
): PlatformActionAttachmentPersistence {
  return {
    getAttachment: (namespace, attachmentId, scope) => store.getRecord({
      namespace,
      area: ATTACHMENT_AREA,
      recordType: ATTACHMENT_RECORD_TYPE,
      recordId: attachmentId,
      ...scope
    }),
    listAttachments: (namespace, options) => store.listRecords({
      namespace,
      area: ATTACHMENT_AREA,
      recordType: ATTACHMENT_RECORD_TYPE,
      ...options,
      limit: boundedLimit(options.limit, 1000)
    }),
    upsertAttachment: (namespace, scope, record, expected) => store.upsertRecord({
      ...record,
      namespace,
      area: ATTACHMENT_AREA,
      recordType: ATTACHMENT_RECORD_TYPE,
      ...scope
    }, expected),
    listTenantScopes: (namespace, limit) => store.listRecords({
      namespace,
      area: ATTACHMENT_AREA,
      recordType: ATTACHMENT_TENANT_RECORD_TYPE,
      limit: boundedLimit(limit, 1000)
    }),
    registerTenantScope: async (namespace, scope, registeredAt) => {
      await store.upsertRecord({
        namespace,
        area: ATTACHMENT_AREA,
        recordType: ATTACHMENT_TENANT_RECORD_TYPE,
        recordId: platformActionAttachmentTenantRecordId(scope),
        payload: { ...scope, registeredAt },
        createdAt: registeredAt,
        updatedAt: registeredAt
      });
    }
  };
}

export function platformActionAttachmentTenantRecordId(scope: PlatformActionAttachmentScope): string {
  return createHash("sha256")
    .update(`${scope.organizationId}\u0000${scope.spaceId}`)
    .digest("hex");
}

function boundedLimit(value: number, maximum: number): number {
  return Math.min(maximum, Math.max(1, Math.round(value)));
}
