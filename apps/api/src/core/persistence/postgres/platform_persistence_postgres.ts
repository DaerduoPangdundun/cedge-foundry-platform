import { join } from "node:path";
import pg from "pg";
import { envValue } from "../../runtime/runtime_env.js";
import type {
  PlatformPersistenceEvent,
  PlatformPersistenceEventQuery,
  PlatformPersistenceProjectionBatch,
  PlatformPersistenceProjectionBatchClaim,
  PlatformPersistenceProjectionBatchComplete,
  PlatformPersistenceProjectionCheckpoint,
  PlatformPersistenceProjectionCheckpointKey,
  PlatformPersistenceProjectionLease,
  PlatformPersistenceProjectionLeaseClaim,
  PlatformPersistenceProjectionLeaseRelease,
  PlatformPersistenceRecord,
  PlatformPersistenceRecordKey,
  PlatformPersistenceRecordQuery,
  PlatformPersistenceStatus,
  PlatformPersistenceStoredEvent,
  PlatformPersistenceTransaction,
  PlatformPersistenceTransactionQuery,
  PlatformPersistenceValueKey,
  PlatformPersistenceValueQuery,
  PlatformPersistenceValueRecord
} from "../platform_persistence_primitives.js";
import type {
  PlatformPersistenceHealthResponse,
  PlatformPersistenceSummaryResponse
} from "../platform_persistence_summary.js";
import {
  platformPersistenceProjectionHealth,
  type PlatformPersistenceProjectionHealthQuery,
  type PlatformPersistenceProjectionHealthResponse
} from "../platform_persistence_projection_health.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../platform_persistence_service.js";
import {
  PlatformPersistenceAdvisoryLockAdmission,
  PlatformPersistenceAdvisoryLockConnectionAdmission,
  PlatformPersistenceAdvisoryLockMetrics,
  PlatformPersistenceAdvisoryLockOverloadError,
  PlatformPersistenceAdvisoryLockTimeoutError,
  platformAdvisoryLockTimeoutMs,
  type PlatformPersistenceAdvisoryLockOptions
} from "../platform_persistence_advisory_lock.js";
import { emptyPlatformPersistenceSummary } from "../platform_persistence_summary_model.js";
import { readPlatformPersistenceScaleEvidenceStatus } from "../platform_persistence_scale_evidence.js";
import {
  PostgresSchemaBaselineRunner,
  advisoryLockKey,
  type PostgresSchemaBaselineState
} from "./platform_persistence_postgres_schema_model.js";
import {
  redactConnectionString,
  writeBatchTransactionGuardStatements
} from "./platform_persistence_postgres_model.js";
import {
  appendPostgresEvent,
  appendPostgresTransaction,
  listPostgresEvents,
  listPostgresTransactions
} from "./platform_persistence_postgres_append.js";
import {
  getPostgresRecord,
  getPostgresValue,
  listPostgresRecords,
  listPostgresValues,
  setPostgresValue,
  upsertPostgresRecord
} from "./platform_persistence_postgres_core_store.js";
import {
  claimPostgresProjectionBatch,
  claimPostgresProjectionLease,
  completePostgresProjectionBatch,
  getPostgresProjectionCheckpoint,
  readPostgresPlatformPersistenceProjectionHealth,
  releasePostgresProjectionLease,
  setPostgresProjectionCheckpoint
} from "./platform_persistence_postgres_projection.js";
import { readPostgresPlatformPersistenceSummary } from "./platform_persistence_postgres_summary.js";
import {
  releasePostgresTenantClient,
  withPostgresTenantClient
} from "./platform_persistence_postgres_tenant.js";
import { applyPostgresBulkWriteBatch } from "./platform_persistence_postgres_write_batch_dispatch.js";
import { applyPostgresWriteOperation } from "./platform_persistence_postgres_write_operation_dispatch.js";
import {
  createPostgresPlatformPersistenceDomains,
  type PostgresPlatformPersistenceDomains
} from "./platform_persistence_postgres_domains.js";
import {
  platformPersistencePostgresPoolConfig,
  type PlatformPersistencePostgresPoolConfig
} from "./platform_persistence_postgres_pool_config.js";
import type { PlatformGovernedExternalTaskPersistence } from "../platform_governed_external_task_persistence.js";
import { PostgresPlatformGovernedExternalTaskPersistence } from "./domains/platform_persistence_postgres_governed_external_tasks.js";
import { attachPostgresPoolErrorBoundary } from "./platform_postgres_pool_error_boundary.js";
import {
  createPlatformActionMediaPersistence,
  type PlatformActionMediaPersistence
} from "../platform_action_media_persistence.js";
import {
  type PlatformActionAttachmentPersistence
} from "../platform_action_attachment_persistence.js";
import { PostgresPlatformActionAttachmentPersistence } from "./domains/platform_persistence_postgres_action_attachments.js";
import {
  createPlatformLogicFunctionDeploymentPersistence,
  platformLogicFunctionDeploymentRecordId,
  type PlatformLogicFunctionDeploymentPersistence
} from "../platform_logic_function_deployment_persistence.js";
import { PostgresMarketplaceConnectedHubPersistence } from "./domains/platform_persistence_postgres_marketplace_connected_hubs.js";
import type {
  PlatformMarketplaceConnectedHubPersistence
} from "../../../marketplace/hubs/marketplace_connected_hub_persistence.js";
import { PostgresMarketplaceInstallationDraftPersistence } from "./domains/platform_persistence_postgres_marketplace_installation_drafts.js";
import type { PlatformMobilePersistence } from "../platform_mobile_persistence.js";
import { PostgresPlatformMobilePersistence } from "./domains/platform_persistence_postgres_mobile.js";

