import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { listAllPersistenceRecords, persistenceNamespace } from "./platform_persistence_helpers.js";
import type {
  PlatformPersistenceEvent,
  PlatformPersistenceRecord,
  PlatformPersistenceRecordWriteExpectation
} from "./platform_persistence_primitives.js";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";

const PUSH_AREA = "mobile-push-registrations";
const PUSH_TYPE = "mobile-push-registration";
const UPLOAD_AREA = "mobile-resumable-uploads";
const UPLOAD_TYPE = "mobile-resumable-upload";
const RECEIPT_AREA = "mobile-mutation-receipts";
const RECEIPT_TYPE = "mobile-mutation-receipt";
const WORKSPACE_PROVISIONING_AREA = "mobile-workspace-provisioning";
const WORKSPACE_PROVISIONING_TYPE = "mobile-workspace-provisioning";

export interface PlatformMobileStoredRecord<T> {
  payload: T;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformMobilePersistence {
  getPushRegistration<T>(registrationId: string, tenant: ResolvedPlatformTenantScope): Promise<PlatformMobileStoredRecord<T> | null>;
  listPushRegistrations<T>(userId: string, status: string, tenant: ResolvedPlatformTenantScope, limit: number): Promise<Array<PlatformMobileStoredRecord<T>>>;
  commitPushRegistration<T>(registrationId: string, record: PlatformMobileStoredRecord<T>, event: MobileEvent, tenant: ResolvedPlatformTenantScope, expected?: PlatformPersistenceRecordWriteExpectation): Promise<void>;
  getUpload<T>(uploadId: string, tenant: ResolvedPlatformTenantScope): Promise<PlatformMobileStoredRecord<T> | null>;
  upsertUpload<T>(uploadId: string, record: PlatformMobileStoredRecord<T>, tenant: ResolvedPlatformTenantScope, expected?: PlatformPersistenceRecordWriteExpectation): Promise<void>;
  commitUpload<T>(uploadId: string, record: PlatformMobileStoredRecord<T>, event: MobileEvent, tenant: ResolvedPlatformTenantScope, expected?: PlatformPersistenceRecordWriteExpectation): Promise<void>;
  getMutationReceipt<T>(recordId: string, tenant: ResolvedPlatformTenantScope): Promise<PlatformMobileStoredRecord<T> | null>;
  commitMutationReceipt<T>(recordId: string, record: PlatformMobileStoredRecord<T>, event: MobileEvent, tenant: ResolvedPlatformTenantScope): Promise<void>;
  withMutationLock<T>(key: string, task: () => Promise<T>): Promise<T>;
  getWorkspaceProvisioning<T>(provisioningId: string, tenant: ResolvedPlatformTenantScope): Promise<PlatformMobileStoredRecord<T> | null>;
  commitWorkspaceProvisioning<T>(provisioningId: string, record: PlatformMobileStoredRecord<T>, event: MobileEvent, tenant: ResolvedPlatformTenantScope): Promise<void>;
  withWorkspaceProvisioningLock<T>(key: string, task: () => Promise<T>): Promise<T>;
}

interface MobileEvent { eventType: string; payload: Record<string, unknown> }

export function createPlatformMobilePersistence(store: PlatformPersistenceService): PlatformMobilePersistence {
  const namespace = persistenceNamespace();
  return {
    getPushRegistration: async (id, tenant) => stored(await store.getRecord(recordKey(namespace, PUSH_AREA, PUSH_TYPE, id, tenant))),
    listPushRegistrations: async <T>(userId: string, status: string, tenant: ResolvedPlatformTenantScope, limit: number) => (
      await listAllPersistenceRecords<T>(store, {
        namespace, area: PUSH_AREA, recordType: PUSH_TYPE, ...tenant,
        payloadTextFilters: [{ path: ["userId"], equals: userId }, { path: ["status"], equals: status }]
      }, Math.min(250, limit), limit)
    ).map(storedRequired),
    commitPushRegistration: (id, record, event, tenant, expected) => commit(store, recordKey(namespace, PUSH_AREA, PUSH_TYPE, id, tenant), record, eventValue(namespace, PUSH_AREA, id, event, tenant), expected),
    getUpload: async (id, tenant) => stored(await store.getRecord(recordKey(namespace, UPLOAD_AREA, UPLOAD_TYPE, id, tenant))),
    upsertUpload: (id, record, tenant, expected) => store.upsertRecord({ ...recordKey(namespace, UPLOAD_AREA, UPLOAD_TYPE, id, tenant), ...record }, expected),
    commitUpload: (id, record, event, tenant, expected) => commit(store, recordKey(namespace, UPLOAD_AREA, UPLOAD_TYPE, id, tenant), record, eventValue(namespace, UPLOAD_AREA, id, event, tenant), expected),
    getMutationReceipt: async (id, tenant) => stored(await store.getRecord(recordKey(namespace, RECEIPT_AREA, RECEIPT_TYPE, id, tenant))),
    commitMutationReceipt: (id, record, event, tenant) => commit(store, recordKey(namespace, RECEIPT_AREA, RECEIPT_TYPE, id, tenant), record, eventValue(namespace, RECEIPT_AREA, id, event, tenant)),
    withMutationLock: (key, task) => store.withAdvisoryLock ? store.withAdvisoryLock(key, task) : task(),
    getWorkspaceProvisioning: async (id, tenant) => stored(await store.getRecord(recordKey(
      namespace,
      WORKSPACE_PROVISIONING_AREA,
      WORKSPACE_PROVISIONING_TYPE,
      id,
      tenant
    ))),
    commitWorkspaceProvisioning: (id, record, event, tenant) => commit(
      store,
      recordKey(namespace, WORKSPACE_PROVISIONING_AREA, WORKSPACE_PROVISIONING_TYPE, id, tenant),
      record,
      eventValue(namespace, WORKSPACE_PROVISIONING_AREA, id, event, tenant)
    ),
    withWorkspaceProvisioningLock: (key, task) => store.withAdvisoryLock
      ? store.withAdvisoryLock(key, task)
      : task()
  };
}

function recordKey(namespace: string, area: string, recordType: string, recordId: string, tenant: ResolvedPlatformTenantScope) {
  return { namespace, area, recordType, recordId, ...tenant };
}
function eventValue(namespace: string, area: string, recordId: string, event: MobileEvent, tenant: ResolvedPlatformTenantScope): PlatformPersistenceEvent {
  return { namespace, area, recordId, ...tenant, ...event };
}
function commit<T>(store: PlatformPersistenceService, key: ReturnType<typeof recordKey>, record: PlatformMobileStoredRecord<T>, event: PlatformPersistenceEvent, expected?: PlatformPersistenceRecordWriteExpectation) {
  return store.writeBatch([
    { kind: "record.upsert", record: { ...key, ...record }, ...(expected ? { expected } : {}) },
    { kind: "event.append", event }
  ]);
}
function stored<T>(record: PlatformPersistenceRecord<T> | null): PlatformMobileStoredRecord<T> | null {
  return record ? storedRequired(record) : null;
}
function storedRequired<T>(record: PlatformPersistenceRecord<T>): PlatformMobileStoredRecord<T> {
  return { payload: record.payload, createdAt: record.createdAt, updatedAt: record.updatedAt };
}
