import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import type { PipelineVersionControlState } from "../../packages/shared/src/pipeline.js";
import type { PlatformProjectResourceRecord } from "../../apps/api/src/platform/projects/platform_project_contract.js";
import { PostgresPlatformPersistenceService } from "../../apps/api/src/core/persistence/postgres/platform_persistence_postgres.js";
import { queryPostgresTenant } from "../../apps/api/src/core/persistence/postgres/platform_persistence_postgres_tenant.js";
import {
  PIPELINE_VERSION_CONTROL_METADATA_KEY,
  PIPELINE_VERSION_CONTROL_REFERENCE_METADATA_KEY,
  pipelineVersionControlReference,
  versionControlStateFromMetadata
} from "../../apps/api/src/pipeline/versioning/version_control.js";
import {
  pipelineVersionControlStateReplaceOperation,
  pipelineVersionControlStorageProjection
} from "../../apps/api/src/pipeline/versioning/version_control_persistence.js";

const DEFAULT_ORGANIZATION_ID = "platform";
const DEFAULT_SPACE_ID = "platform-default";
const DEFAULT_NAMESPACE = "foundry-platform";
const DEFAULT_BATCH_SIZE = 100;
const DEFAULT_MAX_RESOURCES = 10_000;
const ACTOR = "pipeline-version-control-migrator";

export interface PipelineVersionControlMigrationOptions {
  execute: boolean;
  organizationId: string;
  spaceId: string;
  namespace: string;
  batchSize: number;
  maxResources: number;
}

interface PipelineResourceRow {
  kernel_resource_id: string;
  revision: string | number;
  body: PlatformProjectResourceRecord;
  updated_at: Date | string;
}

interface MigrationCandidate {
  kernelResourceId: string;
  kernelRevision: number;
  resource: PlatformProjectResourceRecord;
  state: PipelineVersionControlState;
  summary: ReturnType<typeof migrationProjection>;
}

export function parsePipelineVersionControlMigrationArgs(
  args: string[]
): PipelineVersionControlMigrationOptions {
  const value = (name: string, fallback: string): string => {
    const index = args.indexOf(name);
    const candidate = index >= 0 ? args[index + 1] : undefined;
    return candidate?.trim() || fallback;
  };
  const integer = (name: string, fallback: number, minimum: number, maximum: number): number => {
    const parsed = Number(value(name, String(fallback)));
    if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
      throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
    }
    return parsed;
  };
  return {
    execute: args.includes("--yes"),
    organizationId: value("--organization-id", DEFAULT_ORGANIZATION_ID),
    spaceId: value("--space-id", DEFAULT_SPACE_ID),
    namespace: value("--namespace", DEFAULT_NAMESPACE),
    batchSize: integer("--batch-size", DEFAULT_BATCH_SIZE, 1, 500),
    maxResources: integer("--max-resources", DEFAULT_MAX_RESOURCES, 1, 100_000)
  };
}

export function migrationProjection(state: PipelineVersionControlState) {
  const projection = pipelineVersionControlStorageProjection(state);
  return {
    revisionCount: projection.revisions.length,
    branchCount: projection.branches.length,
    proposalCount: projection.proposals.length,
    uniqueWorkspaceCount: projection.workspaces.length,
    uniqueWorkspaceBytes: projection.totalUniqueWorkspaceBytes,
    embeddedStateBytes: Buffer.byteLength(JSON.stringify(state), "utf8")
  };
}

