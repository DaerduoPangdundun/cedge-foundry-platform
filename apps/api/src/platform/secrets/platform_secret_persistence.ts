import type { PlatformSecretMetadata } from "#shared/secrets";
import type {
  PlatformSecretPurpose,
  PlatformSecretScope
} from "#shared/aip-control";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";

export interface PlatformSecretOwnerIdentity {
  userId?: string;
  username?: string;
}

export interface StoredPlatformSecretEnvelope {
  version: 1;
  ref: string;
  scope: PlatformSecretScope;
  purpose: PlatformSecretPurpose;
  label?: string;
  ownerUserId?: string;
  ownerUsername?: string;
  algorithm: "aes-256-gcm";
  keyId: string;
  iv: string;
  ciphertext: string;
  authTag: string;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface PlatformSecretUpsertOperation extends PlatformTenantScope {
  kind: "platform-secret.upsert";
  namespace: string;
  secret: StoredPlatformSecretEnvelope;
}

export interface PlatformSecretDeleteOperation extends PlatformTenantScope {
  kind: "platform-secret.delete";
  namespace: string;
  ref: string;
}

export interface PlatformSecretPersistenceFilters extends PlatformTenantScope {
  scope?: PlatformSecretScope;
  purpose?: PlatformSecretPurpose;
  owner?: PlatformSecretOwnerIdentity;
}

export interface PlatformSecretCursor {
  updatedAt: string;
  ref: string;
}

export interface PlatformSecretPageOptions extends PlatformSecretPersistenceFilters {
  limit?: number;
  cursor?: PlatformSecretCursor;
}

export interface PlatformSecretPage {
  secrets: PlatformSecretMetadata[];
  nextCursor?: PlatformSecretCursor;
}

export interface PlatformSecretKeyIdCount {
  keyId: string;
  secretCount: number;
}

export interface PlatformSecretPersistence {
  getSecret(
    namespace: string,
    ref: string,
    tenant?: PlatformTenantScope
  ): Promise<StoredPlatformSecretEnvelope | null>;
  deleteSecret(
    namespace: string,
    ref: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformSecretMetadata | null>;
  listSecrets(
    namespace: string,
    limit?: number,
    filters?: PlatformSecretPersistenceFilters
  ): Promise<PlatformSecretMetadata[]>;
  listSecretsPage(
    namespace: string,
    options?: PlatformSecretPageOptions
  ): Promise<PlatformSecretPage>;
  countSecretsByKeyId(
    namespace: string,
    excludedRef: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformSecretKeyIdCount[]>;
}
