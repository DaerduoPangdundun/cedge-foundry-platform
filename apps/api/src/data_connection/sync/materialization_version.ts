import type { DataConnectionSyncRunRecord } from "#shared/data-connection";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformPersistenceStoredEvent
} from "../../core/persistence/platform_persistence_primitives.js";
import { encodePersistenceEventCursor } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { DATA_CONNECTION_AUDIT_AREA } from "../storage/audit_store.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";

const MATERIALIZATION_EVENT_TYPES = [
  "data_connection.materialization.staged",
  "data_connection.materialization.committed",
  "data_connection.materialization.aborted"
] as const;
const MATERIALIZATION_VERSION_READ_CONCURRENCY = 8;
const MATERIALIZATION_RECOVERY_PAGE_SIZE = 500;
const MATERIALIZATION_RECOVERY_WRITE_BATCH_SIZE = 100;
const MATERIALIZATION_VERSION_EVENT_LIMIT = 4;

export function dataConnectionMaterializationVersionEventOperation(
  namespace: string,
  tenant: PlatformTenantScope,
  run: DataConnectionSyncRunRecord,
  phase: "staged" | "committed" | "aborted",
  options: {
    occurredAt?: string;
    diagnostics?: string[];
    reason?: string;
  } = {}
): PlatformPersistenceWriteOperation | undefined {
  const materialization = run.materialization;
  if (!materialization || run.dryRun || run.status !== "completed") return undefined;
  const occurredAt = options.occurredAt
    ?? (phase === "staged"
      ? materialization.stagedAt
      : phase === "committed"
        ? materialization.committedAt
        : materialization.abortedAt)
    ?? run.finishedAt;
  return {
    kind: "event.append",
    event: {
      namespace,
      ...tenant,
      area: DATA_CONNECTION_AUDIT_AREA,
      eventType: `data_connection.materialization.${phase}`,
      recordId: materialization.transactionId,
      payload: {
        transactionId: materialization.transactionId,
        versionId: materialization.versionId,
        phase,
        target: materialization.target,
        targets: materialization.targets,
        stagingExpiresAt: materialization.stagingExpiresAt,
        runId: run.runId,
        syncId: run.syncId,
        sourceId: run.sourceId,
        projectId: run.projectId,
        resourceIds: materialization.targets.flatMap((target) =>
          target.resourceId ? [target.resourceId] : []
        ),
        occurredAt,
        diagnostics: options.diagnostics ?? materialization.diagnostics,
        ...(options.reason ? { reason: options.reason } : {})
      }
    }
  };
}

export async function recoverExpiredDataConnectionMaterializationVersions(options: {
  persistence: PlatformPersistenceService;
  namespace: string;
  tenant?: PlatformTenantScope;
  now?: string;
}): Promise<number> {
  const now = options.now ?? new Date().toISOString();
  const tenant = options.tenant ?? {};
  if (!options.persistence.listEvents) {
    throw new Error("Data Connection materialization version recovery requires audit event reads.");
  }
  const listEvents: NonNullable<PlatformPersistenceService["listEvents"]> = (query) =>
    options.persistence.listEvents!(query);
  let recovered = 0;
  let cursor: string | undefined;
  const seenCursors = new Set<string>();
  for (;;) {
    const page = await listEvents({
      namespace: options.namespace,
      ...tenant,
      area: DATA_CONNECTION_AUDIT_AREA,
      eventTypes: ["data_connection.materialization.staged"],
      limit: MATERIALIZATION_RECOVERY_PAGE_SIZE,
      ...(cursor ? { cursor } : {})
    });
    if (!page.length) break;
    const pageVersionIds = new Set<string>();
    const candidates = page.filter((stage) => {
      const versionId = stringPayload(stage, "versionId");
      const stagingExpiresAt = stringPayload(stage, "stagingExpiresAt");
      if (!versionId || !stagingExpiresAt || stagingExpiresAt > now || pageVersionIds.has(versionId)) return false;
      pageVersionIds.add(versionId);
      return true;
    });
    const operations = (await mapWithConcurrency(
      candidates,
      MATERIALIZATION_VERSION_READ_CONCURRENCY,
      async (stage) => expiredMaterializationAbortOperation({
        listEvents,
        namespace: options.namespace,
        tenant,
        stage,
        now
      })
    )).filter((operation): operation is PlatformPersistenceWriteOperation => Boolean(operation));
    for (let offset = 0; offset < operations.length; offset += MATERIALIZATION_RECOVERY_WRITE_BATCH_SIZE) {
      const batch = operations.slice(offset, offset + MATERIALIZATION_RECOVERY_WRITE_BATCH_SIZE);
      await options.persistence.writeBatch(batch);
      recovered += batch.length;
    }
    if (page.length < MATERIALIZATION_RECOVERY_PAGE_SIZE) break;
    const nextCursor = encodePersistenceEventCursor(page[page.length - 1]!);
    if (seenCursors.has(nextCursor)) {
      throw new Error("Data Connection materialization event recovery cursor did not advance.");
    }
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }
  return recovered;
}

