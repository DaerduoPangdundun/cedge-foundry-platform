import type {
  DeveloperApplicationAuthorizationClientRecord,
  DeveloperApplicationBindingRecord,
  DeveloperApplicationLongLivedTokenSummary,
  DeveloperApplicationHostingAssetSummary,
  DeveloperApplicationRecord,
  DeveloperApplicationUsageRecord,
  OsdkCompatibilityAuditRecord,
  OsdkGenerationRecord,
  OsdkVersionRecord,
  OsdkVersionStatus
} from "#shared/developer-applications";
import type { PlatformSecretRef } from "#shared/secrets";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";

export interface DeveloperApplicationPersistence {
  getApplication(
    namespace: string,
    applicationId: string,
    tenant?: PlatformTenantScope
  ): Promise<DeveloperApplicationRecord | null>;
  listApplications(
    namespace: string,
    projectId: string,
    limit: number,
    tenant?: PlatformTenantScope
  ): Promise<DeveloperApplicationRecord[]>;
  findActiveApplicationBySlug(
    namespace: string,
    projectId: string,
    slug: string,
    tenant?: PlatformTenantScope
  ): Promise<DeveloperApplicationRecord | null>;
  saveApplication(
    namespace: string,
    application: DeveloperApplicationRecord,
    tenant?: PlatformTenantScope
  ): Promise<void>;
  commitApplicationMutation(
    namespace: string,
    application: DeveloperApplicationRecord,
    audit: DeveloperApplicationAuditEvent,
    tenant?: PlatformTenantScope
  ): Promise<void>;
  getAuthorizationClient(
    namespace: string,
    applicationId: string,
    clientId: string,
    tenant?: PlatformTenantScope
  ): Promise<StoredDeveloperApplicationAuthorizationClient | null>;
  listAuthorizationClients(
    namespace: string,
    applicationId: string,
    limit: number,
    tenant?: PlatformTenantScope
  ): Promise<StoredDeveloperApplicationAuthorizationClient[]>;
  listAllAuthorizationClients(
    namespace: string,
    applicationId: string,
    tenant?: PlatformTenantScope
  ): Promise<StoredDeveloperApplicationAuthorizationClient[]>;
  saveAuthorizationClient(
    namespace: string,
    client: StoredDeveloperApplicationAuthorizationClient,
    options?: { createOnly?: boolean } & PlatformTenantScope
  ): Promise<void>;
  commitAuthorizationClientMutation(
    namespace: string,
    client: StoredDeveloperApplicationAuthorizationClient,
    audit: DeveloperApplicationAuditEvent,
    options?: { createOnly?: boolean } & PlatformTenantScope
  ): Promise<void>;
  getVersion(
    namespace: string,
    applicationId: string,
    semver: string,
    tenant?: PlatformTenantScope
  ): Promise<OsdkVersionRecord | null>;
  listVersions(
    namespace: string,
    applicationId: string,
    limit: number,
    tenant?: PlatformTenantScope
  ): Promise<OsdkVersionRecord[]>;
  listAllVersions(
    namespace: string,
    applicationId: string,
    tenant?: PlatformTenantScope
  ): Promise<OsdkVersionRecord[]>;
  saveVersion(
    namespace: string,
    version: OsdkVersionRecord,
    options?: { createOnly?: boolean } & PlatformTenantScope
  ): Promise<void>;
  updateVersionStatus(
    namespace: string,
    applicationId: string,
    semver: string,
    status: OsdkVersionStatus,
    actor: string,
    tenant?: PlatformTenantScope
  ): Promise<OsdkVersionRecord | null>;
  commitVersionStatusMutation(
    namespace: string,
    version: OsdkVersionRecord,
    status: OsdkVersionStatus,
    actor: string,
    audit: DeveloperApplicationAuditEvent,
    tenant?: PlatformTenantScope
  ): Promise<OsdkVersionRecord>;
  getGeneration(
    namespace: string,
    generationId: string,
    tenant?: PlatformTenantScope
  ): Promise<OsdkGenerationRecord | null>;
  findGenerationByIdempotencyKey(
    namespace: string,
    applicationId: string,
    idempotencyKey: string,
    tenant?: PlatformTenantScope
  ): Promise<OsdkGenerationRecord | null>;
  saveGeneration(
    namespace: string,
    generation: OsdkGenerationRecord,
    tenant?: PlatformTenantScope
  ): Promise<void>;
  commitGenerationSuccess(
    namespace: string,
    result: DeveloperApplicationGenerationSuccessCommit,
    audit: DeveloperApplicationAuditEvent,
    tenant?: PlatformTenantScope
  ): Promise<void>;
  commitGenerationFailure(
    namespace: string,
    generation: OsdkGenerationRecord,
    audit: DeveloperApplicationAuditEvent,
    tenant?: PlatformTenantScope
  ): Promise<void>;
  listCompatibilityAudits(
    namespace: string,
    applicationId: string,
    semver: string | undefined,
    limit: number,
    tenant?: PlatformTenantScope
  ): Promise<OsdkCompatibilityAuditRecord[]>;
  saveCompatibilityAudit(
    namespace: string,
    audit: OsdkCompatibilityAuditRecord,
    tenant?: PlatformTenantScope
  ): Promise<void>;
  commitCompatibilityAudit(
    namespace: string,
    compatibilityAudit: OsdkCompatibilityAuditRecord,
    audit: DeveloperApplicationAuditEvent,
    tenant?: PlatformTenantScope
  ): Promise<void>;
  listUsage(
    namespace: string,
    applicationId: string,
    limit: number,
    tenant?: PlatformTenantScope
  ): Promise<DeveloperApplicationUsageRecord[]>;
  saveUsage(
    namespace: string,
    usage: DeveloperApplicationUsageRecord,
    tenant?: PlatformTenantScope
  ): Promise<void>;
  getLongLivedToken(
    namespace: string,
    applicationId: string,
    tokenId: string,
    tenant?: PlatformTenantScope
  ): Promise<StoredDeveloperApplicationLongLivedToken | null>;
  listLongLivedTokens(
    namespace: string,
    applicationId: string,
    limit: number,
    tenant?: PlatformTenantScope
  ): Promise<StoredDeveloperApplicationLongLivedToken[]>;
  commitLongLivedTokenMutation(
    namespace: string,
    token: StoredDeveloperApplicationLongLivedToken,
    audit: DeveloperApplicationAuditEvent,
    options?: { createOnly?: boolean } & PlatformTenantScope
  ): Promise<void>;
  getHostingAsset(
    namespace: string,
    applicationId: string,
    assetId: string,
    tenant?: PlatformTenantScope
  ): Promise<StoredDeveloperApplicationHostingAsset | null>;
  listHostingAssets(
    namespace: string,
    applicationId: string,
    limit: number,
    tenant?: PlatformTenantScope
  ): Promise<StoredDeveloperApplicationHostingAsset[]>;
  commitHostingAssetMutation(
    namespace: string,
    asset: StoredDeveloperApplicationHostingAsset,
    audit: DeveloperApplicationAuditEvent,
    options?: { createOnly?: boolean } & PlatformTenantScope
  ): Promise<void>;
  listBindings(
    namespace: string,
    applicationId: string,
    limit: number,
    tenant?: PlatformTenantScope
  ): Promise<DeveloperApplicationBindingRecord[]>;
  getBinding(
    namespace: string,
    applicationId: string,
    bindingId: string,
    tenant?: PlatformTenantScope
  ): Promise<DeveloperApplicationBindingRecord | null>;
  listAllBindings(
    namespace: string,
    applicationId: string,
    tenant?: PlatformTenantScope
  ): Promise<DeveloperApplicationBindingRecord[]>;
  saveBinding(
    namespace: string,
    binding: DeveloperApplicationBindingRecord,
    tenant?: PlatformTenantScope
  ): Promise<void>;
  commitBindingMutation(
    namespace: string,
    binding: DeveloperApplicationBindingRecord,
    audit: DeveloperApplicationAuditEvent,
    tenant?: PlatformTenantScope
  ): Promise<void>;
  removeBinding(
    namespace: string,
    applicationId: string,
    bindingId: string,
    actor: string,
    changedAt: string,
    tenant?: PlatformTenantScope
  ): Promise<DeveloperApplicationBindingRecord | null>;
  commitBindingRemoval(
    namespace: string,
    applicationId: string,
    bindingId: string,
    actor: string,
    changedAt: string,
    audit: DeveloperApplicationAuditEvent,
    tenant?: PlatformTenantScope
  ): Promise<DeveloperApplicationBindingRecord | null>;
  commitArchive(
    namespace: string,
    result: DeveloperApplicationArchiveCommit,
    audit: DeveloperApplicationAuditEvent,
    tenant?: PlatformTenantScope
  ): Promise<void>;
}

