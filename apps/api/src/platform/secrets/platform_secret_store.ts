import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import type { PlatformSecretMetadata } from "#shared/secrets";
import type {
  PlatformSecretPurpose,
  PlatformSecretRef,
  PlatformSecretScope
} from "#shared/aip-control";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type {
  PlatformSecretCursor,
  PlatformSecretDeleteOperation,
  PlatformSecretPersistence,
  StoredPlatformSecretEnvelope
} from "./platform_secret_persistence.js";
import {
  type PlatformTenantScope,
  type ResolvedPlatformTenantScope
} from "../tenancy/platform_tenant_scope.js";
import { platformSecretTenantScope } from "./platform_secret_tenant.js";
import {
  envValue,
  PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG,
  PLATFORM_SECRET_MASTER_KEY_ENV_FLAG,
  PLATFORM_SECRET_PREVIOUS_MASTER_KEYS_ENV_FLAG
} from "../../core/runtime/runtime_env.js";

const PLATFORM_SECRETS_AREA = "platform-secrets";
const PLATFORM_SECRET_RECORD_VERSION = 1;
const PLATFORM_SECRET_ALGORITHM = "aes-256-gcm";
const PLATFORM_SECRET_ROOT_KEY_REF = "__platform_secret_root_key_v1";
const PLATFORM_SECRET_ROOT_KEY_PURPOSE = "platform_secret_root_key";
const PLATFORM_SECRET_ROOT_KEY_ID = "platform-managed-root-key";
const PLATFORM_SECRET_EXTERNAL_KEY_PREFIX = "external-master-key:";
const PLATFORM_SECRET_SESSION_KEY_PREFIX = "session-derived-key:";
const PLATFORM_SECRET_LIST_PAGE_SIZE = 500;
const PLATFORM_SECRET_COMPLETE_SCAN_LIMIT = 5_000;

export interface PlatformSecretOwner {
  userId?: string;
  username?: string;
  displayName?: string;
}

export interface PlatformSecretPutRequest {
  ref: string;
  scope: PlatformSecretScope;
  purpose: PlatformSecretPurpose;
  value: string;
  label?: string;
  owner?: PlatformSecretOwner;
  actor?: PlatformSecretOwner;
}

export interface PlatformSecretListOptions {
  scope?: PlatformSecretScope;
  purpose?: PlatformSecretPurpose;
  owner?: PlatformSecretOwner;
}

export interface PlatformSecretReadMetadata extends PlatformSecretMetadata {
  /** Opaque identity of the stored encrypted envelope, independent of wall-clock precision. */
  revisionSha256?: string;
}
export interface PlatformSecretStore {
  putSecret(request: PlatformSecretPutRequest, tenant?: PlatformTenantScope): Promise<PlatformSecretRef>;
  getSecret(ref: PlatformSecretRef | string, tenant?: PlatformTenantScope): Promise<string | null>;
  /** Exact tenant/namespace-scoped metadata read without decryption or enumeration. Older adapters may omit it. */
  getSecretMetadata?(ref: PlatformSecretRef | string, tenant?: PlatformTenantScope): Promise<PlatformSecretReadMetadata | null>;
  deleteSecret(ref: PlatformSecretRef | string, tenant?: PlatformTenantScope): Promise<PlatformSecretMetadata | null>;
  listSecrets(options?: PlatformSecretListOptions, tenant?: PlatformTenantScope): Promise<PlatformSecretMetadata[]>;
}

export interface PlatformSecretRootKeyContinuityAudit {
  status: "empty" | "ready" | "blocked";
  reason?: "missing_root_key" | "ciphertext_key_mismatch";
  rootPresent: boolean;
  rootWrapped: boolean;
  dataKeyId?: string;
  encryptedSecrets: number;
  matchingSecrets: number;
  mismatchedSecrets: number;
  mismatchedKeyIds: string[];
}

export interface PlatformSecretCompensationOptions {
  actor?: PlatformSecretOwner;
  tenant?: PlatformTenantScope;
}

export interface PreparedPlatformSecretPut {
  credentialRef: PlatformSecretRef;
  operations: PlatformPersistenceWriteOperation[];
}

