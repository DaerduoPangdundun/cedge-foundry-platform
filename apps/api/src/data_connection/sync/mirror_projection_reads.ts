import type {
  DataConnectionSourceMirrorRecord,
  DataConnectionSourceMirrorRunRecord
} from "#shared/data-connection";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { DataConnectionAuditPersistence } from "../storage/data_connection_audit_persistence.js";

const DATA_CONNECTION_PREVIOUS_MIRROR_READ_CONCURRENCY = 8;

export async function loadPreviousDataConnectionSourceMirrors(
  namespace: string,
  mirrorRuns: readonly DataConnectionSourceMirrorRunRecord[],
  audit: Pick<DataConnectionAuditPersistence, "getSourceMirror"> | undefined,
  tenant: PlatformTenantScope = {}
): Promise<Map<string, DataConnectionSourceMirrorRecord>> {
  if (!audit?.getSourceMirror || !mirrorRuns.length) return new Map();
  const uniqueRuns = new Map(mirrorRuns.map((run) => [run.mirrorId, run]));
  const entries = await mapWithConcurrency(
    [...uniqueRuns.values()],
    DATA_CONNECTION_PREVIOUS_MIRROR_READ_CONCURRENCY,
    async (run) => {
      const mirror = await audit.getSourceMirror(namespace, run.mirrorId, {
        ...tenant,
        ...(run.projectId ? { projectId: run.projectId } : {}),
        ...(run.resourceId ? { resourceId: run.resourceId } : {}),
        ...(run.resourceType ? { resourceType: run.resourceType } : {})
      });
      return [run.mirrorId, mirror] as const;
    }
  );
  return new Map(entries.filter(
    (entry): entry is readonly [string, DataConnectionSourceMirrorRecord] => Boolean(entry[1])
  ));
}