export interface DeveloperApplicationAuditEvent {
  eventType: string;
  recordId: string;
  payload: Record<string, unknown>;
}

export interface DeveloperApplicationArchiveCommit {
  application: DeveloperApplicationRecord;
  authorizationClients: StoredDeveloperApplicationAuthorizationClient[];
  bindings: DeveloperApplicationBindingRecord[];
  longLivedTokens: StoredDeveloperApplicationLongLivedToken[];
}

export interface DeveloperApplicationGenerationSuccessCommit {
  application: DeveloperApplicationRecord;
  generation: OsdkGenerationRecord;
  version: OsdkVersionRecord;
}

export interface StoredDeveloperApplicationAuthorizationClient
  extends DeveloperApplicationAuthorizationClientRecord {
  secretRef?: PlatformSecretRef;
}

export interface StoredDeveloperApplicationLongLivedToken
  extends DeveloperApplicationLongLivedTokenSummary {
  tokenHash: string;
  organizationId: string;
  spaceId: string;
  authorizationMode: DeveloperApplicationAuthorizationClientRecord["authorizationMode"];
}

export interface StoredDeveloperApplicationHostingAsset
  extends DeveloperApplicationHostingAssetSummary {
  blobRef: string;
  entries: Array<{ path: string; bytes: number }>;
}

