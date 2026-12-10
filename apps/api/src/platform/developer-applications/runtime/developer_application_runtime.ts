import { DeveloperApplicationError } from "../developer_application_error.js";
import { randomUUID } from "node:crypto";
import { operationBindingAuditMetadata } from "../developer_application_operation_bindings.js";
import type { DeveloperApplicationRecord, DeveloperApplicationRestrictionRequirement, DeveloperApplicationUsageRecord } from "#shared/developer-applications";
import { createPlatformBlobStore, type PlatformBlobStore } from "../../../core/persistence/platform_blob_store.js";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformProjectResourcePersistence } from "../../projects/resources/platform_project_resource_persistence.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { createPlatformSecretStore, type PlatformSecretStore } from "../../secrets/platform_secret_store.js";
import { createMemoryDeveloperApplicationPersistence, type DeveloperApplicationAuditEvent, type DeveloperApplicationPersistence } from "../developer_application_persistence.js";
import { type DeveloperApplicationTokenClaims } from "../developer_application_token.js";
import type { DeveloperApplicationAccessContext, CreateDeveloperApplicationServiceOptions } from "../contracts/developer_application_contract.js";
import { assertSafeId, contextAllowsProject } from "../validation/developer_application_values.js";
import { normalizeLoadedApplication } from "../lifecycle/developer_application_configuration.js";

export interface DeveloperApplicationRuntime {
  namespace: string;
  store: DeveloperApplicationPersistence;
  blobStore: PlatformBlobStore;
  projectResources?: PlatformProjectResourcePersistence;
  now(): string;
  tenant(context: DeveloperApplicationAccessContext): ReturnType<typeof platformTenantScope>;
  applicationAllowsContext(application: DeveloperApplicationRecord, context: DeveloperApplicationAccessContext): boolean;
  requireApplication(id: string, context: DeveloperApplicationAccessContext, permission?: "view" | "edit"): Promise<DeveloperApplicationRecord>;
  withApplicationLock<T>(id: string, context: DeveloperApplicationAccessContext, task: () => Promise<T>): Promise<T>;
  withApplicationSlugLock<T>(projectId: string, slug: string, context: DeveloperApplicationAccessContext, task: () => Promise<T>): Promise<T>;
  appendAudit(type: string, id: string, context: DeveloperApplicationAccessContext, payload: Record<string, unknown>): Promise<void>;
  auditEvent(type: string, id: string, context: DeveloperApplicationAccessContext, payload: Record<string, unknown>): DeveloperApplicationAuditEvent;
  saveUsage(decision: DeveloperApplicationUsageRecord["decision"], claims: Pick<DeveloperApplicationTokenClaims, "applicationId" | "projectId" | "versionId" | "semver" | "tokenId" | "actor" | "authorizationClientId">,
    requirement: DeveloperApplicationRestrictionRequirement, context: DeveloperApplicationAccessContext, reasonCode?: string, latencyMs?: number): Promise<void>;
  requiredSecretStore(): PlatformSecretStore;
}