const { Pool } = pg;

export function platformDatabaseUrl(): string | undefined {
  return envValue("FOUNDRY_DATABASE_URL", "DATABASE_URL");
}

export function requireConfiguredPlatformPersistence(appRoot: string): PlatformPersistenceService {
  const connectionString = platformDatabaseUrl();
  if (!connectionString) {
    throw new Error("PostgreSQL persistence is required. Set FOUNDRY_DATABASE_URL or DATABASE_URL before starting Foundry core services.");
  }
  return new PostgresPlatformPersistenceService(appRoot, connectionString);
}

export class PostgresPlatformPersistenceService implements PlatformPersistenceService, PostgresPlatformPersistenceDomains {
  declare readonly executions: PostgresPlatformPersistenceDomains["executions"];
  declare readonly ontologyManager: PostgresPlatformPersistenceDomains["ontologyManager"];
  readonly actionAttachments: PlatformActionAttachmentPersistence;
  readonly logicFunctionDeployments: PlatformLogicFunctionDeploymentPersistence;
  readonly actionMedia: PlatformActionMediaPersistence;
  readonly governedExternalTasks: PlatformGovernedExternalTaskPersistence;
  readonly mobile: PlatformMobilePersistence;
  declare readonly datasetKernelProjectionHeads: PostgresPlatformPersistenceDomains["datasetKernelProjectionHeads"];
  declare readonly pipelineEventReplayGovernance: PostgresPlatformPersistenceDomains["pipelineEventReplayGovernance"];
  declare readonly pipelineVersionControl: PostgresPlatformPersistenceDomains["pipelineVersionControl"];
  declare readonly assetGraph: PostgresPlatformPersistenceDomains["assetGraph"];
  declare readonly aipControl: PostgresPlatformPersistenceDomains["aipControl"];
  declare readonly mapControl: PostgresPlatformPersistenceDomains["mapControl"];
  declare readonly code: PostgresPlatformPersistenceDomains["code"];
  declare readonly connectorAgents: PostgresPlatformPersistenceDomains["connectorAgents"];
  declare readonly workflowLineage: PostgresPlatformPersistenceDomains["workflowLineage"];
  declare readonly ontologyDefinitions: PostgresPlatformPersistenceDomains["ontologyDefinitions"];
  declare readonly ontologyGeneratedJoinEdges: PostgresPlatformPersistenceDomains["ontologyGeneratedJoinEdges"];
  declare readonly objectIndex: PostgresPlatformPersistenceDomains["objectIndex"];
  declare readonly foundryConfig: PostgresPlatformPersistenceDomains["foundryConfig"];
  declare readonly marketplaceCatalog: PostgresPlatformPersistenceDomains["marketplaceCatalog"];
  readonly marketplaceConnectedHubs: PlatformMarketplaceConnectedHubPersistence;
  readonly marketplaceInstallationDrafts: import("../platform_marketplace_installation_draft_persistence.js").PlatformMarketplaceInstallationDraftPersistence;
  declare readonly agents: PostgresPlatformPersistenceDomains["agents"];
  declare readonly logicDrafts: PostgresPlatformPersistenceDomains["logicDrafts"];
  declare readonly modelResourceRegistry: PostgresPlatformPersistenceDomains["modelResourceRegistry"];
  declare readonly dataConnectionAudit: PostgresPlatformPersistenceDomains["dataConnectionAudit"];
  declare readonly dataConnectionMirrorGenerations: PostgresPlatformPersistenceDomains["dataConnectionMirrorGenerations"];
  declare readonly dataConnectionMirrorDataset: PostgresPlatformPersistenceDomains["dataConnectionMirrorDataset"];
  declare readonly dataConnectionStream: PostgresPlatformPersistenceDomains["dataConnectionStream"];
  declare readonly coreAudit: PostgresPlatformPersistenceDomains["coreAudit"];
  declare readonly memory: PostgresPlatformPersistenceDomains["memory"];
  declare readonly materializations: PostgresPlatformPersistenceDomains["materializations"];
  declare readonly scenarioRuns: PostgresPlatformPersistenceDomains["scenarioRuns"];
  declare readonly sqlStudio: PostgresPlatformPersistenceDomains["sqlStudio"];
  declare readonly applicationWorkbench: PostgresPlatformPersistenceDomains["applicationWorkbench"];
  declare readonly developerApplications: PostgresPlatformPersistenceDomains["developerApplications"];
  declare readonly modelStudio: PostgresPlatformPersistenceDomains["modelStudio"];
  declare readonly secrets: PostgresPlatformPersistenceDomains["secrets"];
  declare readonly experience: PostgresPlatformPersistenceDomains["experience"];
  declare readonly projectResources: PostgresPlatformPersistenceDomains["projectResources"];
  declare readonly projectResourceFiles: PostgresPlatformPersistenceDomains["projectResourceFiles"];
  declare readonly writeProposals: PostgresPlatformPersistenceDomains["writeProposals"];
  declare readonly subscriptions: PostgresPlatformPersistenceDomains["subscriptions"];
  declare readonly resourceManagement: PostgresPlatformPersistenceDomains["resourceManagement"];
  declare readonly globalSearch: PostgresPlatformPersistenceDomains["globalSearch"];
  declare readonly notepadAiAudit: PostgresPlatformPersistenceDomains["notepadAiAudit"];
  declare readonly notepadAiJobs: PostgresPlatformPersistenceDomains["notepadAiJobs"];
  declare readonly notepadAiSessions: PostgresPlatformPersistenceDomains["notepadAiSessions"];
  private readonly pool: pg.Pool;
  private readonly details: Pick<PlatformPersistenceStatus, "database" | "host" | "user">;
  private state: PlatformPersistenceStatus["state"] = "initializing";
  private error: string | undefined;
  private readonly readyPromise: Promise<void>;
  private readonly advisoryLockMetrics = new PlatformPersistenceAdvisoryLockMetrics();
  private readonly advisoryLockAdmission = new PlatformPersistenceAdvisoryLockAdmission();
  private readonly advisoryLockConnectionAdmission: PlatformPersistenceAdvisoryLockConnectionAdmission;
  private readonly poolConfig: PlatformPersistencePostgresPoolConfig;
  private schemaBaselineState: PostgresSchemaBaselineState | undefined;

