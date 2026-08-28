import type pg from "pg";
import type {
  DeveloperApplicationBindingRecord,
  DeveloperApplicationRecord,
  DeveloperApplicationUsageRecord,
  OsdkCompatibilityAuditRecord,
  OsdkGenerationRecord,
  OsdkVersionRecord,
  OsdkVersionStatus
} from "#shared/developer-applications";
import {
  DEVELOPER_APPLICATION_BINDING_RELATION_KIND,
  DEVELOPER_APPLICATION_BINDING_RESOURCE_KIND,
  DEVELOPER_APPLICATION_USAGE_EXECUTION_KIND,
  DEVELOPER_APPLICATION_LONG_LIVED_TOKEN_RESOURCE_KIND,
  DEVELOPER_APPLICATION_HOSTING_ASSET_RESOURCE_KIND,
  DEVELOPER_APPLICATION_AUTHORIZATION_CLIENT_RESOURCE_KIND,
  DEVELOPER_APPLICATION_RESOURCE_KIND,
  OSDK_GENERATION_EXECUTION_KIND,
  OSDK_COMPATIBILITY_AUDIT_EXECUTION_KIND,
  OSDK_VERSION_RESOURCE_KIND,
  OSDK_VERSION_STATUS_RESOURCE_KIND,
  developerApplicationAuthorizationClientResourceId,
  developerApplicationBindingRelationId,
  developerApplicationBindingResourceId,
  developerApplicationLongLivedTokenResourceId,
  developerApplicationHostingAssetResourceId,
  developerApplicationResourceId,
  osdkVersionResourceId,
  osdkVersionStatusResourceId,
  type DeveloperApplicationArchiveCommit,
  type DeveloperApplicationAuditEvent,
  type DeveloperApplicationGenerationSuccessCommit,
  type DeveloperApplicationPersistence,
  type StoredDeveloperApplicationAuthorizationClient,
  type StoredDeveloperApplicationLongLivedToken,
  type StoredDeveloperApplicationHostingAsset
} from "../../../../platform/developer-applications/developer_application_persistence.js";
import type { PlatformResourceCursor, PlatformResourceUpsert } from "../../../../platform/resources/platform_resource_kernel.js";
import { platformTenantScope, type PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import { appendPostgresEvent } from "../platform_persistence_postgres_append.js";
import { releasePostgresTenantClient } from "../platform_persistence_postgres_tenant.js";
import {
  PostgresPlatformExecutionKernelPersistence,
  upsertPostgresPlatformExecution
} from "./platform_persistence_postgres_execution_kernel.js";
import {
  PostgresPlatformResourceKernelPersistence,
  upsertPostgresPlatformResource,
  upsertPostgresPlatformResourceRelation,
  upsertPostgresPlatformResources
} from "./platform_persistence_postgres_resource_kernel.js";

interface OsdkVersionStatusRecord {
  applicationId: string;
  projectId: string;
  semver: string;
  status: OsdkVersionStatus;
  changedAt: string;
  changedBy: string;
}

export class PostgresDeveloperApplicationPersistence implements DeveloperApplicationPersistence {
  private readonly resources: PostgresPlatformResourceKernelPersistence;
  private readonly executions: PostgresPlatformExecutionKernelPersistence;

  constructor(private readonly pool: pg.Pool, ready: () => Promise<void>) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
    this.executions = new PostgresPlatformExecutionKernelPersistence(pool, ready);
  }

  async getApplication(namespace: string, applicationId: string, tenant: PlatformTenantScope = {}): Promise<DeveloperApplicationRecord | null> {
    const resource = await this.resources.getResource<DeveloperApplicationRecord>(
      namespace,
      developerApplicationResourceId(applicationId),
      tenant
    );
    return resource?.kindId === DEVELOPER_APPLICATION_RESOURCE_KIND ? resource.body : null;
  }

  async listApplications(namespace: string, projectId: string, limit: number, tenant: PlatformTenantScope = {}): Promise<DeveloperApplicationRecord[]> {
    const page = await this.resources.listResources<DeveloperApplicationRecord>({
      namespace,
      kindId: DEVELOPER_APPLICATION_RESOURCE_KIND,
      projectId,
      limit,
      ...tenant
    });
    return page.resources.map((resource) => resource.body);
  }

  async findActiveApplicationBySlug(
    namespace: string,
    projectId: string,
    slug: string,
    tenant: PlatformTenantScope = {}
  ): Promise<DeveloperApplicationRecord | null> {
    const findByStatus = async (status: "draft" | "active") => {
      const page = await this.resources.listResources<DeveloperApplicationRecord>({
        namespace,
        kindId: DEVELOPER_APPLICATION_RESOURCE_KIND,
        projectId,
        status,
        bodyContains: { slug },
        limit: 1,
        ...tenant
      });
      return page.resources[0]?.body ?? null;
    };
    const [draft, active] = await Promise.all([findByStatus("draft"), findByStatus("active")]);
    return draft ?? active;
  }

  async saveApplication(namespace: string, application: DeveloperApplicationRecord, tenant: PlatformTenantScope = {}): Promise<void> {
    await this.registerResourceKinds(namespace, tenant);
    await this.resources.upsertResource({
      namespace,
      resourceId: developerApplicationResourceId(application.applicationId),
      kindId: DEVELOPER_APPLICATION_RESOURCE_KIND,
      projectId: application.projectId,
      name: application.displayName,
      status: application.status === "archived" ? "archived" : application.status === "draft" ? "draft" : "active",
      schemaVersion: 1,
      body: application,
      metadata: { applicationId: application.applicationId, slug: application.slug },
      changedAt: application.updatedAt,
      changedBy: application.updatedBy,
      ...tenant
    });
  }

  async commitApplicationMutation(
    namespace: string,
    application: DeveloperApplicationRecord,
    audit: DeveloperApplicationAuditEvent,
    tenantScope: PlatformTenantScope = {}
  ): Promise<void> {
    await this.registerResourceKinds(namespace, tenantScope);
    const tenant = platformTenantScope(tenantScope);
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await upsertPostgresPlatformResource(client, {
        namespace,
        resourceId: developerApplicationResourceId(application.applicationId),
        kindId: DEVELOPER_APPLICATION_RESOURCE_KIND,
        projectId: application.projectId,
        name: application.displayName,
        status: application.status === "archived" ? "archived" : application.status === "draft" ? "draft" : "active",
        schemaVersion: 1,
        body: application,
        metadata: { applicationId: application.applicationId, slug: application.slug },
        changedAt: application.updatedAt,
        changedBy: application.updatedBy,
        ...tenant
      });
      await appendPostgresEvent(client, {
        namespace,
        area: "developer-applications",
        ...audit,
        ...tenant
      });
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async getAuthorizationClient(
    namespace: string,
    applicationId: string,
    clientId: string,
    tenant: PlatformTenantScope = {}
  ): Promise<StoredDeveloperApplicationAuthorizationClient | null> {
    const resource = await this.resources.getResource<StoredDeveloperApplicationAuthorizationClient>(
      namespace,
      developerApplicationAuthorizationClientResourceId(applicationId, clientId),
      tenant
    );
    return resource?.kindId === DEVELOPER_APPLICATION_AUTHORIZATION_CLIENT_RESOURCE_KIND ? resource.body : null;
  }

  async listAuthorizationClients(
    namespace: string,
    applicationId: string,
    limit: number,
    tenant: PlatformTenantScope = {}
  ): Promise<StoredDeveloperApplicationAuthorizationClient[]> {
    const page = await this.resources.listResources<StoredDeveloperApplicationAuthorizationClient>({
      namespace,
      kindId: DEVELOPER_APPLICATION_AUTHORIZATION_CLIENT_RESOURCE_KIND,
      bodyContains: { applicationId },
      limit,
      ...tenant
    });
    return page.resources.map((resource) => resource.body);
  }

  async listAllAuthorizationClients(
    namespace: string,
    applicationId: string,
    tenant: PlatformTenantScope = {}
  ): Promise<StoredDeveloperApplicationAuthorizationClient[]> {
    return this.listAllResourcesForApplication(
      namespace,
      DEVELOPER_APPLICATION_AUTHORIZATION_CLIENT_RESOURCE_KIND,
      applicationId,
      tenant
    );
  }

  async saveAuthorizationClient(
    namespace: string,
    client: StoredDeveloperApplicationAuthorizationClient,
    options: { createOnly?: boolean } & PlatformTenantScope = {}
  ): Promise<void> {
    await this.registerResourceKinds(namespace, options);
    if (options.createOnly && await this.getAuthorizationClient(namespace, client.applicationId, client.clientId, options)) {
      throw new Error("authorization client already exists");
    }
    await this.resources.upsertResource({
      namespace,
      resourceId: developerApplicationAuthorizationClientResourceId(client.applicationId, client.clientId),
      kindId: DEVELOPER_APPLICATION_AUTHORIZATION_CLIENT_RESOURCE_KIND,
      projectId: client.projectId,
      name: client.displayName,
      status: client.status === "active" ? "active" : "archived",
      schemaVersion: 1,
      body: client,
      metadata: {
        applicationId: client.applicationId,
        authorizationMode: client.authorizationMode,
        clientId: client.clientId,
        credentialVersion: client.credentialVersion,
        principalId: client.principalId
      },
      changedAt: client.updatedAt,
      changedBy: client.updatedBy,
      ...options
    });
  }

  async commitAuthorizationClientMutation(
    namespace: string,
    authorizationClient: StoredDeveloperApplicationAuthorizationClient,
    audit: DeveloperApplicationAuditEvent,
    options: { createOnly?: boolean } & PlatformTenantScope = {}
  ): Promise<void> {
    await this.registerResourceKinds(namespace, options);
    if (options.createOnly && await this.getAuthorizationClient(
      namespace,
      authorizationClient.applicationId,
      authorizationClient.clientId,
      options
    )) {
      throw new Error("authorization client already exists");
    }
    const tenant = platformTenantScope(options);
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await upsertPostgresPlatformResource(client, {
        namespace,
        resourceId: developerApplicationAuthorizationClientResourceId(
          authorizationClient.applicationId,
          authorizationClient.clientId
        ),
        kindId: DEVELOPER_APPLICATION_AUTHORIZATION_CLIENT_RESOURCE_KIND,
        projectId: authorizationClient.projectId,
        name: authorizationClient.displayName,
        status: authorizationClient.status === "active" ? "active" : "archived",
        schemaVersion: 1,
        body: authorizationClient,
        metadata: {
          applicationId: authorizationClient.applicationId,
          authorizationMode: authorizationClient.authorizationMode,
          clientId: authorizationClient.clientId,
          credentialVersion: authorizationClient.credentialVersion,
          principalId: authorizationClient.principalId
        },
        changedAt: authorizationClient.updatedAt,
        changedBy: authorizationClient.updatedBy,
        ...tenant
      });
      await appendPostgresEvent(client, {
        namespace,
        area: "developer-applications",
        ...audit,
        ...tenant
      });
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async getVersion(namespace: string, applicationId: string, semver: string, tenant: PlatformTenantScope = {}): Promise<OsdkVersionRecord | null> {
    const resource = await this.resources.getResource<OsdkVersionRecord>(
      namespace,
      osdkVersionResourceId(applicationId, semver),
      tenant
    );
    if (resource?.kindId !== OSDK_VERSION_RESOURCE_KIND) return null;
    const status = await this.getVersionStatus(namespace, applicationId, semver, tenant);
    return { ...resource.body, status: status?.status ?? resource.body.status };
  }

  async listVersions(namespace: string, applicationId: string, limit: number, tenant: PlatformTenantScope = {}): Promise<OsdkVersionRecord[]> {
    const page = await this.resources.listResources<OsdkVersionRecord>({
      namespace,
      kindId: OSDK_VERSION_RESOURCE_KIND,
      bodyContains: { applicationId },
      limit,
      ...tenant
    });
    const statuses = await this.resources.listResources<OsdkVersionStatusRecord>({
      namespace,
      kindId: OSDK_VERSION_STATUS_RESOURCE_KIND,
      bodyContains: { applicationId },
      limit: 500,
      ...tenant
    });
    const statusBySemver = new Map(statuses.resources.map((resource) => [resource.body.semver, resource.body.status]));
    return page.resources.map((resource) => ({
      ...resource.body,
      status: statusBySemver.get(resource.body.semver) ?? resource.body.status
    }));
  }

  async listAllVersions(
    namespace: string,
    applicationId: string,
    tenant: PlatformTenantScope = {}
  ): Promise<OsdkVersionRecord[]> {
    const [versions, statuses] = await Promise.all([
      this.listAllResourcesForApplication<OsdkVersionRecord>(
        namespace,
        OSDK_VERSION_RESOURCE_KIND,
        applicationId,
        tenant
      ),
      this.listAllResourcesForApplication<OsdkVersionStatusRecord>(
        namespace,
        OSDK_VERSION_STATUS_RESOURCE_KIND,
        applicationId,
        tenant
      )
    ]);
    const statusBySemver = new Map(statuses.map((status) => [status.semver, status.status]));
    return versions.map((version) => ({
      ...version,
      status: statusBySemver.get(version.semver) ?? version.status
    }));
  }

  async saveVersion(namespace: string, version: OsdkVersionRecord, options: { createOnly?: boolean } & PlatformTenantScope = {}): Promise<void> {
    await this.registerResourceKinds(namespace, options);
    if (options.createOnly && await this.getVersion(namespace, version.applicationId, version.semver, options)) {
      throw new Error("OSDK version already exists");
    }
    await this.resources.upsertResource({
      namespace,
      resourceId: osdkVersionResourceId(version.applicationId, version.semver),
      kindId: OSDK_VERSION_RESOURCE_KIND,
      projectId: version.projectId,
      name: `${version.packageName}@${version.semver}`,
      status: version.status === "ready" ? "active" : "archived",
      schemaVersion: 1,
      body: version,
      metadata: {
        applicationId: version.applicationId,
        artifactSha256: version.artifact.sha256,
        manifestSha256: version.snapshotSha256,
        semver: version.semver
      },
      changedAt: version.createdAt,
      changedBy: version.createdBy,
      ...options
    });
  }

  async updateVersionStatus(
    namespace: string,
    applicationId: string,
    semver: string,
    status: OsdkVersionStatus,
    actor: string,
    tenant: PlatformTenantScope = {}
  ): Promise<OsdkVersionRecord | null> {
    const existing = await this.getVersion(namespace, applicationId, semver, tenant);
    if (!existing) return null;
    const changedAt = new Date().toISOString();
    const updated = { ...existing, status };
    await this.registerResourceKinds(namespace, tenant);
    await this.resources.upsertResource({
      namespace,
      resourceId: osdkVersionStatusResourceId(applicationId, semver),
      kindId: OSDK_VERSION_STATUS_RESOURCE_KIND,
      projectId: updated.projectId,
      name: `${updated.packageName}@${updated.semver} lifecycle`,
      status: "active",
      schemaVersion: 1,
      body: {
        applicationId,
        projectId: updated.projectId,
        semver,
        status,
        changedAt,
        changedBy: actor
      } satisfies OsdkVersionStatusRecord,
      metadata: {
        applicationId,
        semver,
        versionResourceId: osdkVersionResourceId(applicationId, semver)
      },
      changedAt,
      changedBy: actor,
      ...tenant
    });
    return updated;
  }

  async commitVersionStatusMutation(
    namespace: string,
    version: OsdkVersionRecord,
    status: OsdkVersionStatus,
    actor: string,
    audit: DeveloperApplicationAuditEvent,
    tenantScope: PlatformTenantScope = {}
  ): Promise<OsdkVersionRecord> {
    await this.registerResourceKinds(namespace, tenantScope);
    const tenant = platformTenantScope(tenantScope);
    const changedAt = new Date().toISOString();
    const updated = { ...version, status };
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await upsertPostgresPlatformResource(client, {
        namespace,
        resourceId: osdkVersionStatusResourceId(version.applicationId, version.semver),
        kindId: OSDK_VERSION_STATUS_RESOURCE_KIND,
        projectId: version.projectId,
        name: `${version.packageName}@${version.semver} lifecycle`,
        status: "active",
        schemaVersion: 1,
        body: {
          applicationId: version.applicationId,
          projectId: version.projectId,
          semver: version.semver,
          status,
          changedAt,
          changedBy: actor
        } satisfies OsdkVersionStatusRecord,
        metadata: {
          applicationId: version.applicationId,
          semver: version.semver,
          versionResourceId: osdkVersionResourceId(version.applicationId, version.semver)
        },
        changedAt,
        changedBy: actor,
        ...tenant
      });
      await appendPostgresEvent(client, { namespace, area: "developer-applications", ...audit, ...tenant });
      await client.query("commit");
      return updated;
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  private async getVersionStatus(
    namespace: string,
    applicationId: string,
    semver: string,
    tenant: PlatformTenantScope
  ): Promise<OsdkVersionStatusRecord | null> {
    const resource = await this.resources.getResource<OsdkVersionStatusRecord>(
      namespace,
      osdkVersionStatusResourceId(applicationId, semver),
      tenant
    );
    return resource?.kindId === OSDK_VERSION_STATUS_RESOURCE_KIND ? resource.body : null;
  }

  async getGeneration(namespace: string, generationId: string, tenant: PlatformTenantScope = {}): Promise<OsdkGenerationRecord | null> {
    const execution = await this.executions.getExecution<OsdkGenerationRecord>(namespace, generationId, tenant);
    return execution?.kindId === OSDK_GENERATION_EXECUTION_KIND ? execution.body : null;
  }

  async findGenerationByIdempotencyKey(
    namespace: string,
    applicationId: string,
    idempotencyKey: string,
    tenant: PlatformTenantScope = {}
  ): Promise<OsdkGenerationRecord | null> {
    const page = await this.executions.listExecutions<OsdkGenerationRecord>({
      namespace,
      kindId: OSDK_GENERATION_EXECUTION_KIND,
      resourceId: developerApplicationResourceId(applicationId),
      correlationId: idempotencyKey,
      limit: 1,
      ...tenant
    });
    return page.executions[0]?.body ?? null;
  }

  async saveGeneration(namespace: string, generation: OsdkGenerationRecord, tenant: PlatformTenantScope = {}): Promise<void> {
    await this.registerGenerationKind(namespace, tenant);
    await this.executions.upsertExecution(this.generationExecutionInput(namespace, generation, tenant));
  }

  async commitGenerationFailure(
    namespace: string,
    generation: OsdkGenerationRecord,
    audit: DeveloperApplicationAuditEvent,
    tenantScope: PlatformTenantScope = {}
  ): Promise<void> {
    await this.registerGenerationKind(namespace, tenantScope);
    const tenant = platformTenantScope(tenantScope);
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await upsertPostgresPlatformExecution(client, this.generationExecutionInput(namespace, generation, tenant));
      await appendPostgresEvent(client, { namespace, area: "developer-applications", ...audit, ...tenant });
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async commitGenerationSuccess(
    namespace: string,
    result: DeveloperApplicationGenerationSuccessCommit,
    audit: DeveloperApplicationAuditEvent,
    tenant: PlatformTenantScope = {}
  ): Promise<void> {
    await this.registerResourceKinds(namespace, tenant);
    await this.registerGenerationKind(namespace, tenant);
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await upsertPostgresPlatformResource(client, {
        namespace,
        resourceId: osdkVersionResourceId(result.version.applicationId, result.version.semver),
        kindId: OSDK_VERSION_RESOURCE_KIND,
        projectId: result.version.projectId,
        name: `${result.version.packageName}@${result.version.semver}`,
        status: result.version.status === "ready" ? "active" : "archived",
        schemaVersion: 1,
        body: result.version,
        metadata: {
          applicationId: result.version.applicationId,
          artifactSha256: result.version.artifact.sha256,
          manifestSha256: result.version.snapshotSha256,
          semver: result.version.semver
        },
        changedAt: result.version.createdAt,
        changedBy: result.version.createdBy,
        ...tenant
      });
      await upsertPostgresPlatformExecution(
        client,
        this.generationExecutionInput(namespace, result.generation, tenant)
      );
      await upsertPostgresPlatformResource(client, {
        namespace,
        resourceId: developerApplicationResourceId(result.application.applicationId),
        kindId: DEVELOPER_APPLICATION_RESOURCE_KIND,
        projectId: result.application.projectId,
        name: result.application.displayName,
        status: result.application.status === "archived"
          ? "archived"
          : result.application.status === "draft" ? "draft" : "active",
        schemaVersion: 1,
        body: result.application,
        metadata: { applicationId: result.application.applicationId, slug: result.application.slug },
        changedAt: result.application.updatedAt,
        changedBy: result.application.updatedBy,
        ...tenant
      });
      await appendPostgresEvent(client, { namespace, area: "developer-applications", ...audit, ...tenant });
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  private async registerGenerationKind(namespace: string, tenant: PlatformTenantScope): Promise<void> {
    await this.executions.registerKind({
      namespace,
      kindId: OSDK_GENERATION_EXECUTION_KIND,
      displayName: "OSDK generation",
      description: "Application-specific OSDK package generation",
      scope: "project",
      lifecycle: "job",
      allowedStatuses: ["queued", "running", "succeeded", "failed"],
      terminalStatuses: ["succeeded", "failed"],
      defaultMaxAttempts: 1,
      ...tenant
    });
  }

  private generationExecutionInput(
    namespace: string,
    generation: OsdkGenerationRecord,
    tenant: PlatformTenantScope
  ) {
    return {
      namespace,
      executionId: generation.generationId,
      kindId: OSDK_GENERATION_EXECUTION_KIND,
      projectId: generation.projectId,
      resourceId: developerApplicationResourceId(generation.applicationId),
      correlationId: generation.idempotencyKey,
      status: generation.status,
      attempt: generation.attempt,
      maxAttempts: 1,
      queuedAt: generation.queuedAt,
      startedAt: generation.startedAt ?? generation.queuedAt,
      ...(generation.finishedAt ? { finishedAt: generation.finishedAt } : {}),
      body: generation,
      metadata: {
        applicationId: generation.applicationId,
        requestedSemver: generation.requestedSemver
      },
      changedAt: generation.finishedAt ?? generation.startedAt ?? generation.queuedAt,
      changedBy: generation.requestedBy,
      ...tenant
    };
  }

  async listCompatibilityAudits(
    namespace: string,
    applicationId: string,
    semver: string | undefined,
    limit: number,
    tenant: PlatformTenantScope = {}
  ): Promise<OsdkCompatibilityAuditRecord[]> {
    const page = await this.executions.listExecutions<OsdkCompatibilityAuditRecord>({
      namespace,
      kindId: OSDK_COMPATIBILITY_AUDIT_EXECUTION_KIND,
      resourceId: developerApplicationResourceId(applicationId),
      ...(semver ? { correlationId: semver } : {}),
      limit,
      ...tenant
    });
    return page.executions.map((execution) => execution.body);
  }

  async saveCompatibilityAudit(
    namespace: string,
    audit: OsdkCompatibilityAuditRecord,
    tenant: PlatformTenantScope = {}
  ): Promise<void> {
    await this.registerCompatibilityAuditKind(namespace, tenant);
    await this.executions.upsertExecution(this.compatibilityAuditExecutionInput(namespace, audit, tenant));
  }

  async commitCompatibilityAudit(
    namespace: string,
    compatibilityAudit: OsdkCompatibilityAuditRecord,
    audit: DeveloperApplicationAuditEvent,
    tenantScope: PlatformTenantScope = {}
  ): Promise<void> {
    await this.registerCompatibilityAuditKind(namespace, tenantScope);
    const tenant = platformTenantScope(tenantScope);
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await upsertPostgresPlatformExecution(
        client,
        this.compatibilityAuditExecutionInput(namespace, compatibilityAudit, tenant)
      );
      await appendPostgresEvent(client, { namespace, area: "developer-applications", ...audit, ...tenant });
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  private async registerCompatibilityAuditKind(namespace: string, tenant: PlatformTenantScope): Promise<void> {
    await this.executions.registerKind({
      namespace,
      kindId: OSDK_COMPATIBILITY_AUDIT_EXECUTION_KIND,
      displayName: "OSDK compatibility audit",
      description: "Checks an immutable OSDK manifest against the current governed registries",
      scope: "project",
      lifecycle: "run",
      allowedStatuses: ["compatible", "degraded", "incompatible"],
      terminalStatuses: ["compatible", "degraded", "incompatible"],
      defaultMaxAttempts: 1,
      ...tenant
    });
  }

  private compatibilityAuditExecutionInput(
    namespace: string,
    audit: OsdkCompatibilityAuditRecord,
    tenant: PlatformTenantScope
  ) {
    return {
      namespace,
      executionId: audit.auditId,
      kindId: OSDK_COMPATIBILITY_AUDIT_EXECUTION_KIND,
      projectId: audit.projectId,
      resourceId: developerApplicationResourceId(audit.applicationId),
      correlationId: audit.semver,
      status: audit.status,
      attempt: 1,
      maxAttempts: 1,
      queuedAt: audit.auditedAt,
      startedAt: audit.auditedAt,
      finishedAt: audit.auditedAt,
      body: audit,
      metadata: {
        applicationId: audit.applicationId,
        semver: audit.semver,
        versionId: audit.versionId
      },
      changedAt: audit.auditedAt,
      changedBy: audit.auditedBy,
      ...tenant
    };
  }

  async listUsage(
    namespace: string,
    applicationId: string,
    limit: number,
    tenant: PlatformTenantScope = {}
  ): Promise<DeveloperApplicationUsageRecord[]> {
    const page = await this.executions.listExecutions<DeveloperApplicationUsageRecord>({
      namespace,
      kindId: DEVELOPER_APPLICATION_USAGE_EXECUTION_KIND,
      resourceId: developerApplicationResourceId(applicationId),
      limit,
      ...tenant
    });
    return page.executions.map((execution) => execution.body);
  }

  async saveUsage(
    namespace: string,
    usage: DeveloperApplicationUsageRecord,
    tenant: PlatformTenantScope = {}
  ): Promise<void> {
    await this.executions.registerKind({
      namespace,
      kindId: DEVELOPER_APPLICATION_USAGE_EXECUTION_KIND,
      displayName: "Developer application invocation",
      description: "Authorized and denied application-context platform calls",
      scope: "project",
      lifecycle: "run",
      allowedStatuses: ["authorized", "denied"],
      terminalStatuses: ["authorized", "denied"],
      defaultMaxAttempts: 1,
      ...tenant
    });
    await this.executions.upsertExecution({
      namespace,
      executionId: usage.usageId,
      kindId: DEVELOPER_APPLICATION_USAGE_EXECUTION_KIND,
      projectId: usage.projectId,
      resourceId: developerApplicationResourceId(usage.applicationId),
      correlationId: usage.tokenId,
      status: usage.decision,
      attempt: 1,
      maxAttempts: 1,
      queuedAt: usage.recordedAt,
      startedAt: usage.recordedAt,
      finishedAt: usage.recordedAt,
      body: usage,
      metadata: {
        applicationId: usage.applicationId,
        operation: usage.operation,
        reasonCode: usage.reasonCode,
        semver: usage.semver
      },
      changedAt: usage.recordedAt,
      changedBy: usage.actor,
      ...tenant
    });
  }

  async getLongLivedToken(
    namespace: string,
    applicationId: string,
    tokenId: string,
    tenant: PlatformTenantScope = {}
  ): Promise<StoredDeveloperApplicationLongLivedToken | null> {
    const resource = await this.resources.getResource<StoredDeveloperApplicationLongLivedToken>(
      namespace,
      developerApplicationLongLivedTokenResourceId(applicationId, tokenId),
      tenant
    );
    return resource?.kindId === DEVELOPER_APPLICATION_LONG_LIVED_TOKEN_RESOURCE_KIND ? resource.body : null;
  }

  async listLongLivedTokens(
    namespace: string,
    applicationId: string,
    limit: number,
    tenant: PlatformTenantScope = {}
  ): Promise<StoredDeveloperApplicationLongLivedToken[]> {
    const page = await this.resources.listResources<StoredDeveloperApplicationLongLivedToken>({
      namespace,
      kindId: DEVELOPER_APPLICATION_LONG_LIVED_TOKEN_RESOURCE_KIND,
      bodyContains: { applicationId },
      limit,
      ...tenant
    });
    return page.resources.map((resource) => resource.body);
  }

  async commitLongLivedTokenMutation(
    namespace: string,
    token: StoredDeveloperApplicationLongLivedToken,
    audit: DeveloperApplicationAuditEvent,
    options: { createOnly?: boolean } & PlatformTenantScope = {}
  ): Promise<void> {
    await this.registerResourceKinds(namespace, options);
    const tenant = platformTenantScope(options);
    const resourceId = developerApplicationLongLivedTokenResourceId(token.applicationId, token.tokenId);
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      if (options.createOnly) {
        const existing = await client.query(
          `select 1 from platform_resources
           where organization_id = $1 and space_id = $2 and namespace = $3 and resource_id = $4
           limit 1`,
          [tenant.organizationId, tenant.spaceId, namespace, resourceId]
        );
        if (existing.rowCount) throw new Error("long-lived application token already exists");
      }
      await upsertPostgresPlatformResource(client, {
        namespace,
        resourceId,
        kindId: DEVELOPER_APPLICATION_LONG_LIVED_TOKEN_RESOURCE_KIND,
        projectId: token.projectId,
        name: token.displayName,
        status: token.status === "active" ? "active" : "archived",
        schemaVersion: 1,
        body: token,
        metadata: {
          applicationId: token.applicationId,
          semver: token.semver,
          tokenId: token.tokenId
        },
        changedAt: token.revokedAt ?? token.lastUsedAt ?? token.issuedAt,
        changedBy: token.revokedBy ?? token.actor,
        ...tenant
      });
      await appendPostgresEvent(client, { namespace, area: "developer-applications", ...audit, ...tenant });
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async getHostingAsset(
    namespace: string,
    applicationId: string,
    assetId: string,
    tenant: PlatformTenantScope = {}
  ): Promise<StoredDeveloperApplicationHostingAsset | null> {
    const resource = await this.resources.getResource<StoredDeveloperApplicationHostingAsset>(
      namespace,
      developerApplicationHostingAssetResourceId(applicationId, assetId),
      tenant
    );
    return resource?.kindId === DEVELOPER_APPLICATION_HOSTING_ASSET_RESOURCE_KIND ? resource.body : null;
  }

  async listHostingAssets(
    namespace: string,
    applicationId: string,
    limit: number,
    tenant: PlatformTenantScope = {}
  ): Promise<StoredDeveloperApplicationHostingAsset[]> {
    const page = await this.resources.listResources<StoredDeveloperApplicationHostingAsset>({
      namespace,
      kindId: DEVELOPER_APPLICATION_HOSTING_ASSET_RESOURCE_KIND,
      bodyContains: { applicationId },
      limit,
      ...tenant
    });
    return page.resources.map((resource) => resource.body).sort((left, right) => right.version - left.version);
  }

  async commitHostingAssetMutation(
    namespace: string,
    asset: StoredDeveloperApplicationHostingAsset,
    audit: DeveloperApplicationAuditEvent,
    options: { createOnly?: boolean } & PlatformTenantScope = {}
  ): Promise<void> {
    await this.registerResourceKinds(namespace, options);
    if (options.createOnly) {
      const existing = await this.getHostingAsset(namespace, asset.applicationId, asset.assetId, options);
      if (existing) throw new Error("hosting asset already exists");
    }
    const tenant = platformTenantScope(options);
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await upsertPostgresPlatformResource(client, {
        namespace,
        resourceId: developerApplicationHostingAssetResourceId(asset.applicationId, asset.assetId),
        kindId: DEVELOPER_APPLICATION_HOSTING_ASSET_RESOURCE_KIND,
        projectId: asset.projectId,
        name: asset.fileName,
        status: asset.status === "deployed" ? "active" : "draft",
        schemaVersion: 1,
        body: asset,
        metadata: {
          applicationId: asset.applicationId,
          assetId: asset.assetId,
          sha256: asset.sha256,
          version: asset.version
        },
        changedAt: asset.deployedAt ?? asset.uploadedAt,
        changedBy: asset.deployedBy ?? asset.uploadedBy,
        ...tenant
      });
      await appendPostgresEvent(client, { namespace, area: "developer-applications", ...audit, ...tenant });
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async listBindings(
    namespace: string,
    applicationId: string,
    limit: number,
    tenant: PlatformTenantScope = {}
  ): Promise<DeveloperApplicationBindingRecord[]> {
    const page = await this.resources.listResources<DeveloperApplicationBindingRecord>({
      namespace,
      kindId: DEVELOPER_APPLICATION_BINDING_RESOURCE_KIND,
      bodyContains: { applicationId },
      limit,
      ...tenant
    });
    return page.resources.map((resource) => resource.body);
  }

  async getBinding(
    namespace: string,
    applicationId: string,
    bindingId: string,
    tenant: PlatformTenantScope = {}
  ): Promise<DeveloperApplicationBindingRecord | null> {
    const resource = await this.resources.getResource<DeveloperApplicationBindingRecord>(
      namespace,
      developerApplicationBindingResourceId(applicationId, bindingId),
      tenant
    );
    return resource?.kindId === DEVELOPER_APPLICATION_BINDING_RESOURCE_KIND ? resource.body : null;
  }

  async listAllBindings(
    namespace: string,
    applicationId: string,
    tenant: PlatformTenantScope = {}
  ): Promise<DeveloperApplicationBindingRecord[]> {
    return this.listAllResourcesForApplication(
      namespace,
      DEVELOPER_APPLICATION_BINDING_RESOURCE_KIND,
      applicationId,
      tenant
    );
  }

  async saveBinding(
    namespace: string,
    binding: DeveloperApplicationBindingRecord,
    tenant: PlatformTenantScope = {}
  ): Promise<void> {
    await this.registerResourceKinds(namespace, tenant);
    const bindingResourceId = developerApplicationBindingResourceId(binding.applicationId, binding.bindingId);
    await this.resources.upsertResource({
      namespace,
      resourceId: bindingResourceId,
      kindId: DEVELOPER_APPLICATION_BINDING_RESOURCE_KIND,
      projectId: binding.projectId,
      name: `${binding.kind}: ${binding.targetResourceName}`,
      status: binding.status === "active" ? "active" : "archived",
      schemaVersion: 1,
      body: binding,
      metadata: {
        applicationId: binding.applicationId,
        bindingKind: binding.kind,
        targetResourceId: binding.targetResourceId,
        targetResourceType: binding.targetResourceType
      },
      changedAt: binding.updatedAt,
      changedBy: binding.updatedBy,
      ...tenant
    });
    if (binding.status === "active") {
      await this.resources.upsertRelation({
        namespace,
        relationId: developerApplicationBindingRelationId(binding.applicationId, binding.bindingId),
        relationKind: DEVELOPER_APPLICATION_BINDING_RELATION_KIND,
        sourceResourceId: developerApplicationResourceId(binding.applicationId),
        targetResourceId: bindingResourceId,
        metadata: {
          bindingKind: binding.kind,
          targetProjectResourceId: binding.targetResourceId,
          targetResourceType: binding.targetResourceType
        },
        createdAt: binding.createdAt,
        createdBy: binding.createdBy,
        ...tenant
      });
    }
  }

  async commitBindingMutation(
    namespace: string,
    binding: DeveloperApplicationBindingRecord,
    audit: DeveloperApplicationAuditEvent,
    tenantScope: PlatformTenantScope = {}
  ): Promise<void> {
    await this.registerResourceKinds(namespace, tenantScope);
    const tenant = platformTenantScope(tenantScope);
    const bindingResourceId = developerApplicationBindingResourceId(binding.applicationId, binding.bindingId);
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await upsertPostgresPlatformResource(client, {
        namespace,
        resourceId: bindingResourceId,
        kindId: DEVELOPER_APPLICATION_BINDING_RESOURCE_KIND,
        projectId: binding.projectId,
        name: `${binding.kind}: ${binding.targetResourceName}`,
        status: binding.status === "active" ? "active" : "archived",
        schemaVersion: 1,
        body: binding,
        metadata: {
          applicationId: binding.applicationId,
          bindingKind: binding.kind,
          targetResourceId: binding.targetResourceId,
          targetResourceType: binding.targetResourceType
        },
        changedAt: binding.updatedAt,
        changedBy: binding.updatedBy,
        ...tenant
      });
      if (binding.status === "active") {
        await upsertPostgresPlatformResourceRelation(client, {
          namespace,
          relationId: developerApplicationBindingRelationId(binding.applicationId, binding.bindingId),
          relationKind: DEVELOPER_APPLICATION_BINDING_RELATION_KIND,
          sourceResourceId: developerApplicationResourceId(binding.applicationId),
          targetResourceId: bindingResourceId,
          metadata: {
            bindingKind: binding.kind,
            targetProjectResourceId: binding.targetResourceId,
            targetResourceType: binding.targetResourceType
          },
          createdAt: binding.createdAt,
          createdBy: binding.createdBy,
          ...tenant
        });
      }
      await appendPostgresEvent(client, { namespace, area: "developer-applications", ...audit, ...tenant });
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async removeBinding(
    namespace: string,
    applicationId: string,
    bindingId: string,
    actor: string,
    changedAt: string,
    tenant: PlatformTenantScope = {}
  ): Promise<DeveloperApplicationBindingRecord | null> {
    const resourceId = developerApplicationBindingResourceId(applicationId, bindingId);
    const resource = await this.resources.getResource<DeveloperApplicationBindingRecord>(namespace, resourceId, tenant);
    if (resource?.kindId !== DEVELOPER_APPLICATION_BINDING_RESOURCE_KIND) return null;
    const removed: DeveloperApplicationBindingRecord = {
      ...resource.body,
      status: "removed",
      updatedAt: changedAt,
      updatedBy: actor,
      removedAt: changedAt,
      removedBy: actor
    };
    await this.saveBinding(namespace, removed, tenant);
    await this.resources.deleteRelation(
      namespace,
      developerApplicationBindingRelationId(applicationId, bindingId),
      tenant
    );
    return removed;
  }

  async commitBindingRemoval(
    namespace: string,
    applicationId: string,
    bindingId: string,
    actor: string,
    changedAt: string,
    audit: DeveloperApplicationAuditEvent,
    tenantScope: PlatformTenantScope = {}
  ): Promise<DeveloperApplicationBindingRecord | null> {
    const resourceId = developerApplicationBindingResourceId(applicationId, bindingId);
    const resource = await this.resources.getResource<DeveloperApplicationBindingRecord>(namespace, resourceId, tenantScope);
    if (resource?.kindId !== DEVELOPER_APPLICATION_BINDING_RESOURCE_KIND) return null;
    await this.registerResourceKinds(namespace, tenantScope);
    const tenant = platformTenantScope(tenantScope);
    const removed: DeveloperApplicationBindingRecord = {
      ...resource.body,
      status: "removed",
      updatedAt: changedAt,
      updatedBy: actor,
      removedAt: changedAt,
      removedBy: actor
    };
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await upsertPostgresPlatformResource(client, {
        namespace,
        resourceId,
        kindId: DEVELOPER_APPLICATION_BINDING_RESOURCE_KIND,
        projectId: removed.projectId,
        name: `${removed.kind}: ${removed.targetResourceName}`,
        status: "archived",
        schemaVersion: 1,
        body: removed,
        metadata: {
          applicationId: removed.applicationId,
          bindingKind: removed.kind,
          targetResourceId: removed.targetResourceId,
          targetResourceType: removed.targetResourceType
        },
        changedAt,
        changedBy: actor,
        ...tenant
      });
      await client.query(
        `delete from platform_resource_relations
         where organization_id = $1 and space_id = $2 and namespace = $3 and relation_id = $4`,
        [
          tenant.organizationId,
          tenant.spaceId,
          namespace,
          developerApplicationBindingRelationId(applicationId, bindingId)
        ]
      );
      await appendPostgresEvent(client, { namespace, area: "developer-applications", ...audit, ...tenant });
      await client.query("commit");
      return removed;
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async commitArchive(
    namespace: string,
    result: DeveloperApplicationArchiveCommit,
    audit: DeveloperApplicationAuditEvent,
    tenantScope: PlatformTenantScope = {}
  ): Promise<void> {
    await this.registerResourceKinds(namespace, tenantScope);
    const tenant = platformTenantScope(tenantScope);
    const resources: PlatformResourceUpsert<unknown>[] = [
      {
        namespace,
        resourceId: developerApplicationResourceId(result.application.applicationId),
        kindId: DEVELOPER_APPLICATION_RESOURCE_KIND,
        projectId: result.application.projectId,
        name: result.application.displayName,
        status: "archived",
        schemaVersion: 1,
        body: result.application,
        metadata: { applicationId: result.application.applicationId, slug: result.application.slug },
        changedAt: result.application.updatedAt,
        changedBy: result.application.updatedBy,
        ...tenant
      },
      ...result.authorizationClients.map((client): PlatformResourceUpsert<unknown> => ({
        namespace,
        resourceId: developerApplicationAuthorizationClientResourceId(client.applicationId, client.clientId),
        kindId: DEVELOPER_APPLICATION_AUTHORIZATION_CLIENT_RESOURCE_KIND,
        projectId: client.projectId,
        name: client.displayName,
        status: "archived",
        schemaVersion: 1,
        body: client,
        metadata: {
          applicationId: client.applicationId,
          authorizationMode: client.authorizationMode,
          clientId: client.clientId,
          credentialVersion: client.credentialVersion,
          principalId: client.principalId
        },
        changedAt: client.updatedAt,
        changedBy: client.updatedBy,
        ...tenant
      })),
      ...result.longLivedTokens.map((token): PlatformResourceUpsert<unknown> => ({
        namespace,
        resourceId: developerApplicationLongLivedTokenResourceId(token.applicationId, token.tokenId),
        kindId: DEVELOPER_APPLICATION_LONG_LIVED_TOKEN_RESOURCE_KIND,
        projectId: token.projectId,
        name: token.displayName,
        status: "archived",
        schemaVersion: 1,
        body: token,
        metadata: { applicationId: token.applicationId, semver: token.semver, tokenId: token.tokenId },
        changedAt: token.revokedAt ?? result.application.updatedAt,
        changedBy: token.revokedBy ?? result.application.updatedBy,
        ...tenant
      })),
      ...result.bindings.map((binding): PlatformResourceUpsert<unknown> => ({
        namespace,
        resourceId: developerApplicationBindingResourceId(binding.applicationId, binding.bindingId),
        kindId: DEVELOPER_APPLICATION_BINDING_RESOURCE_KIND,
        projectId: binding.projectId,
        name: `${binding.kind}: ${binding.targetResourceName}`,
        status: "archived",
        schemaVersion: 1,
        body: binding,
        metadata: {
          applicationId: binding.applicationId,
          bindingId: binding.bindingId,
          bindingKind: binding.kind,
          targetResourceId: binding.targetResourceId,
          targetResourceType: binding.targetResourceType
        },
        changedAt: binding.updatedAt,
        changedBy: binding.updatedBy,
        ...tenant
      }))
    ];
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
      await upsertPostgresPlatformResources(client, resources);
      if (result.bindings.length) {
        await client.query(
          `delete from platform_resource_relations
           where organization_id = $1 and space_id = $2 and namespace = $3
             and relation_id = any($4::text[])`,
          [
            tenant.organizationId,
            tenant.spaceId,
            namespace,
            result.bindings.map((binding) => developerApplicationBindingRelationId(binding.applicationId, binding.bindingId))
          ]
        );
      }
      await appendPostgresEvent(client, {
        namespace,
        area: "developer-applications",
        ...audit,
        ...tenant
      });
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      await client.query("rollback");
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  private async listAllResourcesForApplication<T>(
    namespace: string,
    kindId: string,
    applicationId: string,
    tenant: PlatformTenantScope
  ): Promise<T[]> {
    const records: T[] = [];
    const seenCursors = new Set<string>();
    let cursor: PlatformResourceCursor | undefined;
    do {
      const page = await this.resources.listResources<T>({
        namespace,
        kindId,
        bodyContains: { applicationId },
        limit: 500,
        ...(cursor ? { cursor } : {}),
        ...tenant
      });
      records.push(...page.resources.map((resource) => resource.body));
      const nextCursor = page.nextCursor;
      if (!nextCursor) {
        cursor = undefined;
      } else {
        const cursorKey = `${nextCursor.updatedAt}\0${nextCursor.resourceId}`;
        if (seenCursors.has(cursorKey)) throw new Error("Developer application resource pagination cursor did not advance");
        seenCursors.add(cursorKey);
        cursor = nextCursor;
      }
    } while (cursor);
    return records;
  }

  private async registerResourceKinds(namespace: string, tenant: PlatformTenantScope): Promise<void> {
    await this.resources.registerKind({
      namespace,
      kindId: DEVELOPER_APPLICATION_HOSTING_ASSET_RESOURCE_KIND,
      displayName: "Developer application hosting asset",
      description: "Validated static website archive uploaded for preview or production deployment",
      scope: "project",
      lifecycle: "versioned",
      currentSchemaVersion: 1,
      ...tenant
    });
    await this.resources.registerKind({
      namespace,
      kindId: DEVELOPER_APPLICATION_LONG_LIVED_TOKEN_RESOURCE_KIND,
      displayName: "Developer application long-lived token",
      description: "Revocable application-context credential bound to an immutable OSDK manifest",
      scope: "project",
      lifecycle: "versioned",
      currentSchemaVersion: 1,
      ...tenant
    });
    await this.resources.registerKind({
      namespace,
      kindId: DEVELOPER_APPLICATION_AUTHORIZATION_CLIENT_RESOURCE_KIND,
      displayName: "Application authorization client",
      description: "Application-bound public or confidential authorization client",
      scope: "project",
      lifecycle: "versioned",
      currentSchemaVersion: 1,
      ...tenant
    });
    await this.resources.registerKind({
      namespace,
      kindId: DEVELOPER_APPLICATION_BINDING_RESOURCE_KIND,
      displayName: "Developer application binding",
      description: "Governed association from a developer application to a project resource",
      scope: "project",
      lifecycle: "versioned",
      currentSchemaVersion: 1,
      ...tenant
    });
    await this.resources.registerKind({
      namespace,
      kindId: DEVELOPER_APPLICATION_RESOURCE_KIND,
      displayName: "Developer application",
      description: "Application resource selection and OSDK control plane",
      scope: "project",
      lifecycle: "versioned",
      currentSchemaVersion: 1,
      ...tenant
    });
    await this.resources.registerKind({
      namespace,
      kindId: OSDK_VERSION_RESOURCE_KIND,
      displayName: "OSDK version",
      description: "Immutable application-specific OSDK version",
      scope: "project",
      lifecycle: "append_only",
      currentSchemaVersion: 1,
      ...tenant
    });
    await this.resources.registerKind({
      namespace,
      kindId: OSDK_VERSION_STATUS_RESOURCE_KIND,
      displayName: "OSDK version lifecycle",
      description: "Versioned deprecation and revocation state for an immutable OSDK package",
      scope: "project",
      lifecycle: "versioned",
      currentSchemaVersion: 1,
      ...tenant
    });
  }
}
