import pg from "pg";
import type {
  PlatformApplicationWorkbenchPage,
  PlatformApplicationWorkbenchPageOptions,
  PlatformApplicationWorkbenchListOptions,
  PlatformApplicationWorkbenchPersistence,
  PlatformApplicationWorkbenchUpsertOperation
} from "../../../../platform/applications/workbench/platform_application_workbench_persistence.js";
import type { PlatformApplicationWorkbenchRecord } from "#shared/applications";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { mappedPostgresValues } from "../platform_persistence_postgres_jsonb_batches.js";
import type { PlatformResourceStatus } from "../../../../platform/resources/platform_resource_kernel.js";
import {
  PostgresPlatformResourceKernelPersistence,
  registerPostgresPlatformResourceKind,
  upsertPostgresPlatformResource,
  upsertPostgresPlatformResources
} from "./platform_persistence_postgres_resource_kernel.js";

export const APPLICATION_WORKBENCH_RESOURCE_KIND = "platform.application-workbench.app";

export function applicationWorkbenchResourceId(applicationId: string): string {
  return `application-workbench/${applicationId}`;
}

async function registerApplicationWorkbenchResourceKind(
  client: pg.PoolClient,
  operation: PlatformApplicationWorkbenchUpsertOperation
): Promise<void> {
  await registerPostgresPlatformResourceKind(client, {
    ...operation,
    kindId: APPLICATION_WORKBENCH_RESOURCE_KIND,
    displayName: "Application Workbench app",
    description: "Versioned project-scoped application definition created in Application Workbench.",
    scope: "project",
    lifecycle: "versioned",
    currentSchemaVersion: 1,
    jsonSchema: {
      type: "object",
      required: [
        "applicationId", "title", "description", "projectId", "status", "icon", "template",
        "routePath", "previewUrl", "createdAt", "createdBy", "updatedAt", "updatedBy",
        "draftVersion", "version", "references", "bindings"
      ],
      additionalProperties: false
    },
    metadata: { owner: "application-workbench" },
    updatedAt: operation.record.updatedAt
  });
}

function applicationWorkbenchResourceStatus(status: string): PlatformResourceStatus {
  if (status === "draft") return "draft";
  if (status === "archived") return "archived";
  if (status === "published") return "active";
  throw new Error(`invalid Application Workbench status: ${status}`);
}

function applicationWorkbenchResourceInput(operation: PlatformApplicationWorkbenchUpsertOperation) {
  const record = operation.record;
  return {
    ...operation,
    resourceId: applicationWorkbenchResourceId(record.applicationId),
    kindId: APPLICATION_WORKBENCH_RESOURCE_KIND,
    projectId: record.projectId,
    name: record.title,
    status: applicationWorkbenchResourceStatus(record.status),
    schemaVersion: 1,
    body: record,
    metadata: {
      applicationStatus: record.status,
      template: record.template,
      version: record.version,
      draftVersion: record.draftVersion,
      ...(record.publishedAt ? { publishedAt: record.publishedAt } : {})
    },
    changedAt: record.updatedAt,
    changedBy: record.updatedBy,
    changeKind: record.status === "archived" ? "archived" as const : "updated" as const
  };
}

export async function upsertPostgresApplicationWorkbench(
  client: pg.PoolClient,
  operation: PlatformApplicationWorkbenchUpsertOperation
): Promise<void> {
  await registerApplicationWorkbenchResourceKind(client, operation);
  await upsertPostgresPlatformResource(client, applicationWorkbenchResourceInput(operation));
}

export async function upsertPostgresApplicationWorkbenches(
  client: pg.PoolClient,
  operations: PlatformApplicationWorkbenchUpsertOperation[]
): Promise<void> {
  for (const group of applicationWorkbenchOperationGroups(operations)) {
    const newest = group.reduce((current, operation) => (
      operation.record.updatedAt > current.record.updatedAt ? operation : current
    ));
    await registerApplicationWorkbenchResourceKind(client, newest);
    await upsertPostgresPlatformResources(client, mappedPostgresValues(group, applicationWorkbenchResourceInput));
  }
}