export const DEVELOPER_APPLICATION_RESOURCE_KIND = "platform.developer-application";
export const DEVELOPER_APPLICATION_AUTHORIZATION_CLIENT_RESOURCE_KIND = "platform.application-authorization-client";
export const OSDK_VERSION_RESOURCE_KIND = "platform.osdk-version";
export const OSDK_VERSION_STATUS_RESOURCE_KIND = "platform.osdk-version-status";
export const OSDK_GENERATION_EXECUTION_KIND = "platform.osdk.generation";
export const OSDK_COMPATIBILITY_AUDIT_EXECUTION_KIND = "platform.osdk.compatibility-audit";
export const DEVELOPER_APPLICATION_USAGE_EXECUTION_KIND = "platform.developer-application.invocation";
export const DEVELOPER_APPLICATION_LONG_LIVED_TOKEN_RESOURCE_KIND = "platform.developer-application-long-lived-token";
export const DEVELOPER_APPLICATION_HOSTING_ASSET_RESOURCE_KIND = "platform.developer-application-hosting-asset";
export const DEVELOPER_APPLICATION_BINDING_RESOURCE_KIND = "platform.developer-application-binding";
export const DEVELOPER_APPLICATION_BINDING_RELATION_KIND = "platform.binds-resource";

export function developerApplicationResourceId(applicationId: string): string {
  return `developer-application:${applicationId}`;
}

export function osdkVersionResourceId(applicationId: string, semver: string): string {
  return `osdk-version:${applicationId}:${semver}`;
}

export function osdkVersionStatusResourceId(applicationId: string, semver: string): string {
  return `osdk-version-status:${applicationId}:${semver}`;
}

export function developerApplicationAuthorizationClientResourceId(applicationId: string, clientId: string): string {
  return `developer-application-authorization-client:${applicationId}:${clientId}`;
}

export function developerApplicationBindingResourceId(applicationId: string, bindingId: string): string {
  return `developer-application-binding:${applicationId}:${bindingId}`;
}

