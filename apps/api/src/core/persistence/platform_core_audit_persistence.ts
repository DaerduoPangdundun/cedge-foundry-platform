import type { ToolResultRecord } from "#shared";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { CadToolResultJsonOrder } from "./cad_tool_result_json_order.js";

export interface PersistedToolResultRecord extends ToolResultRecord {
  /** Optional derived preview found on older stored results. */
  preview?: unknown;
  storageUri: string;
  /** Internal representation of the sealed JSON bytes, including their original member order. */
  rawResultJson?: string | CadToolResultJsonOrder;
}

export interface PlatformToolResultUpsertOperation extends PlatformTenantScope {
  kind: "tool-result.upsert";
  namespace: string;
  result: PersistedToolResultRecord;
}

export interface PlatformCoreAuditPersistence {
  getToolResult(
    namespace: string,
    resultId: string,
    tenant?: PlatformTenantScope
  ): Promise<PersistedToolResultRecord | null>;
}
