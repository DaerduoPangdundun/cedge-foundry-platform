import {PlatformPostgresPoolOwner} from "./platform_postgres_pool_owner.js";
import {PostgresAgentGoalRepository} from "./domains/platform_persistence_postgres_agent_supervision.js";
import {PostgresAgentSituationRepository} from "./domains/platform_persistence_postgres_agent_situations.js";
import { join } from "node:path";
import pg from "pg";
import {assertPlatformExecutionBatchShape, assertPlatformPersistenceCommitGuard, type PlatformPersistenceWriteBatchOptions} from "../platform_execution_batch_commit.js";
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
  resetPostgresTenantContext, releasePostgresTenantClient,
  withPostgresTenantClient
} from "./platform_persistence_postgres_tenant.js";
import { applyPostgresBulkWriteBatch } from "./platform_persistence_postgres_write_batch_dispatch.js";
import { applyPostgresWriteOperation } from "./platform_persistence_postgres_write_operation_dispatch.js";
import type { PostgresProjectFileQuotaPolicy } from "./platform_persistence_postgres_project_file_quota_policy.js";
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
  type PlatformActionMediaPersistence
} from "../platform_action_media_persistence.js";
import { PostgresPlatformActionMediaPersistence } from "./domains/platform_persistence_postgres_action_media.js";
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
import type { PlatformFreeApplicationHistoryPersistence } from "../platform_free_application_history_persistence.js";
import { PostgresFreeApplicationHistoryPersistence } from "./domains/platform_persistence_postgres_free_application_history.js";
import type { PlatformFreeApplicationAnalysisPersistence } from "../platform_free_application_analysis_persistence.js";
import { PostgresFreeApplicationAnalysisPersistence } from "./domains/platform_persistence_postgres_free_application_analysis.js";
import type {PlatformFreeApplicationStatePersistence} from "../platform_free_application_state_persistence.js";
import {PostgresFreeApplicationStatePersistence} from "./domains/platform_persistence_postgres_free_application_state.js";
import type {PlatformApplicationResultSharePersistence} from "../platform_application_result_share_persistence.js";
import {PostgresApplicationResultSharePersistence} from "./domains/platform_persistence_postgres_application_result_shares.js";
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
  readonly supportsExecutionProjectBatch = true as const;
  declare readonly executions: PostgresPlatformPersistenceDomains["executions"];
  declare readonly ontologyManager: PostgresPlatformPersistenceDomains["ontologyManager"];
  readonly actionAttachments: PlatformActionAttachmentPersistence;
  readonly logicFunctionDeployments: PlatformLogicFunctionDeploymentPersistence;
  readonly actionMedia: PlatformActionMediaPersistence;
  readonly governedExternalTasks: PlatformGovernedExternalTaskPersistence;
  readonly mobile: PlatformMobilePersistence;
  readonly freeApplicationHistory: PlatformFreeApplicationHistoryPersistence;
  readonly freeApplicationAnalysis: PlatformFreeApplicationAnalysisPersistence;
  readonly freeApplicationState: PlatformFreeApplicationStatePersistence;
  readonly applicationResultShares: PlatformApplicationResultSharePersistence;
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
  declare readonly accountUsage: PostgresPlatformPersistenceDomains["accountUsage"];
  declare readonly resourceManagement: PostgresPlatformPersistenceDomains["resourceManagement"];
  declare readonly globalSearch: PostgresPlatformPersistenceDomains["globalSearch"];
  declare readonly notepadAiAudit: PostgresPlatformPersistenceDomains["notepadAiAudit"];
  declare readonly notepadAiJobs: PostgresPlatformPersistenceDomains["notepadAiJobs"];
  declare readonly notepadAiSessions: PostgresPlatformPersistenceDomains["notepadAiSessions"];
  private readonly pool: pg.Pool;
  readonly agentGoals: PostgresAgentGoalRepository;
  readonly agentSituations: PostgresAgentSituationRepository;
  private readonly physicalOwner = new PlatformPostgresPoolOwner();
  private closePromise: Promise<void> | undefined;
  private readonly details: Pick<PlatformPersistenceStatus, "database" | "host" | "user">;
  private state: PlatformPersistenceStatus["state"] = "initializing";
  private error: string | undefined;
  private readonly readyPromise: Promise<void>;
  private readonly advisoryLockMetrics = new PlatformPersistenceAdvisoryLockMetrics();
  private readonly advisoryLockAdmission = new PlatformPersistenceAdvisoryLockAdmission();
  private readonly advisoryLockConnectionAdmission: PlatformPersistenceAdvisoryLockConnectionAdmission;
  private readonly poolConfig: PlatformPersistencePostgresPoolConfig;
  private schemaBaselineState: PostgresSchemaBaselineState | undefined;
  private projectFileQuotaPolicy?: PostgresProjectFileQuotaPolicy;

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
    this.agentGoals = new PostgresAgentGoalRepository(this.pool, () => this.ready());
    this.agentSituations = new PostgresAgentSituationRepository(this.pool, () => this.ready());
    this.actionAttachments = new PostgresPlatformActionAttachmentPersistence(this.pool, () => this.ready());
    this.logicFunctionDeployments = createPlatformLogicFunctionDeploymentPersistence(
      this,
      platformLogicFunctionDeploymentRecordId
    );
    this.actionMedia = new PostgresPlatformActionMediaPersistence(this.pool, () => this.ready());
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
    this.freeApplicationHistory = new PostgresFreeApplicationHistoryPersistence(this.pool, () => this.ready());
    this.freeApplicationAnalysis = new PostgresFreeApplicationAnalysisPersistence(this.pool, () => this.ready());
    this.freeApplicationState = new PostgresFreeApplicationStatePersistence(this.pool, () => this.ready());
    this.applicationResultShares = new PostgresApplicationResultSharePersistence(this.pool, () => this.ready());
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

  attachProjectFileQuotaPolicy(policy: PostgresProjectFileQuotaPolicy): void {
    if (this.projectFileQuotaPolicy && this.projectFileQuotaPolicy !== policy) {
      throw new Error("A PostgreSQL project-file quota policy is already attached.");
    }
    this.projectFileQuotaPolicy = policy;
  }

  async close(): Promise<void> {
    this.physicalOwner.assertOutsideBatch();
    if (this.physicalOwner.current()) throw new Error("Cannot close PostgreSQL persistence inside its advisory callback");
    if (!this.closePromise) {
      this.advisoryLockConnectionAdmission.close();
      this.closePromise = (async () => {
        await this.advisoryLockConnectionAdmission.drained();
        await this.pool.end();
      })();
    }
    await this.closePromise;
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
    return await completePostgresProjectionBatch(this.pool, completion, (client, operations) => {
      assertPlatformExecutionBatchShape(operations);
      return this.applyWriteBatchOperations(client, operations);
    });
  }

  async writeBatch(operations: PlatformPersistenceWriteOperation[], options?: PlatformPersistenceWriteBatchOptions): Promise<void> {
    await this.ready();
    if (!operations.length) return;
    if (operations.some(op => op.kind === "execution.compare-and-set")) operations = structuredClone(operations);
    assertPlatformExecutionBatchShape(operations);
    this.physicalOwner.assertOutsideBatch();
    const borrowed = this.physicalOwner.current();
    if (borrowed) {
      await this.physicalOwner.serialize(client => this.writeBatchOnClient(client, operations, options, true), true);
      return;
    }
    // Share the same physical-holder budget as advisory callbacks. Keep fresh authority reads a slot.
    const permit = options?.guard ? await this.advisoryLockConnectionAdmission.enter(this.poolConfig.connectionTimeoutMs) : undefined;
    try {
      const client = await this.pool.connect();
      await this.physicalOwner.transaction(client, () => this.writeBatchOnClient(client, operations, options, false));
    } finally { permit?.release(); }
  }

  private async applyWriteBatchOperations(client: pg.PoolClient, operations: PlatformPersistenceWriteOperation[]): Promise<void> {
    for (let index = 0; index < operations.length;) {
      const nextIndex = await applyPostgresBulkWriteBatch(client, operations, index);
      if (nextIndex !== index) {
        index = nextIndex;
        continue;
      }
      const operation = operations[index];
      if (!operation) break;
      await applyPostgresWriteOperation(client, operation, this.projectFileQuotaPolicy);
      index += 1;
    }
  }

  private async writeBatchOnClient(client: pg.PoolClient, operations: PlatformPersistenceWriteOperation[], options: PlatformPersistenceWriteBatchOptions | undefined, borrowed: boolean): Promise<void> {
    let operationFailed = false;
    let discard: Error | undefined;
    try {
      await client.query("begin");
      for (const statement of writeBatchTransactionGuardStatements()) {
        await client.query(statement);
      }
      await assertPlatformPersistenceCommitGuard(options, "beforeWrite");
      await this.applyWriteBatchOperations(client, operations);
      await assertPlatformPersistenceCommitGuard(options);
      await client.query("commit");
    } catch (error) {
      operationFailed = true;
      try { await client.query("rollback"); }
      catch (cleanup) { discard = cleanup instanceof Error ? cleanup : new Error(String(cleanup)); }
      throw error;
    } finally {
      if (borrowed) {
        if (discard) this.physicalOwner.markDamaged(client, discard);
        else try { await resetPostgresTenantContext(client); }
        catch (cleanup) {
          this.physicalOwner.markDamaged(client, cleanup);
          if (!operationFailed) throw cleanup;
        }
      } else if (discard) client.release(discard);
      else await releasePostgresTenantClient(client, operationFailed);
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
    this.physicalOwner.assertOutsideBatch();
    const inherited = this.physicalOwner.current();
    // Register the complete nested acquire/callback/unlock lifetime before its first asynchronous IO.
    return inherited
      ? this.physicalOwner.run(inherited, [], () => this.withOwnedAdvisoryLocks(keys, task, options))
      : this.withOwnedAdvisoryLocks(keys, task, options);
  }

  private async withOwnedAdvisoryLocks<T>(
    keys: readonly string[],
    task: () => Promise<T>,
    options: PlatformPersistenceAdvisoryLockOptions
  ): Promise<T> {
    this.physicalOwner.assertOutsideBatch();
    const inheritedClient = this.physicalOwner.current();
    const heldKeys = this.physicalOwner.heldKeys();
    const orderedKeys = [...new Set(keys)].filter(key => !heldKeys.has(key)).sort();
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
      if (!inheritedClient) try {
        connectionPermit = await this.advisoryLockConnectionAdmission.enter(
          Math.max(0, timeoutMs - (Date.now() - startedAt))
        );
      } catch (error) {
        if (error instanceof PlatformPersistenceAdvisoryLockTimeoutError) {
          throw new PlatformPersistenceAdvisoryLockTimeoutError(timeoutMs, Date.now() - startedAt);
        }
        throw error;
      }
      client = inheritedClient ?? await this.connectForAdvisoryLock(timeoutMs, startedAt);
      for (const key of orderedKeys) {
        const lockKey = advisoryLockKey(key);
        for (;;) {
          const read = (candidate: pg.PoolClient) => candidate.query<{locked: boolean}>("select pg_try_advisory_lock($1, $2) as locked", lockKey);
          const result = inheritedClient ? await this.physicalOwner.serialize(read) : await read(client);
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
      return await this.physicalOwner.run(client, orderedKeys, task);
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
            const unlock = (candidate: pg.PoolClient) => candidate.query("select pg_advisory_unlock($1, $2)", lockKey);
            if (inheritedClient) await this.physicalOwner.serialize(unlock);
            else await unlock(client!);
          }
        } catch (error) {
          releaseError = error instanceof Error ? error : new Error(String(error));
        } finally {
          if (!waiting) this.advisoryLockMetrics.lockReleased();
        }
      }
      try {
        if (client && inheritedClient) {
          if (releaseError) this.physicalOwner.markDamaged(client, releaseError);
        } else client?.release(releaseError ?? (client ? this.physicalOwner.damage(client) : undefined));
      } finally {
        connectionPermit?.release();
        for (const permit of permits.reverse()) permit.release();
      }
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