export async function withCompensatedPlatformSecretPut<T>(
  store: PlatformSecretStore,
  request: PlatformSecretPutRequest,
  persistReference: (credentialRef: PlatformSecretRef) => Promise<T>,
  options: PlatformSecretCompensationOptions = {}
): Promise<T> {
  const tenant = platformSecretTenantScope(options.tenant);
  const ref = safeSecretRefSegment(requiredString(request.ref, "secret ref"));
  const previousValue = await store.getSecret(ref, tenant);
  const previousMetadata = previousValue === null
    ? undefined
    : store.getSecretMetadata
      ? await store.getSecretMetadata(ref, tenant)
      : (await store.listSecrets({}, tenant)).find((item) => item.ref === ref);
  // The old credential may belong to a different purpose/scope than its proposed replacement.
  // Do not mutate it unless its actual rollback metadata is available.
  if (previousValue !== null && (!previousMetadata || previousMetadata.kind !== "platform_secret_ref" || previousMetadata.ref !== ref)) {
    throw new PlatformSecretStoreError(`secret metadata is unavailable for ${ref}`, 500);
  }
  const credentialRef = await store.putSecret(request, tenant);
  try {
    return await persistReference(credentialRef);
  } catch (operationError) {
    try {
      if (previousValue === null) {
        await store.deleteSecret(credentialRef, tenant);
      } else {
        await store.putSecret({
          ref,
          scope: previousMetadata!.scope,
          purpose: previousMetadata!.purpose,
          value: previousValue,
          ...(previousMetadata?.label ? { label: previousMetadata.label } : {}),
          owner: {
            userId: previousMetadata?.ownerUserId,
            username: previousMetadata?.ownerUsername
          },
          actor: request.actor
        }, tenant);
      }
    } catch (rollbackError) {
      throw new PlatformSecretCompensationError(operationError, rollbackError);
    }
    throw operationError;
  }
}

export async function withCompensatedPlatformSecretDelete<T>(
  store: PlatformSecretStore,
  refInput: PlatformSecretRef | string,
  deleteReference: () => Promise<T>,
  options: PlatformSecretCompensationOptions = {}
): Promise<T> {
  const tenant = platformSecretTenantScope(options.tenant);
  const ref = safeSecretRefSegment(typeof refInput === "string" ? refInput : refInput.ref);
  const previousValue = await store.getSecret(ref, tenant);
  if (previousValue === null) return deleteReference();
  const previousMetadata = typeof refInput === "string"
    ? (await store.listSecrets({}, tenant)).find((item) => item.ref === ref)
    : refInput;
  if (!previousMetadata) {
    throw new PlatformSecretStoreError(`secret metadata is missing for ${ref}`, 500);
  }
  const deleted = await store.deleteSecret(ref, tenant);
  if (!deleted) {
    throw new PlatformSecretStoreError(`secret was not found during compensated deletion: ${ref}`, 404);
  }
  try {
    return await deleteReference();
  } catch (operationError) {
    try {
      await store.putSecret({
        ref,
        scope: previousMetadata.scope,
        purpose: previousMetadata.purpose,
        value: previousValue,
        ...(previousMetadata.label ? { label: previousMetadata.label } : {}),
        owner: {
          userId: previousMetadata.ownerUserId,
          username: previousMetadata.ownerUsername
        },
        actor: options.actor
      }, tenant);
    } catch (rollbackError) {
      throw new PlatformSecretCompensationError(operationError, rollbackError);
    }
    throw operationError;
  }
}

export async function withCompensatedPlatformSecretDeletes<T>(
  store: PlatformSecretStore,
  refInputs: Array<PlatformSecretRef | string>,
  deleteReferences: () => Promise<T>,
  options: PlatformSecretCompensationOptions = {}
): Promise<T> {
  const tenant = platformSecretTenantScope(options.tenant);
  const uniqueInputs = new Map<string, PlatformSecretRef | string>();
  for (const refInput of refInputs) {
    const ref = safeSecretRefSegment(typeof refInput === "string" ? refInput : refInput.ref);
    if (!uniqueInputs.has(ref)) uniqueInputs.set(ref, refInput);
  }
  if (!uniqueInputs.size) return deleteReferences();

  const listedMetadata = await store.listSecrets({}, tenant);
  const metadataByRef = new Map(listedMetadata.map((metadata) => [metadata.ref, metadata]));
  const backups: Array<{
    metadata: Pick<
      PlatformSecretMetadata,
      "ref" | "scope" | "purpose" | "label" | "ownerUserId" | "ownerUsername"
    >;
    value: string;
  }> = [];
  for (const [ref, refInput] of uniqueInputs) {
    const value = await store.getSecret(ref, tenant);
    if (value === null) continue;
    const metadata = typeof refInput === "string" ? metadataByRef.get(ref) : refInput;
    if (!metadata) throw new PlatformSecretStoreError(`secret metadata is missing for ${ref}`, 500);
    backups.push({
      metadata: {
        ref: metadata.ref,
        scope: metadata.scope,
        purpose: metadata.purpose,
        ...(metadata.label ? { label: metadata.label } : {}),
        ...(metadata.ownerUserId ? { ownerUserId: metadata.ownerUserId } : {}),
        ...(metadata.ownerUsername ? { ownerUsername: metadata.ownerUsername } : {})
      },
      value
    });
  }

  const deleted: typeof backups = [];
  try {
    for (const backup of backups) {
      await store.deleteSecret(backup.metadata.ref, tenant);
      deleted.push(backup);
    }
    return await deleteReferences();
  } catch (operationError) {
    try {
      for (const backup of deleted.reverse()) {
        await store.putSecret({
          ref: backup.metadata.ref,
          scope: backup.metadata.scope,
          purpose: backup.metadata.purpose,
          value: backup.value,
          ...(backup.metadata.label ? { label: backup.metadata.label } : {}),
          owner: {
            userId: backup.metadata.ownerUserId,
            username: backup.metadata.ownerUsername
          },
          actor: options.actor
        }, tenant);
      }
    } catch (rollbackError) {
      throw new PlatformSecretCompensationError(operationError, rollbackError);
    }
    throw operationError;
  }
}