  constructor(
    private readonly appRoot: string,
    connectionString: string,
    poolConfig: PlatformPersistencePostgresPoolConfig = platformPersistencePostgresPoolConfig()
  ) {
    this.details = redactConnectionString(connectionString);
    this.poolConfig = poolConfig;
    this.pool = new Pool({
      connectionString,
      max: poolConfig.max,
      statement_timeout: poolConfig.statementTimeoutMs,
      connectionTimeoutMillis: poolConfig.connectionTimeoutMs,
      idleTimeoutMillis: 30000 // 30 seconds
    });
    attachPostgresPoolErrorBoundary({
      pool: this.pool,
      label: "platform-persistence-postgres",
      onError: (message) => {
        this.state = "error";
        this.error = message;
      }
    });
    this.advisoryLockConnectionAdmission = new PlatformPersistenceAdvisoryLockConnectionAdmission(
      poolConfig.lockConnectionSlotCapacity,
      undefined,
      poolConfig.lockReservedConnections
    );
    Object.assign(this, createPostgresPlatformPersistenceDomains(this.pool, () => this.ready()));
    this.actionAttachments = new PostgresPlatformActionAttachmentPersistence(this.pool, () => this.ready());
    this.logicFunctionDeployments = createPlatformLogicFunctionDeploymentPersistence(
      this,
      platformLogicFunctionDeploymentRecordId
    );
    this.actionMedia = createPlatformActionMediaPersistence(this);
    this.marketplaceConnectedHubs = new PostgresMarketplaceConnectedHubPersistence(this.pool, () => this.ready());
    this.marketplaceInstallationDrafts = new PostgresMarketplaceInstallationDraftPersistence(this.pool, () => this.ready());
    this.governedExternalTasks = new PostgresPlatformGovernedExternalTaskPersistence(
      this.pool,
      () => this.ready(),
      (key, task) => this.withAdvisoryLock(key, task)
    );
    this.mobile = new PostgresPlatformMobilePersistence(
      this.pool,
      () => this.ready(),
      (key, task) => this.withAdvisoryLock(key, task)
    );
    this.readyPromise = this.initialize();
    void this.readyPromise.catch(() => undefined);
  }