function applicationWorkbenchOperationGroups(
  operations: PlatformApplicationWorkbenchUpsertOperation[]
): PlatformApplicationWorkbenchUpsertOperation[][] {
  const groups = new Map<string, PlatformApplicationWorkbenchUpsertOperation[]>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    const key = `${tenant.organizationId}\u0000${tenant.spaceId}\u0000${operation.namespace}`;
    const group = groups.get(key) ?? [];
    group.push(operation);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export class PostgresPlatformApplicationWorkbenchPersistence implements PlatformApplicationWorkbenchPersistence {
  private readonly resources: PostgresPlatformResourceKernelPersistence;

  constructor(
    pool: pg.Pool,
    ready: () => Promise<void>
  ) {
    this.resources = new PostgresPlatformResourceKernelPersistence(pool, ready);
  }

  async getWorkbenchApp(
    namespace: string,
    applicationId: string,
    tenantScope: PlatformApplicationWorkbenchListOptions = {}
  ): Promise<PlatformApplicationWorkbenchRecord | null> {
    const resource = await this.resources.getResource<PlatformApplicationWorkbenchRecord>(
      namespace,
      applicationWorkbenchResourceId(applicationId),
      tenantScope
    );
    if (resource?.kindId !== APPLICATION_WORKBENCH_RESOURCE_KIND) return null;
    if (tenantScope.status && resource.body.status !== tenantScope.status) return null;
    return resource.body;
  }

  async getWorkbenchAppAt(
    namespace: string,
    applicationId: string,
    at: string,
    tenantScope: PlatformApplicationWorkbenchListOptions = {}
  ): Promise<PlatformApplicationWorkbenchRecord | null> {
    const seenCursors = new Set<number>();
    let cursor: { revision: number } | undefined;
    do {
      const page = await this.resources.listResourceVersions<PlatformApplicationWorkbenchRecord>(
        namespace,
        applicationWorkbenchResourceId(applicationId),
        { ...tenantScope, limit: 500, ...(cursor ? { cursor } : {}) }
      );
      for (const snapshot of page.versions) {
        const record = snapshot.body;
        if (
          snapshot.kindId === APPLICATION_WORKBENCH_RESOURCE_KIND &&
          record.status === "published" &&
          Boolean(record.publishedAt) &&
          Date.parse(record.publishedAt!) === Date.parse(snapshot.changedAt) &&
          Date.parse(record.publishedAt!) <= Date.parse(at)
        ) {
          return record;
        }
      }
      cursor = nextApplicationWorkbenchVersionCursor(page.nextCursor, seenCursors);
    } while (cursor);
    return null;
  }

  async listWorkbenchApps(
    namespace: string,
    limit = 100,
    options: PlatformApplicationWorkbenchListOptions = {}
  ): Promise<PlatformApplicationWorkbenchRecord[]> {
    const { status, ...tenantOptions } = options;
    const page = await this.resources.listResources<PlatformApplicationWorkbenchRecord>({
      ...tenantOptions,
      namespace,
      kindId: APPLICATION_WORKBENCH_RESOURCE_KIND,
      ...(status ? {
        status: applicationWorkbenchResourceStatus(status)
      } : {}),
      limit
    });
    return page.resources.map((resource) => resource.body);
  }

  async listWorkbenchAppsPage(
    namespace: string,
    options: PlatformApplicationWorkbenchPageOptions = {}
  ): Promise<PlatformApplicationWorkbenchPage> {
    const { status, cursor, ...tenantOptions } = options;
    const page = await this.resources.listResources<PlatformApplicationWorkbenchRecord>({
      ...tenantOptions,
      namespace,
      kindId: APPLICATION_WORKBENCH_RESOURCE_KIND,
      ...(status ? {
        status: applicationWorkbenchResourceStatus(status)
      } : {}),
      ...(cursor ? {
        cursor: {
          updatedAt: cursor.updatedAt,
          resourceId: applicationWorkbenchResourceId(cursor.applicationId)
        }
      } : {})
    });
    return {
      apps: page.resources.map((resource) => resource.body),
      ...(page.nextCursor ? {
        nextCursor: {
          updatedAt: page.nextCursor.updatedAt,
          applicationId: page.nextCursor.resourceId.slice("application-workbench/".length)
        }
      } : {})
    };
  }
}

export function nextApplicationWorkbenchVersionCursor(
  nextCursor: { revision: number } | undefined,
  seen: Set<number>
): { revision: number } | undefined {
  if (!nextCursor) return undefined;
  if (seen.has(nextCursor.revision)) {
    throw new Error("Application Workbench version pagination cursor did not advance");
  }
  seen.add(nextCursor.revision);
  return nextCursor;
}