export function developerApplicationLongLivedTokenResourceId(applicationId: string, tokenId: string): string {
  return `developer-application-long-lived-token:${applicationId}:${tokenId}`;
}

export function developerApplicationHostingAssetResourceId(applicationId: string, assetId: string): string {
  return `developer-application-hosting-asset:${applicationId}:${assetId}`;
}

export function developerApplicationBindingRelationId(applicationId: string, bindingId: string): string {
  return `developer-application-binding-relation:${applicationId}:${bindingId}`;
}

export function createMemoryDeveloperApplicationPersistence(options: {
  appendAudit?: (event: DeveloperApplicationAuditEvent) => Promise<void>;
} = {}): DeveloperApplicationPersistence {
  const applications = new Map<string, DeveloperApplicationRecord>();
  const authorizationClients = new Map<string, StoredDeveloperApplicationAuthorizationClient>();
  const versions = new Map<string, OsdkVersionRecord>();
  const versionStatuses = new Map<string, OsdkVersionStatus>();
  const generations = new Map<string, OsdkGenerationRecord>();
  const compatibilityAudits = new Map<string, OsdkCompatibilityAuditRecord>();
  const usageRecords = new Map<string, DeveloperApplicationUsageRecord>();
  const longLivedTokens = new Map<string, StoredDeveloperApplicationLongLivedToken>();
  const hostingAssets = new Map<string, StoredDeveloperApplicationHostingAsset>();
  const bindings = new Map<string, DeveloperApplicationBindingRecord>();

  const scopeKey = (namespace: string, tenant: PlatformTenantScope = {}) =>
    `${tenant.organizationId ?? "platform"}\0${tenant.spaceId ?? "platform-default"}\0${namespace}`;
  const applicationKey = (namespace: string, applicationId: string, tenant?: PlatformTenantScope) =>
    `${scopeKey(namespace, tenant)}\0${applicationId}`;
  const versionKey = (namespace: string, applicationId: string, semver: string, tenant?: PlatformTenantScope) =>
    `${scopeKey(namespace, tenant)}\0${applicationId}\0${semver}`;
  const authorizationClientKey = (namespace: string, applicationId: string, clientId: string, tenant?: PlatformTenantScope) =>
    `${scopeKey(namespace, tenant)}\0${applicationId}\0${clientId}`;
  const generationKey = (namespace: string, generationId: string, tenant?: PlatformTenantScope) =>
    `${scopeKey(namespace, tenant)}\0${generationId}`;
  const auditKey = (namespace: string, auditId: string, tenant?: PlatformTenantScope) =>
    `${scopeKey(namespace, tenant)}\0${auditId}`;
  const usageKey = (namespace: string, usageId: string, tenant?: PlatformTenantScope) =>
    `${scopeKey(namespace, tenant)}\0${usageId}`;
  const bindingKey = (namespace: string, applicationId: string, bindingId: string, tenant?: PlatformTenantScope) =>
    `${scopeKey(namespace, tenant)}\0${applicationId}\0${bindingId}`;
  const hostingAssetKey = (namespace: string, applicationId: string, assetId: string, tenant?: PlatformTenantScope) =>
    `${scopeKey(namespace, tenant)}\0${applicationId}\0${assetId}`;
  const longLivedTokenKey = (namespace: string, applicationId: string, tokenId: string, tenant?: PlatformTenantScope) =>
    `${scopeKey(namespace, tenant)}\0${applicationId}\0${tokenId}`;

  return {
    getApplication: async (namespace, applicationId, tenant) => clone(applications.get(applicationKey(namespace, applicationId, tenant)) ?? null),
    listApplications: async (namespace, projectId, limit, tenant) => Array.from(applications.entries())
      .filter(([key, application]) => key.startsWith(`${scopeKey(namespace, tenant)}\0`) && application.projectId === projectId)
      .map(([, application]) => clone(application))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.applicationId.localeCompare(right.applicationId))
      .slice(0, limit),
    findActiveApplicationBySlug: async (namespace, projectId, slug, tenant) => clone(
      Array.from(applications.entries())
        .find(([key, application]) => key.startsWith(`${scopeKey(namespace, tenant)}\0`)
          && application.projectId === projectId
          && application.slug === slug
          && application.status !== "archived")?.[1] ?? null
    ),
    saveApplication: async (namespace, application, tenant) => {
      applications.set(applicationKey(namespace, application.applicationId, tenant), clone(application));
    },
    commitApplicationMutation: async (namespace, application, audit, tenant) => {
      const key = applicationKey(namespace, application.applicationId, tenant);
      const previous = applications.get(key);
      applications.set(key, clone(application));
      try {
        await options.appendAudit?.(audit);
      } catch (error) {
        if (previous) applications.set(key, previous);
        else applications.delete(key);
        throw error;
      }
    },
    getAuthorizationClient: async (namespace, applicationId, clientId, tenant) => clone(
      authorizationClients.get(authorizationClientKey(namespace, applicationId, clientId, tenant)) ?? null
    ),
    listAuthorizationClients: async (namespace, applicationId, limit, tenant) => Array.from(authorizationClients.entries())
      .filter(([key, client]) => key.startsWith(`${scopeKey(namespace, tenant)}\0${applicationId}\0`) && client.applicationId === applicationId)
      .map(([, client]) => clone(client))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.clientId.localeCompare(right.clientId))
      .slice(0, limit),
    listAllAuthorizationClients: async (namespace, applicationId, tenant) => Array.from(authorizationClients.entries())
      .filter(([key, client]) => key.startsWith(`${scopeKey(namespace, tenant)}\0${applicationId}\0`) && client.applicationId === applicationId)
      .map(([, client]) => clone(client))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.clientId.localeCompare(right.clientId)),
    saveAuthorizationClient: async (namespace, client, options = {}) => {
      const key = authorizationClientKey(namespace, client.applicationId, client.clientId, options);
      if (options.createOnly && authorizationClients.has(key)) throw new Error("authorization client already exists");
      authorizationClients.set(key, clone(client));
    },
    commitAuthorizationClientMutation: async (namespace, client, audit, mutationOptions = {}) => {
      const key = authorizationClientKey(namespace, client.applicationId, client.clientId, mutationOptions);
      const previous = authorizationClients.get(key);
      if (mutationOptions.createOnly && previous) throw new Error("authorization client already exists");
      authorizationClients.set(key, clone(client));
      try {
        await options.appendAudit?.(audit);
      } catch (error) {
        if (previous) authorizationClients.set(key, previous);
        else authorizationClients.delete(key);
        throw error;
      }
    },
    getVersion: async (namespace, applicationId, semver, tenant) => {
      const key = versionKey(namespace, applicationId, semver, tenant);
      const version = versions.get(key);
      return clone(version ? { ...version, status: versionStatuses.get(key) ?? version.status } : null);
    },
    listVersions: async (namespace, applicationId, limit, tenant) => Array.from(versions.entries())
      .filter(([key, version]) => key.startsWith(`${scopeKey(namespace, tenant)}\0${applicationId}\0`) && version.applicationId === applicationId)
      .map(([key, version]) => clone({ ...version, status: versionStatuses.get(key) ?? version.status }))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.semver.localeCompare(left.semver))
      .slice(0, limit),
    listAllVersions: async (namespace, applicationId, tenant) => Array.from(versions.entries())
      .filter(([key, version]) => key.startsWith(`${scopeKey(namespace, tenant)}\0${applicationId}\0`) && version.applicationId === applicationId)
      .map(([key, version]) => clone({ ...version, status: versionStatuses.get(key) ?? version.status }))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.semver.localeCompare(left.semver)),
    saveVersion: async (namespace, version, options = {}) => {
      const key = versionKey(namespace, version.applicationId, version.semver, options);
      if (options.createOnly && versions.has(key)) throw new Error("OSDK version already exists");
      versions.set(key, clone(version));
    },
    updateVersionStatus: async (namespace, applicationId, semver, status, _actor, tenant) => {
      const key = versionKey(namespace, applicationId, semver, tenant);
      const existing = versions.get(key);
      if (!existing) return null;
      versionStatuses.set(key, status);
      const updated = { ...existing, status };
      return clone(updated);
    },
    commitVersionStatusMutation: async (namespace, version, status, _actor, audit, tenant) => {
      const key = versionKey(namespace, version.applicationId, version.semver, tenant);
      const previous = versionStatuses.get(key);
      versionStatuses.set(key, status);
      try {
        await options.appendAudit?.(audit);
      } catch (error) {
        if (previous) versionStatuses.set(key, previous);
        else versionStatuses.delete(key);
        throw error;
      }
      return clone({ ...version, status });
    },
    getGeneration: async (namespace, generationId, tenant) => clone(generations.get(generationKey(namespace, generationId, tenant)) ?? null),
    findGenerationByIdempotencyKey: async (namespace, applicationId, idempotencyKey, tenant) => {
      const prefix = `${scopeKey(namespace, tenant)}\0`;
      const found = Array.from(generations.entries()).find(([key, generation]) =>
        key.startsWith(prefix) && generation.applicationId === applicationId && generation.idempotencyKey === idempotencyKey
      )?.[1];
      return clone(found ?? null);
    },
    saveGeneration: async (namespace, generation, tenant) => {
      generations.set(generationKey(namespace, generation.generationId, tenant), clone(generation));
    },
    commitGenerationSuccess: async (namespace, result, audit, tenant) => {
      const versionStorageKey = versionKey(namespace, result.version.applicationId, result.version.semver, tenant);
      if (versions.has(versionStorageKey)) throw new Error("OSDK version already exists");
      const generationStorageKey = generationKey(namespace, result.generation.generationId, tenant);
      const applicationStorageKey = applicationKey(namespace, result.application.applicationId, tenant);
      const previousGeneration = generations.get(generationStorageKey);
      const previousApplication = applications.get(applicationStorageKey);
      versions.set(versionStorageKey, clone(result.version));
      generations.set(generationStorageKey, clone(result.generation));
      applications.set(applicationStorageKey, clone(result.application));
      try {
        await options.appendAudit?.(audit);
      } catch (error) {
        versions.delete(versionStorageKey);
        if (previousGeneration) generations.set(generationStorageKey, previousGeneration);
        else generations.delete(generationStorageKey);
        if (previousApplication) applications.set(applicationStorageKey, previousApplication);
        else applications.delete(applicationStorageKey);
        throw error;
      }
    },
    commitGenerationFailure: async (namespace, generation, audit, tenant) => {
      const key = generationKey(namespace, generation.generationId, tenant);
      const previous = generations.get(key);
      generations.set(key, clone(generation));
      try {
        await options.appendAudit?.(audit);
      } catch (error) {
        if (previous) generations.set(key, previous);
        else generations.delete(key);
        throw error;
      }
    },
    listCompatibilityAudits: async (namespace, applicationId, semver, limit, tenant) => Array.from(compatibilityAudits.entries())
      .filter(([key, audit]) => key.startsWith(`${scopeKey(namespace, tenant)}\0`) && audit.applicationId === applicationId && (!semver || audit.semver === semver))
      .map(([, audit]) => clone(audit))
      .sort((left, right) => right.auditedAt.localeCompare(left.auditedAt) || left.auditId.localeCompare(right.auditId))
      .slice(0, limit),
    saveCompatibilityAudit: async (namespace, audit, tenant) => {
      compatibilityAudits.set(auditKey(namespace, audit.auditId, tenant), clone(audit));
    },
    commitCompatibilityAudit: async (namespace, compatibilityAudit, audit, tenant) => {
      const key = auditKey(namespace, compatibilityAudit.auditId, tenant);
      const previous = compatibilityAudits.get(key);
      compatibilityAudits.set(key, clone(compatibilityAudit));
      try {
        await options.appendAudit?.(audit);
      } catch (error) {
        if (previous) compatibilityAudits.set(key, previous);
        else compatibilityAudits.delete(key);
        throw error;
      }
    },
    listUsage: async (namespace, applicationId, limit, tenant) => Array.from(usageRecords.entries())
      .filter(([key, usage]) => key.startsWith(`${scopeKey(namespace, tenant)}\0`) && usage.applicationId === applicationId)
      .map(([, usage]) => clone(usage))
      .sort((left, right) => right.recordedAt.localeCompare(left.recordedAt) || left.usageId.localeCompare(right.usageId))
      .slice(0, limit),
    saveUsage: async (namespace, usage, tenant) => {
      usageRecords.set(usageKey(namespace, usage.usageId, tenant), clone(usage));
    },
    getLongLivedToken: async (namespace, applicationId, tokenId, tenant) => clone(
      longLivedTokens.get(longLivedTokenKey(namespace, applicationId, tokenId, tenant)) ?? null
    ),
    listLongLivedTokens: async (namespace, applicationId, limit, tenant) => Array.from(longLivedTokens.entries())
      .filter(([key, token]) => key.startsWith(`${scopeKey(namespace, tenant)}\0${applicationId}\0`) && token.applicationId === applicationId)
      .map(([, token]) => clone(token))
      .sort((left, right) => right.issuedAt.localeCompare(left.issuedAt) || left.tokenId.localeCompare(right.tokenId))
      .slice(0, limit),
    commitLongLivedTokenMutation: async (namespace, token, audit, mutationOptions = {}) => {
      const key = longLivedTokenKey(namespace, token.applicationId, token.tokenId, mutationOptions);
      const previous = longLivedTokens.get(key);
      if (mutationOptions.createOnly && previous) throw new Error("long-lived application token already exists");
      longLivedTokens.set(key, clone(token));
      try {
        await options.appendAudit?.(audit);
      } catch (error) {
        if (previous) longLivedTokens.set(key, previous);
        else longLivedTokens.delete(key);
        throw error;
      }
    },
    getHostingAsset: async (namespace, applicationId, assetId, tenant) => clone(
      hostingAssets.get(hostingAssetKey(namespace, applicationId, assetId, tenant)) ?? null
    ),
    listHostingAssets: async (namespace, applicationId, limit, tenant) => Array.from(hostingAssets.entries())
      .filter(([key, asset]) => key.startsWith(`${scopeKey(namespace, tenant)}\0${applicationId}\0`) && asset.applicationId === applicationId)
      .map(([, asset]) => clone(asset))
      .sort((left, right) => right.version - left.version)
      .slice(0, limit),
    commitHostingAssetMutation: async (namespace, asset, audit, mutationOptions = {}) => {
      const key = hostingAssetKey(namespace, asset.applicationId, asset.assetId, mutationOptions);
      const previous = hostingAssets.get(key);
      if (mutationOptions.createOnly && previous) throw new Error("hosting asset already exists");
      hostingAssets.set(key, clone(asset));
      try {
        await options.appendAudit?.(audit);
      } catch (error) {
        if (previous) hostingAssets.set(key, previous);
        else hostingAssets.delete(key);
        throw error;
      }
    },
    listBindings: async (namespace, applicationId, limit, tenant) => Array.from(bindings.entries())
      .filter(([key, binding]) => key.startsWith(`${scopeKey(namespace, tenant)}\0${applicationId}\0`) && binding.applicationId === applicationId)
      .map(([, binding]) => clone(binding))
      .sort((left, right) => Number(right.status === "active") - Number(left.status === "active") || right.updatedAt.localeCompare(left.updatedAt))
      .slice(0, limit),
    getBinding: async (namespace, applicationId, bindingId, tenant) => clone(
      bindings.get(bindingKey(namespace, applicationId, bindingId, tenant)) ?? null
    ),
    listAllBindings: async (namespace, applicationId, tenant) => Array.from(bindings.entries())
      .filter(([key, binding]) => key.startsWith(`${scopeKey(namespace, tenant)}\0${applicationId}\0`) && binding.applicationId === applicationId)
      .map(([, binding]) => clone(binding))
      .sort((left, right) => Number(right.status === "active") - Number(left.status === "active") || right.updatedAt.localeCompare(left.updatedAt)),
    saveBinding: async (namespace, binding, tenant) => {
      bindings.set(bindingKey(namespace, binding.applicationId, binding.bindingId, tenant), clone(binding));
    },
    commitBindingMutation: async (namespace, binding, audit, tenant) => {
      const key = bindingKey(namespace, binding.applicationId, binding.bindingId, tenant);
      const previous = bindings.get(key);
      bindings.set(key, clone(binding));
      try {
        await options.appendAudit?.(audit);
      } catch (error) {
        if (previous) bindings.set(key, previous);
        else bindings.delete(key);
        throw error;
      }
    },
    removeBinding: async (namespace, applicationId, bindingId, actor, changedAt, tenant) => {
      const key = bindingKey(namespace, applicationId, bindingId, tenant);
      const existing = bindings.get(key);
      if (!existing) return null;
      const removed: DeveloperApplicationBindingRecord = {
        ...existing,
        status: "removed",
        updatedAt: changedAt,
        updatedBy: actor,
        removedAt: changedAt,
        removedBy: actor
      };
      bindings.set(key, clone(removed));
      return clone(removed);
    },
    commitBindingRemoval: async (namespace, applicationId, bindingId, actor, changedAt, audit, tenant) => {
      const key = bindingKey(namespace, applicationId, bindingId, tenant);
      const existing = bindings.get(key);
      if (!existing) return null;
      const removed: DeveloperApplicationBindingRecord = {
        ...existing,
        status: "removed",
        updatedAt: changedAt,
        updatedBy: actor,
        removedAt: changedAt,
        removedBy: actor
      };
      bindings.set(key, clone(removed));
      try {
        await options.appendAudit?.(audit);
      } catch (error) {
        bindings.set(key, existing);
        throw error;
      }
      return clone(removed);
    },
    commitArchive: async (namespace, result, audit, tenant) => {
      const applicationStorageKey = applicationKey(namespace, result.application.applicationId, tenant);
      const previousApplication = applications.get(applicationStorageKey);
      const previousClients = result.authorizationClients.map((client) => {
        const key = authorizationClientKey(namespace, client.applicationId, client.clientId, tenant);
        return { key, value: authorizationClients.get(key) };
      });
      const previousBindings = result.bindings.map((binding) => {
        const key = bindingKey(namespace, binding.applicationId, binding.bindingId, tenant);
        return { key, value: bindings.get(key) };
      });
      const previousLongLivedTokens = result.longLivedTokens.map((token) => {
        const key = longLivedTokenKey(namespace, token.applicationId, token.tokenId, tenant);
        return { key, value: longLivedTokens.get(key) };
      });
      applications.set(
        applicationStorageKey,
        clone(result.application)
      );
      for (const client of result.authorizationClients) {
        authorizationClients.set(
          authorizationClientKey(namespace, client.applicationId, client.clientId, tenant),
          clone(client)
        );
      }
      for (const binding of result.bindings) {
        bindings.set(
          bindingKey(namespace, binding.applicationId, binding.bindingId, tenant),
          clone(binding)
        );
      }
      for (const token of result.longLivedTokens) {
        longLivedTokens.set(longLivedTokenKey(namespace, token.applicationId, token.tokenId, tenant), clone(token));
      }
      try {
        await options.appendAudit?.(audit);
      } catch (error) {
        if (previousApplication) applications.set(applicationStorageKey, previousApplication);
        else applications.delete(applicationStorageKey);
        for (const previous of previousClients) {
          if (previous.value) authorizationClients.set(previous.key, previous.value);
          else authorizationClients.delete(previous.key);
        }
        for (const previous of previousBindings) {
          if (previous.value) bindings.set(previous.key, previous.value);
          else bindings.delete(previous.key);
        }
        for (const previous of previousLongLivedTokens) {
          if (previous.value) longLivedTokens.set(previous.key, previous.value);
          else longLivedTokens.delete(previous.key);
        }
        throw error;
      }
    }
  };
}

function clone<T>(value: T): T {
  return structuredClone(value);
}