export class PlatformSecretStoreError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export class PlatformSecretCompensationError extends PlatformSecretStoreError {
  readonly operationError: unknown;
  readonly rollbackError: unknown;

  constructor(operationError: unknown, rollbackError: unknown) {
    super("platform secret update failed and its rollback did not complete", 500);
    this.operationError = operationError;
    this.rollbackError = rollbackError;
  }
}

export function createPlatformSecretStore(
  _appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
): PlatformSecretStore {
  if (!persistence) {
    throw new PlatformSecretStoreError("PostgreSQL persistence is required for platform secret storage", 503);
  }
  return {
    putSecret: (request, tenant) => putPlatformSecret(request, storage, persistence, tenant),
    getSecret: (ref, tenant) => getPlatformSecret(ref, storage, persistence, tenant),
    getSecretMetadata: (ref, tenant) => getPlatformSecretMetadata(ref, storage, persistence, tenant),
    deleteSecret: (ref, tenant) => deletePlatformSecret(ref, storage, persistence, tenant),
    listSecrets: (options, tenant) => listPlatformSecrets(options ?? {}, storage, persistence, tenant)
  };
}

export function platformSecretNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

export async function migratePlatformSecretRootKeyWrapping(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<{ keyId: string; wrapped: boolean }> {
  const tenant = platformSecretTenantScope(tenantScope);
  requirePlatformSecretPersistence(persistence);
  const envelope = await ensurePlatformSecretRootKey(
    storage,
    persistence,
    tenant
  );
  const audit = await auditPlatformSecretRootKeyContinuity(storage, persistence, tenantScope);
  if (audit.status === "blocked") {
    throw new PlatformSecretStoreError(
      `platform secret root key continuity check failed for ${audit.mismatchedSecrets} encrypted secret(s)`,
      503
    );
  }
  return {
    keyId: envelope.keyId,
    wrapped: !isLegacyPlatformSecretRootKey(envelope)
  };
}

export async function auditPlatformSecretRootKeyContinuity(
  storage: PlatformStorageOptions,
  persistence: Pick<PlatformPersistenceService, "secrets">,
  tenantScope: PlatformTenantScope = {}
): Promise<PlatformSecretRootKeyContinuityAudit> {
  const tenant = platformSecretTenantScope(tenantScope);
  const secretPersistence = requirePlatformSecretPersistence(persistence);
  const namespace = platformSecretNamespace(storage);
  const [rootEnvelope, keyIdCounts] = await Promise.all([
    secretPersistence.getSecret(namespace, PLATFORM_SECRET_ROOT_KEY_REF, tenant),
    secretPersistence.countSecretsByKeyId(namespace, PLATFORM_SECRET_ROOT_KEY_REF, tenant)
  ]);
  const encryptedSecrets = keyIdCounts.reduce((total, item) => total + item.secretCount, 0);
  if (!rootEnvelope) {
    return encryptedSecrets === 0
      ? {
          status: "empty",
          rootPresent: false,
          rootWrapped: false,
          encryptedSecrets: 0,
          matchingSecrets: 0,
          mismatchedSecrets: 0,
          mismatchedKeyIds: []
        }
      : {
          status: "blocked",
          reason: "missing_root_key",
          rootPresent: false,
          rootWrapped: false,
          encryptedSecrets,
          matchingSecrets: 0,
          mismatchedSecrets: encryptedSecrets,
          mismatchedKeyIds: keyIdCounts.map((item) => item.keyId)
        };
  }

  const rootKey = await unwrapPlatformSecretRootKey(rootEnvelope, storage, tenant);
  if (rootKey.length !== 32) {
    throw new PlatformSecretStoreError("platform secret root key is invalid", 503);
  }
  const dataKeyId = secretKeyFingerprint(rootKey);
  const matchingSecrets = keyIdCounts
    .filter((item) => item.keyId === dataKeyId)
    .reduce((total, item) => total + item.secretCount, 0);
  const mismatchedKeyIds = keyIdCounts
    .filter((item) => item.keyId !== dataKeyId)
    .map((item) => item.keyId);
  const mismatchedSecrets = encryptedSecrets - matchingSecrets;
  return {
    status: mismatchedSecrets === 0 ? "ready" : "blocked",
    ...(mismatchedSecrets > 0 ? { reason: "ciphertext_key_mismatch" as const } : {}),
    rootPresent: true,
    rootWrapped: !isLegacyPlatformSecretRootKey(rootEnvelope),
    dataKeyId,
    encryptedSecrets,
    matchingSecrets,
    mismatchedSecrets,
    mismatchedKeyIds
  };
}

export function buildPlatformSecretRef(input: {
  scope: PlatformSecretScope;
  purpose: PlatformSecretPurpose;
  ref: string;
  label?: string;
  owner?: PlatformSecretOwner;
  updatedAt?: string;
  updatedBy?: string;
  status?: PlatformSecretRef["status"];
}): PlatformSecretRef {
  return {
    kind: "platform_secret_ref",
    scope: input.scope,
    purpose: input.purpose,
    ref: input.ref,
    ...(cleanOptionalString(input.label) ? { label: cleanOptionalString(input.label) } : {}),
    ...(cleanOptionalString(input.owner?.userId) ? { ownerUserId: cleanOptionalString(input.owner?.userId) } : {}),
    ...(cleanOptionalString(input.owner?.username) ? { ownerUsername: cleanOptionalString(input.owner?.username) } : {}),
    ...(cleanOptionalString(input.updatedAt) ? { updatedAt: cleanOptionalString(input.updatedAt) } : {}),
    ...(cleanOptionalString(input.updatedBy) ? { updatedBy: cleanOptionalString(input.updatedBy) } : {}),
    ...(input.status ? { status: input.status } : {})
  };
}

export function safeSecretRefSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9_.:-]+/g, "-").replace(/^-+|-+$/g, "") || "secret";
}