async function listCandidates(
  persistence: PostgresPlatformPersistenceService,
  options: PipelineVersionControlMigrationOptions
): Promise<MigrationCandidate[]> {
  const tenant = { organizationId: options.organizationId, spaceId: options.spaceId };
  const pool = persistence.postgresPoolForInternalAdapters();
  const candidates: MigrationCandidate[] = [];
  let cursor = "";
  for (;;) {
    const result = await queryPostgresTenant<PipelineResourceRow>(
      pool,
      tenant,
      `select resource_id as kernel_resource_id, revision, body, updated_at
         from platform_resources
        where organization_id = $1 and space_id = $2 and namespace = $3
          and kind_id = 'platform.project-resource'
          and body->>'resourceType' = 'data-pipeline'
          and body->'metadata' ? $4
          and resource_id > $5
        order by resource_id asc
        limit $6`,
      [
        options.organizationId,
        options.spaceId,
        options.namespace,
        PIPELINE_VERSION_CONTROL_METADATA_KEY,
        cursor,
        options.batchSize
      ]
    );
    if (!result.rows.length) break;
    for (const row of result.rows) {
      if (candidates.length >= options.maxResources) {
        throw new Error(`pipeline version-control migration exceeds --max-resources ${options.maxResources}`);
      }
      const resource = row.body;
      if (!resource?.projectId || !resource.resourceId || resource.resourceType !== "data-pipeline") {
        throw new Error(`invalid data-pipeline resource body for ${row.kernel_resource_id}`);
      }
      const expectedKernelId = `project-resource/${resource.projectId}/${resource.resourceId}`;
      if (expectedKernelId !== row.kernel_resource_id) {
        throw new Error(`pipeline resource kernel identity mismatch for ${row.kernel_resource_id}`);
      }
      const state = versionControlStateFromMetadata(resource);
      if (!state) throw new Error(`invalid embedded pipeline version-control state for ${row.kernel_resource_id}`);
      const existing = await persistence.pipelineVersionControl.getState(
        options.namespace,
        resource.projectId,
        resource.resourceId,
        tenant
      );
      if (existing) {
        throw new Error(
          `pipeline resource ${row.kernel_resource_id} has both embedded and normalized version-control state`
        );
      }
      const kernelRevision = Number(row.revision);
      if (!Number.isSafeInteger(kernelRevision) || kernelRevision < 1) {
        throw new Error(`invalid Resource Kernel revision for ${row.kernel_resource_id}`);
      }
      const databaseUpdatedAt = iso(row.updated_at);
      if (resource.updatedAt !== databaseUpdatedAt) {
        throw new Error(`pipeline resource updatedAt mismatch for ${row.kernel_resource_id}`);
      }
      candidates.push({
        kernelResourceId: row.kernel_resource_id,
        kernelRevision,
        resource,
        state,
        summary: migrationProjection(state)
      });
    }
    cursor = result.rows.at(-1)!.kernel_resource_id;
    if (result.rows.length < options.batchSize) break;
  }
  return candidates;
}

async function migrateCandidate(
  persistence: PostgresPlatformPersistenceService,
  candidate: MigrationCandidate,
  options: PipelineVersionControlMigrationOptions
) {
  const tenant = { organizationId: options.organizationId, spaceId: options.spaceId };
  const migratedAt = new Date().toISOString();
  const metadata: Record<string, unknown> = { ...(candidate.resource.metadata ?? {}) };
  delete metadata[PIPELINE_VERSION_CONTROL_METADATA_KEY];
  metadata[PIPELINE_VERSION_CONTROL_REFERENCE_METADATA_KEY] = pipelineVersionControlReference(
    candidate.state,
    1,
    migratedAt,
    ACTOR
  );
  const resource: PlatformProjectResourceRecord = {
    ...candidate.resource,
    metadata,
    updatedAt: migratedAt,
    updatedBy: ACTOR
  };
  await persistence.writeBatch([
    {
      kind: "project-resource.upsert",
      ...tenant,
      namespace: options.namespace,
      expectedUpdatedAt: candidate.resource.updatedAt,
      resource
    },
    pipelineVersionControlStateReplaceOperation({
      ...tenant,
      namespace: options.namespace,
      projectId: resource.projectId,
      resourceId: resource.resourceId,
      expectedStateRevision: 0,
      state: candidate.state,
      updatedAt: migratedAt,
      updatedBy: ACTOR
    })
  ]);

  const [stored, current] = await Promise.all([
    persistence.pipelineVersionControl.getState(
      options.namespace,
      resource.projectId,
      resource.resourceId,
      tenant
    ),
    persistence.projectResources.getResource(
      options.namespace,
      resource.projectId,
      resource.resourceId,
      tenant
    )
  ]);
  if (!stored || stored.stateRevision !== 1) {
    throw new Error(`normalized pipeline state verification failed for ${candidate.kernelResourceId}`);
  }
  const storedProjection = migrationProjection(stored.state);
  if (JSON.stringify(storedProjection) !== JSON.stringify(candidate.summary)) {
    throw new Error(`normalized pipeline state differs after migration for ${candidate.kernelResourceId}`);
  }
  const currentMetadata = current?.metadata as Record<string, unknown> | undefined;
  if (!current || currentMetadata?.[PIPELINE_VERSION_CONTROL_METADATA_KEY] !== undefined) {
    throw new Error(`embedded pipeline state remains after migration for ${candidate.kernelResourceId}`);
  }
  const reference = currentMetadata?.[PIPELINE_VERSION_CONTROL_REFERENCE_METADATA_KEY] as
    | { stateRevision?: unknown }
    | undefined;
  if (reference?.stateRevision !== 1) {
    throw new Error(`pipeline state reference verification failed for ${candidate.kernelResourceId}`);
  }
  return {
    kernelResourceId: candidate.kernelResourceId,
    previousKernelRevision: candidate.kernelRevision,
    currentKernelRevision: candidate.kernelRevision + 1,
    stateRevision: stored.stateRevision,
    migratedAt
  };
}