export async function dataConnectionMaterializationRunsRequiringStage(options: {
  persistence: Pick<PlatformPersistenceService, "listEvents">;
  namespace: string;
  tenant?: PlatformTenantScope;
  runs: DataConnectionSyncRunRecord[];
}): Promise<DataConnectionSyncRunRecord[]> {
  if (!options.persistence.listEvents) {
    throw new Error("Data Connection materialization version recovery requires audit event reads.");
  }
  const tenant = options.tenant ?? {};
  const candidates = options.runs.filter((run) =>
      !run.dryRun
      && run.status === "completed"
      && run.materialization?.phase === "committed"
    );
  const decisions = await mapWithConcurrency(
    candidates,
    MATERIALIZATION_VERSION_READ_CONCURRENCY,
    async (run) => {
      const materialization = run.materialization!;
      const events = await options.persistence.listEvents!({
        namespace: options.namespace,
        ...tenant,
        area: DATA_CONNECTION_AUDIT_AREA,
        eventTypes: [...MATERIALIZATION_EVENT_TYPES],
        recordId: materialization.transactionId,
        limit: 100
      });
      const phases = new Set((events ?? []).flatMap((event) =>
        stringPayload(event, "versionId") === materialization.versionId
          ? [event.payload.phase]
          : []
      ));
      if (phases.has("aborted")) {
        throw new Error(
          `Materialization version ${materialization.versionId} is finalized as aborted and cannot be reopened.`
        );
      }
      return phases.has("staged") || phases.has("committed") ? undefined : run;
    }
  );
  return decisions.filter((run): run is DataConnectionSyncRunRecord => Boolean(run));
}

async function expiredMaterializationAbortOperation(options: {
  listEvents: NonNullable<PlatformPersistenceService["listEvents"]>;
  namespace: string;
  tenant: PlatformTenantScope;
  stage: PlatformPersistenceStoredEvent;
  now: string;
}): Promise<PlatformPersistenceWriteOperation | undefined> {
  const versionId = stringPayload(options.stage, "versionId");
  if (!versionId) return undefined;
  const history = await options.listEvents({
    namespace: options.namespace,
    ...options.tenant,
    area: DATA_CONNECTION_AUDIT_AREA,
    eventTypes: [...MATERIALIZATION_EVENT_TYPES],
    recordId: options.stage.recordId,
    payloadTextFilters: [{ path: ["versionId"], equals: versionId }],
    limit: MATERIALIZATION_VERSION_EVENT_LIMIT
  });
  if (history.length >= MATERIALIZATION_VERSION_EVENT_LIMIT) {
    throw new Error(`Materialization version ${versionId} has an invalid or unbounded lifecycle history.`);
  }
  if (history.some((event) => event.payload.phase === "committed" || event.payload.phase === "aborted")) {
    return undefined;
  }
  const diagnostic = `Staging version expired before commit at ${options.now}.`;
  return {
    kind: "event.append",
    event: {
      namespace: options.namespace,
      ...options.tenant,
      area: DATA_CONNECTION_AUDIT_AREA,
      eventType: "data_connection.materialization.aborted",
      recordId: options.stage.recordId,
      payload: {
        ...options.stage.payload,
        versionId,
        phase: "aborted",
        occurredAt: options.now,
        diagnostics: [diagnostic],
        reason: "staging_expired"
      }
    }
  };
}

function stringPayload(event: PlatformPersistenceStoredEvent, key: string): string | undefined {
  const value = event.payload[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}