async function putPlatformSecret(
  request: PlatformSecretPutRequest,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<PlatformSecretRef> {
  const prepared = await preparePlatformSecretPut(request, storage, persistence, tenantScope);
  try {
    await persistence.writeBatch(prepared.operations);
    return prepared.credentialRef;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Persist platform secret");
    throw error;
  }
}

export async function preparePlatformSecretPut(
  request: PlatformSecretPutRequest,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<PreparedPlatformSecretPut> {
  const tenant = platformSecretTenantScope(tenantScope);
  requirePlatformSecretPersistence(persistence);
  const value = cleanOptionalString(request.value);
  if (!value) throw new PlatformSecretStoreError("secret value is required");
  const ref = safeSecretRefSegment(requiredString(request.ref, "secret ref"));
  assertUserPlatformSecretRef(ref);
  const encrypted = await encryptSecret(value, storage, persistence, tenant);
  const now = new Date().toISOString();
  const current = await readStoredPlatformSecret(ref, storage, persistence, tenant);
  const updatedBy = cleanOptionalString(request.actor?.username) ?? cleanOptionalString(request.actor?.displayName) ?? cleanOptionalString(request.actor?.userId);
  const envelope: StoredPlatformSecretEnvelope = {
    version: PLATFORM_SECRET_RECORD_VERSION,
    ref,
    scope: request.scope,
    purpose: request.purpose,
    ...(cleanOptionalString(request.label) ? { label: cleanOptionalString(request.label) } : {}),
    ...(cleanOptionalString(request.owner?.userId) ? { ownerUserId: cleanOptionalString(request.owner?.userId) } : {}),
    ...(cleanOptionalString(request.owner?.username) ? { ownerUsername: cleanOptionalString(request.owner?.username) } : {}),
    algorithm: PLATFORM_SECRET_ALGORITHM,
    keyId: encrypted.keyId,
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
    authTag: encrypted.authTag,
    createdAt: current?.createdAt ?? now,
    updatedAt: now,
    ...(updatedBy ? { updatedBy } : {})
  };

  return {
    credentialRef: refFromEnvelope(envelope, "configured"),
    operations: [
      {
        kind: "platform-secret.upsert",
        namespace: platformSecretNamespace(storage),
        secret: envelope,
        ...tenant
      },
      {
        kind: "event.append",
        event: {
          namespace: platformSecretNamespace(storage),
          area: PLATFORM_SECRETS_AREA,
          ...tenant,
          eventType: "platform.secret.updated",
          recordId: ref,
          payload: {
            ref,
            scope: envelope.scope,
            purpose: envelope.purpose,
            ownerUserId: envelope.ownerUserId,
            ownerUsername: envelope.ownerUsername,
            updatedAt: envelope.updatedAt,
            updatedBy
          }
        }
      }
    ]
  };
}

export function preparePlatformSecretDelete(
  secret: PlatformSecretMetadata,
  storage: PlatformStorageOptions = {},
  tenantScope: PlatformTenantScope = {}
): PlatformPersistenceWriteOperation[] {
  const tenant = platformSecretTenantScope(tenantScope);
  const ref = safeSecretRefSegment(secret.ref);
  assertUserPlatformSecretRef(ref);
  return [
    {
      kind: "event.append",
      event: {
        namespace: platformSecretNamespace(storage),
        area: PLATFORM_SECRETS_AREA,
        ...tenant,
        eventType: "platform.secret.deleted",
        recordId: ref,
        payload: {
          ref,
          scope: secret.scope,
          purpose: secret.purpose,
          ownerUserId: secret.ownerUserId,
          ownerUsername: secret.ownerUsername,
          deletedAt: new Date().toISOString()
        }
      }
    },
    {
      kind: "platform-secret.delete",
      namespace: platformSecretNamespace(storage),
      ref,
      ...tenant
    } satisfies PlatformSecretDeleteOperation
  ];
}

async function getPlatformSecret(
  refInput: PlatformSecretRef | string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<string | null> {
  const tenant = platformSecretTenantScope(tenantScope);
  const ref = typeof refInput === "string" ? refInput : refInput.ref;
  assertUserPlatformSecretRef(safeSecretRefSegment(ref));
  const envelope = await readStoredPlatformSecret(ref, storage, persistence, tenant);
  if (!envelope) return null;
  return decryptSecret(envelope, storage, persistence, tenant);
}

async function getPlatformSecretMetadata(
  refInput: PlatformSecretRef | string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<PlatformSecretReadMetadata | null> {
  const tenant = platformSecretTenantScope(tenantScope);
  const ref = safeSecretRefSegment(typeof refInput === "string" ? refInput : refInput.ref);
  assertUserPlatformSecretRef(ref);
  const envelope = await readStoredPlatformSecret(ref, storage, persistence, tenant);
  if (!envelope) return null;
  const revisionSha256 = createHash("sha256").update(JSON.stringify([
    "platform-secret-envelope-v1", platformSecretNamespace(storage), tenant.organizationId, tenant.spaceId,
    envelope.version, envelope.ref, envelope.scope, envelope.purpose, envelope.label ?? null,
    envelope.ownerUserId ?? null, envelope.ownerUsername ?? null, envelope.algorithm, envelope.keyId,
    envelope.iv, envelope.ciphertext, envelope.authTag, envelope.createdAt, envelope.updatedAt, envelope.updatedBy ?? null
  ])).digest("hex");
  return {...refFromEnvelope(envelope, "configured"), revisionSha256};
}

async function deletePlatformSecret(
  refInput: PlatformSecretRef | string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<PlatformSecretMetadata | null> {
  const tenant = platformSecretTenantScope(tenantScope);
  const ref = safeSecretRefSegment(typeof refInput === "string" ? refInput : refInput.ref);
  assertUserPlatformSecretRef(ref);
  try {
    const envelope = await readStoredPlatformSecret(ref, storage, persistence, tenant);
    if (!envelope) return null;
    const metadata = refFromEnvelope(envelope, "configured");
    await persistence.writeBatch(preparePlatformSecretDelete(metadata, storage, tenant));
    return metadata;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Delete platform secret");
    throw error;
  }
}

async function listPlatformSecrets(
  options: PlatformSecretListOptions,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenantScope: PlatformTenantScope = {}
): Promise<PlatformSecretMetadata[]> {
  return listPersistedPlatformSecretMetadata(options, storage, persistence, platformSecretTenantScope(tenantScope));
}

async function readStoredPlatformSecret(
  refInput: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: ResolvedPlatformTenantScope
): Promise<StoredPlatformSecretEnvelope | null> {
  const secretPersistence = requirePlatformSecretPersistence(persistence);
  const ref = safeSecretRefSegment(refInput);
  try {
    return await secretPersistence.getSecret(platformSecretNamespace(storage), ref, tenant);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Read platform secret");
    throw error;
  }
}

async function listPersistedPlatformSecretMetadata(
  options: PlatformSecretListOptions,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: ResolvedPlatformTenantScope
): Promise<PlatformSecretMetadata[]> {
  const secretPersistence = requirePlatformSecretPersistence(persistence);
  try {
    const secrets: PlatformSecretMetadata[] = [];
    let cursor: PlatformSecretCursor | undefined;
    const seenCursors = new Set<string>();
    do {
      const page = await secretPersistence.listSecretsPage(platformSecretNamespace(storage), {
        scope: options.scope,
        purpose: options.purpose,
        owner: options.owner,
        ...tenant,
        limit: PLATFORM_SECRET_LIST_PAGE_SIZE,
        ...(cursor ? { cursor } : {})
      });
      secrets.push(...page.secrets.filter((secret) => !isPlatformSecretRootKeyRef(secret.ref)));
      if (secrets.length > PLATFORM_SECRET_COMPLETE_SCAN_LIMIT) {
        throw new Error(
          `platform secret metadata scan exceeds the ${PLATFORM_SECRET_COMPLETE_SCAN_LIMIT}-record safety limit`
        );
      }
      const nextCursor = page.nextCursor;
      if (!nextCursor) break;
      const cursorKey = platformSecretCursorKey(nextCursor);
      if (seenCursors.has(cursorKey)) {
        throw new Error("platform secret pagination cursor did not advance");
      }
      seenCursors.add(cursorKey);
      cursor = nextCursor;
    } while (cursor);
    return secrets;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "List platform secrets");
    throw error;
  }
}

function refFromEnvelope(envelope: StoredPlatformSecretEnvelope, status: PlatformSecretRef["status"]): PlatformSecretMetadata {
  return {
    ...buildPlatformSecretRef({
      scope: envelope.scope,
      purpose: envelope.purpose,
      ref: envelope.ref,
      label: envelope.label,
      owner: {
        userId: envelope.ownerUserId,
        username: envelope.ownerUsername
      },
      updatedAt: envelope.updatedAt,
      updatedBy: envelope.updatedBy,
      status
    }),
    createdAt: envelope.createdAt,
    updatedAt: envelope.updatedAt
  };
}

async function encryptSecret(
  value: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: ResolvedPlatformTenantScope
): Promise<Pick<StoredPlatformSecretEnvelope, "keyId" | "iv" | "ciphertext" | "authTag">> {
  const { key, keyId } = await platformSecretMasterKey(storage, persistence, tenant);
  const iv = randomBytes(12);
  const cipher = createCipheriv(PLATFORM_SECRET_ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return {
    keyId,
    iv: iv.toString("base64url"),
    ciphertext: ciphertext.toString("base64url"),
    authTag: cipher.getAuthTag().toString("base64url")
  };
}

async function decryptSecret(
  envelope: StoredPlatformSecretEnvelope,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: ResolvedPlatformTenantScope
): Promise<string> {
  if (isPlatformSecretRootKeyRef(envelope.ref)) {
    throw new PlatformSecretStoreError("platform secret root key cannot be read as a user secret", 403);
  }
  if (envelope.version !== PLATFORM_SECRET_RECORD_VERSION || envelope.algorithm !== PLATFORM_SECRET_ALGORITHM) {
    throw new PlatformSecretStoreError("unsupported platform secret record", 409);
  }
  const { key, keyId } = await platformSecretMasterKey(storage, persistence, tenant);
  if (envelope.keyId !== keyId) {
    throw new PlatformSecretStoreError("platform secret database root key does not match stored secret", 503);
  }
  const decipher = createDecipheriv(
    PLATFORM_SECRET_ALGORITHM,
    key,
    Buffer.from(envelope.iv, "base64url")
  );
  decipher.setAuthTag(Buffer.from(envelope.authTag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, "base64url")),
    decipher.final()
  ]).toString("utf8");
}

async function platformSecretMasterKey(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: ResolvedPlatformTenantScope
): Promise<{ key: Buffer; keyId: string }> {
  const rootEnvelope = await ensurePlatformSecretRootKey(storage, persistence, tenant);
  const key = await unwrapPlatformSecretRootKey(rootEnvelope, storage, tenant);
  if (key.length !== 32) {
    throw new PlatformSecretStoreError("platform secret root key is invalid", 503);
  }
  const keyId = createHash("sha256").update(key).digest("hex").slice(0, 16);
  return { key, keyId };
}

async function ensurePlatformSecretRootKey(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: ResolvedPlatformTenantScope
): Promise<StoredPlatformSecretEnvelope> {
  const secretPersistence = requirePlatformSecretPersistence(persistence);
  const namespace = platformSecretNamespace(storage);
  const current = await secretPersistence.getSecret(namespace, PLATFORM_SECRET_ROOT_KEY_REF, tenant);
  const wrappingKey = platformSecretWrappingKey();
  const canRotateCurrent = current
    && !isLegacyPlatformSecretRootKey(current)
    && wrappingKey
    && current.keyId !== wrappingKey.keyId
    && Boolean(platformSecretWrappingKeyById(current.keyId));
  if (current && (!isLegacyPlatformSecretRootKey(current) || !wrappingKey) && !canRotateCurrent) return current;

  const createRootKey = async (): Promise<StoredPlatformSecretEnvelope> => {
    const lockedCurrent = await secretPersistence.getSecret(namespace, PLATFORM_SECRET_ROOT_KEY_REF, tenant);
    if (lockedCurrent) {
      if (wrappingKey && isLegacyPlatformSecretRootKey(lockedCurrent)) {
        return persistWrappedPlatformSecretRootKey(
          Buffer.from(lockedCurrent.ciphertext, "base64url"),
          wrappingKey,
          storage,
          persistence,
          tenant,
          "platform.secret.root_key.migrated"
        );
      }
      if (wrappingKey && lockedCurrent.keyId !== wrappingKey.keyId) {
        const rootKey = await unwrapPlatformSecretRootKey(lockedCurrent, storage, tenant);
        return persistWrappedPlatformSecretRootKey(
          rootKey,
          wrappingKey,
          storage,
          persistence,
          tenant,
          "platform.secret.root_key.rotated"
        );
      }
      return lockedCurrent;
    }
    await assertPlatformSecretRootKeyCreationSafe(secretPersistence, namespace, tenant);
    return createPlatformSecretRootKey(storage, persistence, tenant);
  };
  return persistence.withAdvisoryLock
    ? persistence.withAdvisoryLock(platformSecretRootKeyLock(namespace, tenant), createRootKey)
    : createRootKey();
}

async function assertPlatformSecretRootKeyCreationSafe(
  secretPersistence: PlatformSecretPersistence,
  namespace: string,
  tenant: ResolvedPlatformTenantScope
): Promise<void> {
  const page = await secretPersistence.listSecretsPage(namespace, {
    ...tenant,
    limit: 1
  });
  if (page.secrets.length > 0 || page.nextCursor) {
    throw new PlatformSecretStoreError(
      "platform secret root key is missing while encrypted secrets still exist; restore the original root key before reading or writing secrets",
      503
    );
  }
}

async function createPlatformSecretRootKey(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: ResolvedPlatformTenantScope
): Promise<StoredPlatformSecretEnvelope> {
  const rootKeyBytes = randomBytes(32);
  const wrappingKey = platformSecretWrappingKey();
  if (wrappingKey) {
    return persistWrappedPlatformSecretRootKey(
      rootKeyBytes,
      wrappingKey,
      storage,
      persistence,
      tenant,
      "platform.secret.root_key.created"
    );
  }
  const rootKey = legacyPlatformSecretRootKey(rootKeyBytes);
  await persistPlatformSecretRootKey(rootKey, storage, persistence, tenant, "platform.secret.root_key.created");
  return rootKey;
}

function legacyPlatformSecretRootKey(key: Buffer): StoredPlatformSecretEnvelope {
  const now = new Date().toISOString();
  return {
    version: PLATFORM_SECRET_RECORD_VERSION,
    ref: PLATFORM_SECRET_ROOT_KEY_REF,
    scope: "platform",
    purpose: PLATFORM_SECRET_ROOT_KEY_PURPOSE,
    label: "Platform managed secret root key",
    algorithm: PLATFORM_SECRET_ALGORITHM,
    keyId: PLATFORM_SECRET_ROOT_KEY_ID,
    iv: "",
    ciphertext: key.toString("base64url"),
    authTag: "",
    createdAt: now,
    updatedAt: now,
    updatedBy: "platform"
  };
}

async function persistWrappedPlatformSecretRootKey(
  rootKey: Buffer,
  wrappingKey: PlatformSecretWrappingKey,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: ResolvedPlatformTenantScope,
  eventType: string
): Promise<StoredPlatformSecretEnvelope> {
  if (rootKey.length !== 32) throw new PlatformSecretStoreError("platform secret root key is invalid", 503);
  const now = new Date().toISOString();
  const iv = randomBytes(12);
  const cipher = createCipheriv(PLATFORM_SECRET_ALGORITHM, wrappingKey.key, iv);
  cipher.setAAD(platformSecretRootKeyAad(storage, tenant));
  const ciphertext = Buffer.concat([cipher.update(rootKey), cipher.final()]);
  const envelope: StoredPlatformSecretEnvelope = {
    version: PLATFORM_SECRET_RECORD_VERSION,
    ref: PLATFORM_SECRET_ROOT_KEY_REF,
    scope: "platform",
    purpose: PLATFORM_SECRET_ROOT_KEY_PURPOSE,
    label: "Externally wrapped platform secret root key",
    algorithm: PLATFORM_SECRET_ALGORITHM,
    keyId: wrappingKey.keyId,
    iv: iv.toString("base64url"),
    ciphertext: ciphertext.toString("base64url"),
    authTag: cipher.getAuthTag().toString("base64url"),
    createdAt: now,
    updatedAt: now,
    updatedBy: "platform"
  };
  await persistPlatformSecretRootKey(envelope, storage, persistence, tenant, eventType);
  return envelope;
}

async function persistPlatformSecretRootKey(
  rootKey: StoredPlatformSecretEnvelope,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: ResolvedPlatformTenantScope,
  eventType: string
): Promise<void> {
  const namespace = platformSecretNamespace(storage);

  try {
    await persistence.writeBatch([
      {
        kind: "platform-secret.upsert",
        namespace,
        secret: rootKey,
        ...tenant
      },
      {
        kind: "event.append",
        event: {
          namespace,
          area: PLATFORM_SECRETS_AREA,
          ...tenant,
          eventType,
          recordId: PLATFORM_SECRET_ROOT_KEY_REF,
          payload: {
            ref: PLATFORM_SECRET_ROOT_KEY_REF,
            keyId: rootKey.keyId,
            updatedAt: rootKey.updatedAt
          }
        }
      }
    ]);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Persist platform secret root key");
    throw error;
  }
}

interface PlatformSecretWrappingKey {
  key: Buffer;
  keyId: string;
}

function platformSecretWrappingKey(developmentSessionSecret?: string): PlatformSecretWrappingKey | undefined {
  const configured = envValue(PLATFORM_SECRET_MASTER_KEY_ENV_FLAG);
  if (configured) {
    const key = Buffer.from(configured, "base64url");
    if (key.length !== 32 || key.toString("base64url") !== configured.replace(/=+$/u, "")) {
      throw new PlatformSecretStoreError("PLATFORM_SECRET_MASTER_KEY must be a 32-byte base64url value", 503);
    }
    return { key, keyId: `${PLATFORM_SECRET_EXTERNAL_KEY_PREFIX}${secretKeyFingerprint(key)}` };
  }
  if (process.env.NODE_ENV === "production") {
    throw new PlatformSecretStoreError(
      "PLATFORM_SECRET_MASTER_KEY is required for production secret storage",
      503
    );
  }
  const sessionSecret = envValue(PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG) ?? developmentSessionSecret;
  if (sessionSecret) {
    const key = createHash("sha256").update("foundry-platform-secret-wrapping\0").update(sessionSecret).digest();
    return { key, keyId: `${PLATFORM_SECRET_SESSION_KEY_PREFIX}${secretKeyFingerprint(key)}` };
  }
  return undefined;
}

function platformSecretWrappingKeyById(keyId: string, developmentSessionSecret?: string): PlatformSecretWrappingKey | undefined {
  const current = platformSecretWrappingKey(developmentSessionSecret);
  if (current?.keyId === keyId) return current;
  return platformPreviousSecretWrappingKeys().find((candidate) => candidate.keyId === keyId);
}

function platformPreviousSecretWrappingKeys(): PlatformSecretWrappingKey[] {
  const previous = envValue(PLATFORM_SECRET_PREVIOUS_MASTER_KEYS_ENV_FLAG);
  return previous?.split(",").map((value) => value.trim()).filter(Boolean).map((value) => {
    const key = decodePlatformSecretWrappingKey(value, PLATFORM_SECRET_PREVIOUS_MASTER_KEYS_ENV_FLAG);
    return { key, keyId: `${PLATFORM_SECRET_EXTERNAL_KEY_PREFIX}${secretKeyFingerprint(key)}` };
  }) ?? [];
}

export function validatePlatformSecretWrappingConfiguration(): void {
  platformSecretWrappingKey();
  platformPreviousSecretWrappingKeys();
}

export function platformSecretCredentialKey(purpose: "auth-totp-v1", options: {
  keyId?: string;
  developmentSessionSecret: string;
}): PlatformSecretWrappingKey | undefined {
  const source = options.keyId === undefined ? platformSecretWrappingKey(options.developmentSessionSecret)
    : platformSecretWrappingKeyById(options.keyId, options.developmentSessionSecret);
  if (!source) return undefined;
  return {
    keyId: source.keyId,
    key: createHmac("sha256", source.key).update("foundry-platform-credential-key\0").update(purpose).digest()
  };
}

function decodePlatformSecretWrappingKey(encoded: string, envFlag: string): Buffer {
  const key = Buffer.from(encoded, "base64url");
  if (key.length !== 32 || key.toString("base64url") !== encoded.replace(/=+$/u, "")) {
    throw new PlatformSecretStoreError(`${envFlag} must contain 32-byte base64url values`, 503);
  }
  return key;
}

function isLegacyPlatformSecretRootKey(envelope: StoredPlatformSecretEnvelope): boolean {
  return envelope.keyId === PLATFORM_SECRET_ROOT_KEY_ID && !envelope.iv && !envelope.authTag;
}

async function unwrapPlatformSecretRootKey(
  envelope: StoredPlatformSecretEnvelope,
  storage: PlatformStorageOptions,
  tenant: ResolvedPlatformTenantScope
): Promise<Buffer> {
  if (isLegacyPlatformSecretRootKey(envelope)) return Buffer.from(envelope.ciphertext, "base64url");
  const wrappingKey = platformSecretWrappingKeyById(envelope.keyId);
  if (!wrappingKey || envelope.keyId !== wrappingKey.keyId) {
    throw new PlatformSecretStoreError("platform secret external master key does not match the stored root key", 503);
  }
  try {
    const decipher = createDecipheriv(PLATFORM_SECRET_ALGORITHM, wrappingKey.key, Buffer.from(envelope.iv, "base64url"));
    decipher.setAAD(platformSecretRootKeyAad(storage, tenant));
    decipher.setAuthTag(Buffer.from(envelope.authTag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, "base64url")),
      decipher.final()
    ]);
  } catch {
    throw new PlatformSecretStoreError("platform secret root key could not be unwrapped", 503);
  }
}

function platformSecretRootKeyAad(storage: PlatformStorageOptions, tenant: ResolvedPlatformTenantScope): Buffer {
  return Buffer.from([
    platformSecretNamespace(storage),
    tenant.organizationId,
    tenant.spaceId,
    PLATFORM_SECRET_ROOT_KEY_REF
  ].join("\0"), "utf8");
}

function secretKeyFingerprint(key: Buffer): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 16);
}