/** Persistence, tenant checks and mutation guards shared by the domain operations. */
export function createDeveloperApplicationRuntime(options: CreateDeveloperApplicationServiceOptions): DeveloperApplicationRuntime {
  const storage = options.storage ?? {};

  const namespace = persistenceNamespace(storage.namespace);

  const persistence = options.persistence;

  const store =
    options.store ??
    persistence?.developerApplications ??
    createMemoryDeveloperApplicationPersistence({
      appendAudit: persistence
        ? async (event) =>
          persistence.appendEvent({
            namespace,
            area: "developer-applications",
            ...event,
          })
        : undefined,
    });

  const blobStore =
    options.blobStore ?? createPlatformBlobStore(options.appRoot, storage);

  const secretStore =
    options.secretStore ??
    (persistence
      ? createPlatformSecretStore(options.appRoot, storage, persistence)
      : undefined);

  const projectResources =
    options.projectResources ?? persistence?.projectResources;

  const now = options.now ?? (() => new Date().toISOString());

  const tenant = (context: DeveloperApplicationAccessContext) =>
    platformTenantScope(context);

  const applicationAllowsContext = (
    application: DeveloperApplicationRecord,
    context: DeveloperApplicationAccessContext,
  ): boolean => {
    const scope = tenant(context);
    if (!contextAllowsProject(application.projectId, context)) return false;
    if (
      application.authorizationProfile.sharedOrganizationIds?.length &&
      !application.authorizationProfile.sharedOrganizationIds.includes(
        scope.organizationId,
      )
    )
      return false;
    return (
      !application.authorizationProfile.sharedPrincipalIds?.length ||
      application.authorizationProfile.sharedPrincipalIds.some(
        (principalId) =>
          principalId === context.actor ||
          context.actorGroups?.includes(principalId),
      )
    );
  };

  const requireApplication = async (
    applicationId: string,
    context: DeveloperApplicationAccessContext,
    permission: "view" | "edit" = "view",
  ) => {
    assertSafeId(applicationId, "application id");
    const storedApplication = await store.getApplication(
      namespace,
      applicationId,
      tenant(context),
    );
    const application = storedApplication
      ? normalizeLoadedApplication(storedApplication)
      : null;
    if (!application || !contextAllowsProject(application.projectId, context)) {
      throw new DeveloperApplicationError(
        "developer application not found",
        404,
        "APPLICATION_NOT_FOUND",
      );
    }
    if (
      application.authorizationProfile.sharedOrganizationIds?.length &&
      !application.authorizationProfile.sharedOrganizationIds.includes(
        tenant(context).organizationId,
      )
    ) {
      throw new DeveloperApplicationError(
        "application is not shared with this organization",
        403,
        "APPLICATION_ORGANIZATION_FORBIDDEN",
      );
    }
    const matchingPrincipals = [
      context.actor,
      ...(context.actorGroups ?? []),
    ].filter((principalId) =>
      application.authorizationProfile.sharedPrincipalIds?.includes(
        principalId,
      ),
    );
    if (
      application.authorizationProfile.sharedPrincipalIds?.length &&
      !matchingPrincipals.length
    ) {
      throw new DeveloperApplicationError(
        "application is not shared with this principal",
        403,
        "APPLICATION_PRINCIPAL_FORBIDDEN",
      );
    }
    if (
      permission === "edit" &&
      application.authorizationProfile.sharedPrincipalIds?.length
    ) {
      const roles = application.authorizationProfile.sharedPrincipalRoles ?? {};
      const effectiveRoles = matchingPrincipals.map(
        (principalId) =>
          roles[principalId] ??
          (principalId === application.createdBy ? "owner" : "editor"),
      );
      if (
        !effectiveRoles.some((role) => role === "owner" || role === "editor")
      ) {
        throw new DeveloperApplicationError(
          "application role does not allow editing",
          403,
          "APPLICATION_EDIT_FORBIDDEN",
        );
      }
    }
    return application;
  };

  const withApplicationLock = async <T>(
    applicationId: string,
    context: DeveloperApplicationAccessContext,
    task: () => Promise<T>,
  ): Promise<T> => {
    const scope = tenant(context);
    const key = [
      namespace,
      scope.organizationId,
      scope.spaceId,
      "developer-application",
      applicationId,
    ].join(":");
    return persistence?.withAdvisoryLock
      ? persistence.withAdvisoryLock(key, task, { timeoutMs: 5_000 })
      : task();
  };

  const withApplicationSlugLock = async <T>(
    projectId: string,
    slug: string,
    context: DeveloperApplicationAccessContext,
    task: () => Promise<T>,
  ): Promise<T> => {
    const scope = tenant(context);
    const key = [
      namespace,
      scope.organizationId,
      scope.spaceId,
      "developer-application-slug",
      projectId,
      slug,
    ].join(":");
    return persistence?.withAdvisoryLock
      ? persistence.withAdvisoryLock(key, task, { timeoutMs: 5_000 })
      : task();
  };

  const appendAudit = async (
    eventType: string,
    applicationId: string,
    context: DeveloperApplicationAccessContext,
    payload: Record<string, unknown>,
  ) => {
    if (!persistence) return;
    await persistence.appendEvent({
      namespace,
      ...tenant(context),
      area: "developer-applications",
      eventType,
      recordId: applicationId,
      payload: {
        at: now(),
        actor: context.actor,
        applicationId,
        ...tenant(context),
        ...payload,
      },
    });
  };

  const auditEvent = (
    eventType: string,
    applicationId: string,
    context: DeveloperApplicationAccessContext,
    payload: Record<string, unknown>,
  ): DeveloperApplicationAuditEvent => ({
    eventType,
    recordId: applicationId,
    payload: {
      at: now(),
      actor: context.actor,
      applicationId,
      ...tenant(context),
      ...payload,
    },
  });

  const saveUsage = async (
    decision: DeveloperApplicationUsageRecord["decision"],
    claims: {
      applicationId: string;
      projectId: string;
      versionId: string;
      semver: string;
      tokenId: string;
      actor: string;
      authorizationClientId?: string;
    },
    requirement: DeveloperApplicationRestrictionRequirement,
    context: DeveloperApplicationAccessContext,
    reasonCode?: string,
    latencyMs?: number,
  ): Promise<void> => {
    const recordedAt = now();
    const usage: DeveloperApplicationUsageRecord = {
      usageId: `developer-application-usage-${randomUUID()}`,
      applicationId: claims.applicationId,
      projectId: claims.projectId,
      versionId: claims.versionId,
      semver: claims.semver,
      decision,
      operation: requirement.operation,
      ...operationBindingAuditMetadata(requirement),
      resources: requirement.resources ?? [],
      actor: context.actor,
      tokenId: claims.tokenId,
      ...(claims.authorizationClientId
        ? { authorizationClientId: claims.authorizationClientId }
        : {}),
      ...(reasonCode ? { reasonCode } : {}),
      ...(latencyMs !== undefined
        ? { latencyMs: Math.max(0, Math.round(latencyMs * 100) / 100) }
        : {}),
      recordedAt,
    };
    await store.saveUsage(namespace, usage, tenant(context));
  };

  const requiredSecretStore = (): PlatformSecretStore => {
    if (!secretStore) {
      throw new DeveloperApplicationError(
        "platform secret storage is required for confidential authorization clients",
        503,
        "AUTHORIZATION_CLIENT_SECRET_STORE_UNAVAILABLE",
      );
    }
    return secretStore;
  };
  return { namespace, store, blobStore, projectResources, now, tenant, applicationAllowsContext, requireApplication, withApplicationLock, withApplicationSlugLock, appendAudit, auditEvent, saveUsage, requiredSecretStore };
}
