import type {
  ActionMediaReference,
  ActionMediaUploadReference
} from "#shared/actions";
import type {
  PlatformPersistenceRecord,
  PlatformPersistenceRecordPayloadTextFilter,
  PlatformPersistenceRecordWriteExpectation
} from "./platform_persistence_primitives.js";

const MEDIA_STAGING_AREA = "action-media-staging";
const MEDIA_STAGING_RECORD_TYPE = "action_media_upload";
const MEDIA_SET_AREA = "media-sets";
const MEDIA_SET_RECORD_TYPE = "media_reference";

export interface PlatformActionMediaTenantScope {
  organizationId: string;
  spaceId: string;
}

export interface PlatformActionMediaUploadRecord extends ActionMediaUploadReference {
  blobRef: string;
  actionTypeId: string;
  parameterId: string;
  projectId: string;
  uploadedBy: string;
  status: "staged" | "proposal_bound" | "committed" | "deleted";
  proposalId?: string;
  mediaId: string;
  createdAt: string;
  expiresAt: string;
}

export interface PlatformActionMediaSetRecord extends ActionMediaReference {
  blobRef: string;
  projectId: string;
  proposalId: string;
  actionTypeId: string;
  createdBy: string;
  createdAt: string;
}

export interface PlatformActionMediaStoredRecord<T> {
  recordId: string;
  payload: T;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformActionMediaUploadListOptions extends PlatformActionMediaTenantScope {
  limit: number;
  proposalId?: string;
}

export interface PlatformActionMediaSetListOptions extends PlatformActionMediaTenantScope {
  mediaSourceRid: string;
  projectId: string;
  limit: number;
}

export interface PlatformActionMediaPersistence {
  getUpload(
    namespace: string,
    uploadId: string,
    scope: PlatformActionMediaTenantScope
  ): Promise<PlatformActionMediaStoredRecord<PlatformActionMediaUploadRecord> | null>;
  listUploads(
    namespace: string,
    options: PlatformActionMediaUploadListOptions
  ): Promise<Array<PlatformActionMediaStoredRecord<PlatformActionMediaUploadRecord>>>;
  upsertUpload(
    namespace: string,
    scope: PlatformActionMediaTenantScope,
    record: PlatformActionMediaStoredRecord<PlatformActionMediaUploadRecord>,
    expected?: PlatformPersistenceRecordWriteExpectation
  ): Promise<void>;
  getMedia(
    namespace: string,
    mediaSourceRid: string,
    mediaId: string,
    scope: PlatformActionMediaTenantScope
  ): Promise<PlatformActionMediaStoredRecord<PlatformActionMediaSetRecord> | null>;
  listMedia(
    namespace: string,
    options: PlatformActionMediaSetListOptions
  ): Promise<Array<PlatformActionMediaStoredRecord<PlatformActionMediaSetRecord>>>;
  upsertMedia(
    namespace: string,
    scope: PlatformActionMediaTenantScope,
    record: PlatformActionMediaStoredRecord<PlatformActionMediaSetRecord>
  ): Promise<void>;
}

interface PlatformActionMediaPrimitiveStore {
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
    organizationId: string;
    spaceId: string;
    recordType: string;
    limit: number;
    payloadTextFilters?: PlatformPersistenceRecordPayloadTextFilter[];
  }): Promise<Array<PlatformPersistenceRecord<T>>>;
  upsertRecord<T>(
    record: PlatformPersistenceRecord<T>,
    expected?: PlatformPersistenceRecordWriteExpectation
  ): Promise<void>;
}

export function createPlatformActionMediaPersistence(
  store: PlatformActionMediaPrimitiveStore
): PlatformActionMediaPersistence {
  return {
    getUpload: async (namespace, uploadId, scope) => storedRecord(
      await store.getRecord<PlatformActionMediaUploadRecord>(
        uploadKey(namespace, uploadId, scope)
      )
    ),
    listUploads: async (namespace, options) => {
      const filters: PlatformPersistenceRecordPayloadTextFilter[] = [];
      if (options.proposalId) {
        filters.push({ path: ["proposalId"], equals: options.proposalId });
      }
      return storedRecords(await store.listRecords<PlatformActionMediaUploadRecord>({
        namespace,
        area: MEDIA_STAGING_AREA,
        organizationId: options.organizationId,
        spaceId: options.spaceId,
        recordType: MEDIA_STAGING_RECORD_TYPE,
        limit: boundedLimit(options.limit, 1000),
        ...(filters.length ? { payloadTextFilters: filters } : {})
      }));
    },
    upsertUpload: async (namespace, scope, record, expected) => {
      await store.upsertRecord({
        ...uploadKey(namespace, record.recordId, scope),
        ...record
      }, expected);
    },
    getMedia: async (namespace, mediaSourceRid, mediaId, scope) => storedRecord(
      await store.getRecord<PlatformActionMediaSetRecord>(
        mediaKey(namespace, mediaSourceRid, mediaId, scope)
      )
    ),
    listMedia: async (namespace, options) => storedRecords(
      await store.listRecords<PlatformActionMediaSetRecord>({
        namespace,
        area: MEDIA_SET_AREA,
        organizationId: options.organizationId,
        spaceId: options.spaceId,
        recordType: MEDIA_SET_RECORD_TYPE,
        limit: boundedLimit(options.limit, 500),
        payloadTextFilters: [
          { path: ["mediaSourceRid"], equals: options.mediaSourceRid },
          { path: ["projectId"], equals: options.projectId }
        ]
      })
    ),
    upsertMedia: async (namespace, scope, record) => {
      await store.upsertRecord({
        ...mediaKey(
          namespace,
          record.payload.mediaSourceRid,
          record.payload.mediaId,
          scope
        ),
        ...record
      });
    }
  };
}

function uploadKey(
  namespace: string,
  uploadId: string,
  scope: PlatformActionMediaTenantScope
) {
  return {
    namespace,
    area: MEDIA_STAGING_AREA,
    organizationId: scope.organizationId,
    spaceId: scope.spaceId,
    recordType: MEDIA_STAGING_RECORD_TYPE,
    recordId: uploadId
  };
}

function mediaKey(
  namespace: string,
  mediaSourceRid: string,
  mediaId: string,
  scope: PlatformActionMediaTenantScope
) {
  return {
    namespace,
    area: MEDIA_SET_AREA,
    organizationId: scope.organizationId,
    spaceId: scope.spaceId,
    recordType: MEDIA_SET_RECORD_TYPE,
    recordId: `${encodeURIComponent(mediaSourceRid)}:${mediaId}`
  };
}

function storedRecord<T>(
  record: PlatformPersistenceRecord<T> | null
): PlatformActionMediaStoredRecord<T> | null {
  return record
    ? {
        recordId: record.recordId,
        payload: record.payload,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt
      }
    : null;
}

function storedRecords<T>(
  records: Array<PlatformPersistenceRecord<T>>
): Array<PlatformActionMediaStoredRecord<T>> {
  return records.map((record) => ({
    recordId: record.recordId,
    payload: record.payload,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
  }));
}

function boundedLimit(limit: number, maximum: number): number {
  return Math.min(maximum, Math.max(1, Math.round(limit)));
}