function platformSecretRootKeyLock(namespace: string, tenant: ResolvedPlatformTenantScope): string {
  return `platform-secret-root-key:${tenant.organizationId}:${tenant.spaceId}:${namespace}`;
}

function isPlatformSecretRootKeyRef(ref: string): boolean {
  return ref === PLATFORM_SECRET_ROOT_KEY_REF;
}

function assertUserPlatformSecretRef(ref: string): void {
  if (isPlatformSecretRootKeyRef(ref)) {
    throw new PlatformSecretStoreError(
      "platform secret root key is reserved and cannot be accessed as a user secret",
      403
    );
  }
}

function platformSecretCursorKey(cursor: PlatformSecretCursor): string {
  return `${cursor.updatedAt}\u0000${cursor.ref}`;
}

function requiredString(value: unknown, field: string): string {
  const cleaned = cleanOptionalString(value);
  if (!cleaned) throw new PlatformSecretStoreError(`${field} is required`);
  return cleaned;
}

function cleanOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function requirePlatformSecretPersistence(
  persistence: Pick<PlatformPersistenceService, "secrets">
): PlatformSecretPersistence {
  if (!persistence.secrets) {
    throw new PlatformSecretStoreError("PostgreSQL dedicated platform secret persistence is required", 503);
  }
  return persistence.secrets;
}