  status(): PlatformPersistenceStatus {
    return {
      enabled: true,
      backend: "postgres",
      state: this.state,
      ...this.details,
      ...(this.error ? { error: this.error } : {})
    };
  }

  async ready(): Promise<void> {
    await this.readyPromise;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  postgresPoolForInternalAdapters(): pg.Pool {
    return this.pool;
  }

  async ping(): Promise<PlatformPersistenceHealthResponse> {
    try {
      await this.ready();
      await this.pool.query("select 1");
      this.state = "ready";
      this.error = undefined;
      return { ok: true, status: this.status() };
    } catch (error) {
      this.state = "error";
      this.error = error instanceof Error ? error.message : String(error);
      return { ok: false, status: this.status() };
    }
  }

  async summary(): Promise<PlatformPersistenceSummaryResponse> {
    const generatedAt = new Date().toISOString();
    try {
      await this.ready();
      const summary = await readPostgresPlatformPersistenceSummary(
        this.pool,
        this.status(),
        generatedAt,
        this.schemaBaselineState
      );
      const scaleEvidence = await readPlatformPersistenceScaleEvidenceStatus({
        rootDir: this.appRoot,
        generatedAt,
        now: generatedAt
      });
      return {
        ...summary,
        scaleEvidence,
        advisoryLocks: this.advisoryLockMetrics.snapshot(
          this.advisoryLockAdmission.queueCapacity,
          this.advisoryLockConnectionAdmission.snapshot()
        ),
        connectionPool: {
          scope: "process",
          max: this.pool.options.max ?? 10,
          total: this.pool.totalCount,
          idle: this.pool.idleCount,
          waiting: this.pool.waitingCount,
          connectionTimeoutMs: this.poolConfig.connectionTimeoutMs,
          configurationSource: this.poolConfig.source
        }
      };
    } catch (error) {
      this.state = "error";
      this.error = error instanceof Error ? error.message : String(error);
      return emptyPlatformPersistenceSummary(generatedAt, this.status());
    }
  }

  async projectionHealth(query: PlatformPersistenceProjectionHealthQuery = {}): Promise<PlatformPersistenceProjectionHealthResponse> {
    const generatedAt = new Date().toISOString();
    try {
      await this.ready();
      return await readPostgresPlatformPersistenceProjectionHealth(this.pool, this.status(), generatedAt, query);
    } catch (error) {
      this.state = "error";
      this.error = error instanceof Error ? error.message : String(error);
      return platformPersistenceProjectionHealth({
        ok: false,
        generatedAt,
        status: this.status()
      });
    }
  }

  async getRecord<T>(key: PlatformPersistenceRecordKey): Promise<PlatformPersistenceRecord<T> | null> {
    await this.ready();
    return await getPostgresRecord<T>(this.pool, key);
  }

  async listRecords<T>(query: PlatformPersistenceRecordQuery): Promise<PlatformPersistenceRecord<T>[]> {
    await this.ready();
    return await listPostgresRecords<T>(this.pool, query);
  }

  async upsertRecord<T>(record: PlatformPersistenceRecord<T>): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, record, async (client) => {
      await upsertPostgresRecord(client, record);
    });
  }

  async getValue<T>(key: PlatformPersistenceValueKey): Promise<T | null> {
    await this.ready();
    return await getPostgresValue<T>(this.pool, key);
  }

  async listValues<T>(query: PlatformPersistenceValueQuery): Promise<PlatformPersistenceValueRecord<T>[]> {
    await this.ready();
    return await listPostgresValues<T>(this.pool, query);
  }

  async setValue<T>(key: PlatformPersistenceValueKey, payload: T): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, key, async (client) => {
      await setPostgresValue(client, key, payload);
    });
  }

  async appendEvent(event: PlatformPersistenceEvent): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, event, async (client) => {
      await appendPostgresEvent(client, event);
    });
  }

  async listEvents(query: PlatformPersistenceEventQuery): Promise<PlatformPersistenceStoredEvent[]> {
    await this.ready();
    return await listPostgresEvents(this.pool, query);
  }

  async appendTransaction<T>(transaction: PlatformPersistenceTransaction<T>): Promise<PlatformPersistenceTransaction<T>> {
    await this.ready();
    return await withPostgresTenantClient(this.pool, transaction, async (client) =>
      appendPostgresTransaction(client, transaction)
    );
  }

  async listTransactions<T>(query: PlatformPersistenceTransactionQuery): Promise<PlatformPersistenceTransaction<T>[]> {
    await this.ready();
    return await listPostgresTransactions<T>(this.pool, query);
  }

  async getProjectionCheckpoint<T>(
    key: PlatformPersistenceProjectionCheckpointKey
  ): Promise<PlatformPersistenceProjectionCheckpoint<T> | null> {
    await this.ready();
    return await getPostgresProjectionCheckpoint<T>(this.pool, key);
  }

  async setProjectionCheckpoint<T>(checkpoint: PlatformPersistenceProjectionCheckpoint<T>): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, checkpoint, async (client) => {
      await setPostgresProjectionCheckpoint(client, checkpoint);
    });
  }

  async claimProjectionLease(claim: PlatformPersistenceProjectionLeaseClaim): Promise<PlatformPersistenceProjectionLease | null> {
    await this.ready();
    return await claimPostgresProjectionLease(this.pool, claim);
  }

  async claimProjectionBatch<T = unknown, TCheckpointState = unknown>(
    claim: PlatformPersistenceProjectionBatchClaim
  ): Promise<PlatformPersistenceProjectionBatch<T, TCheckpointState> | null> {
    await this.ready();
    return await claimPostgresProjectionBatch<T, TCheckpointState>(this.pool, claim);
  }

  async releaseProjectionLease(release: PlatformPersistenceProjectionLeaseRelease): Promise<boolean> {
    await this.ready();
    return await releasePostgresProjectionLease(this.pool, release);
  }

  async completeProjectionBatch<TCheckpointState = unknown>(
    completion: PlatformPersistenceProjectionBatchComplete<TCheckpointState>
  ): Promise<boolean> {
    await this.ready();
    return await completePostgresProjectionBatch(this.pool, completion);
  }

  async writeBatch(operations: PlatformPersistenceWriteOperation[]): Promise<void> {
    await this.ready();
    if (!operations.length) return;
    const client = await this.pool.connect();
    let operationFailed = false;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) {
        await client.query(statement);
      }
      for (let index = 0; index < operations.length;) {
        const nextIndex = await applyPostgresBulkWriteBatch(client, operations, index);
        if (nextIndex !== index) {
          index = nextIndex;
          continue;
        }
        const operation = operations[index];
        if (!operation) break;
        await applyPostgresWriteOperation(client, operation);
        index += 1;
      }
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original write-batch error for callers.
      }
      throw error;
    } finally {
      await releasePostgresTenantClient(client, operationFailed);
    }
  }

  async withAdvisoryLock<T>(
    key: string,
    task: () => Promise<T>,
    options: PlatformPersistenceAdvisoryLockOptions = {}
  ): Promise<T> {
    return this.withAdvisoryLocks([key], task, options);
  }

  async withAdvisoryLocks<T>(
    keys: readonly string[],
    task: () => Promise<T>,
    options: PlatformPersistenceAdvisoryLockOptions = {}
  ): Promise<T> {
    const orderedKeys = [...new Set(keys)].sort();
    if (orderedKeys.length === 0) return task();
    await this.ready();
    const timeoutMs = platformAdvisoryLockTimeoutMs(options);
    const startedAt = Date.now();
    const permits: Awaited<ReturnType<PlatformPersistenceAdvisoryLockAdmission["enter"]>>[] = [];
    let connectionPermit: Awaited<ReturnType<PlatformPersistenceAdvisoryLockConnectionAdmission["enter"]>> | undefined;
    let client: pg.PoolClient | undefined;
    const lockedKeys: [number, number][] = [];
    let waiting = true;
    let releaseError: Error | undefined;
    this.advisoryLockMetrics.waitStarted();
    try {
      for (const key of orderedKeys) {
        permits.push(await this.advisoryLockAdmission.enter(
          key,
          Math.max(0, timeoutMs - (Date.now() - startedAt))
        ));
      }
      try {
        connectionPermit = await this.advisoryLockConnectionAdmission.enter(
          Math.max(0, timeoutMs - (Date.now() - startedAt))
        );
      } catch (error) {
        if (error instanceof PlatformPersistenceAdvisoryLockTimeoutError) {
          throw new PlatformPersistenceAdvisoryLockTimeoutError(timeoutMs, Date.now() - startedAt);
        }
        throw error;
      }
      client = await this.connectForAdvisoryLock(timeoutMs, startedAt);
      for (const key of orderedKeys) {
        const lockKey = advisoryLockKey(key);
        for (;;) {
          const result = await client.query<{ locked: boolean }>(
            "select pg_try_advisory_lock($1, $2) as locked",
            lockKey
          );
          if (result.rows[0]?.locked === true) {
            lockedKeys.push(lockKey);
            break;
          }
          const waitedMs = Date.now() - startedAt;
          if (waitedMs >= timeoutMs) {
            waiting = false;
            this.advisoryLockMetrics.lockTimedOut(waitedMs);
            throw new PlatformPersistenceAdvisoryLockTimeoutError(timeoutMs, waitedMs);
          }
          await new Promise<void>((resolve) => setTimeout(resolve, Math.min(25, timeoutMs - waitedMs)));
        }
      }
      waiting = false;
      this.advisoryLockMetrics.lockAcquired(Date.now() - startedAt);
      return await task();
    } catch (error) {
      if (waiting) {
        waiting = false;
        const waitedMs = Date.now() - startedAt;
        if (error instanceof PlatformPersistenceAdvisoryLockTimeoutError) {
          this.advisoryLockMetrics.lockTimedOut(waitedMs);
        } else if (error instanceof PlatformPersistenceAdvisoryLockOverloadError) {
          this.advisoryLockMetrics.lockRejected(waitedMs);
        } else {
          this.advisoryLockMetrics.lockFailed(waitedMs);
        }
      }
      throw error;
    } finally {
      if (lockedKeys.length > 0) {
        try {
          for (const lockKey of lockedKeys.reverse()) {
            await client!.query("select pg_advisory_unlock($1, $2)", lockKey);
          }
        } catch (error) {
          releaseError = error instanceof Error ? error : new Error(String(error));
        } finally {
          if (!waiting) this.advisoryLockMetrics.lockReleased();
        }
      }
      client?.release(releaseError);
      connectionPermit?.release();
      for (const permit of permits.reverse()) permit.release();
    }
  }

  private async connectForAdvisoryLock(timeoutMs: number, startedAt: number): Promise<pg.PoolClient> {
    const remainingMs = timeoutMs - (Date.now() - startedAt);
    if (remainingMs <= 0) {
      throw new PlatformPersistenceAdvisoryLockTimeoutError(timeoutMs, Date.now() - startedAt);
    }
    return await new Promise<pg.PoolClient>((resolve, reject) => {
      let settled = false;
      const timeoutHandle = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new PlatformPersistenceAdvisoryLockTimeoutError(timeoutMs, Date.now() - startedAt));
      }, remainingMs);
      void this.pool.connect().then(
        (candidate) => {
          if (settled) {
            candidate.release();
            return;
          }
          settled = true;
          clearTimeout(timeoutHandle);
          resolve(candidate);
        },
        (error: unknown) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutHandle);
          reject(error);
        }
      );
    });
  }

  private async initialize(): Promise<void> {
    const client = await this.pool.connect();
    try {
      const schemaDir = join(this.appRoot, "apps", "api", "schema", "baseline");
      const schema = new PostgresSchemaBaselineRunner(schemaDir);
      this.schemaBaselineState = await schema.verify(client);
      this.state = "ready";
      this.error = undefined;
    } catch (error) {
      this.state = "error";
      this.error = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      client.release();
    }
  }

}