function planOutput(candidates: MigrationCandidate[], options: PipelineVersionControlMigrationOptions) {
  const totals = candidates.reduce((result, candidate) => ({
    revisions: result.revisions + candidate.summary.revisionCount,
    branches: result.branches + candidate.summary.branchCount,
    proposals: result.proposals + candidate.summary.proposalCount,
    uniqueWorkspaces: result.uniqueWorkspaces + candidate.summary.uniqueWorkspaceCount,
    uniqueWorkspaceBytes: result.uniqueWorkspaceBytes + candidate.summary.uniqueWorkspaceBytes,
    embeddedStateBytes: result.embeddedStateBytes + candidate.summary.embeddedStateBytes
  }), {
    revisions: 0,
    branches: 0,
    proposals: 0,
    uniqueWorkspaces: 0,
    uniqueWorkspaceBytes: 0,
    embeddedStateBytes: 0
  });
  return {
    kind: "pipeline_version_control_migration_plan",
    mode: options.execute ? "execute" : "dry-run",
    tenant: { organizationId: options.organizationId, spaceId: options.spaceId },
    namespace: options.namespace,
    resourceCount: candidates.length,
    totals,
    resources: candidates.map((candidate) => ({
      kernelResourceId: candidate.kernelResourceId,
      projectId: candidate.resource.projectId,
      resourceId: candidate.resource.resourceId,
      resourceName: candidate.resource.name,
      kernelRevision: candidate.kernelRevision,
      ...candidate.summary
    })),
    guarantees: {
      deletesPlatformResourceVersions: false,
      deletesPipelineRevisions: false,
      atomicPerResource: true,
      optimisticResourceHeadCheck: true,
      defaultModeWrites: false
    }
  };
}

async function loadDotEnv(path: string) {
  try {
    const raw = await readFile(path, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      if (process.env[key]) continue;
      process.env[key] = trimmed.slice(index + 1).trim();
    }
  } catch {
    // Runtime environments can inject database configuration without a local .env file.
  }
}

function repoRoot(start: string): string {
  let current = start;
  for (;;) {
    if (existsSync(join(current, "package.json")) && existsSync(join(current, "apps", "api"))) return current;
    const parent = dirname(current);
    if (parent === current) throw new Error("Could not resolve repository root");
    current = parent;
  }
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function help() {
  console.log([
    "Pipeline version-control state migrator (dry-run by default)",
    "",
    "Usage:",
    "  npm run db:pipeline-version-control:migrate",
    "  npm run db:pipeline-version-control:migrate -- --yes",
    "",
    "Options: --organization-id, --space-id, --namespace, --batch-size, --max-resources",
    "",
    "The tool never deletes platform_resource_versions or Pipeline revisions. With --yes it migrates",
    "each current data-pipeline resource atomically using an updatedAt CAS and verifies the result."
  ].join("\n"));
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return help();
  const options = parsePipelineVersionControlMigrationArgs(args);
  const root = repoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));
  const connectionString = process.env.FOUNDRY_MIGRATION_DATABASE_URL
    || process.env.FOUNDRY_DATABASE_URL
    || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("FOUNDRY_MIGRATION_DATABASE_URL, FOUNDRY_DATABASE_URL, or DATABASE_URL is required");
  }
  const persistence = new PostgresPlatformPersistenceService(root, connectionString);
  try {
    await persistence.ready();
    const candidates = await listCandidates(persistence, options);
    console.log(JSON.stringify(planOutput(candidates, options), null, 2));
    if (!options.execute) return;
    const migrated = [];
    for (const candidate of candidates) migrated.push(await migrateCandidate(persistence, candidate, options));
    console.log(JSON.stringify({
      kind: "pipeline_version_control_migration_result",
      status: "migrated",
      resourceCount: migrated.length,
      migrated
    }, null, 2));
  } finally {
    await persistence.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
