import type {PlatformOperationIdentity, PlatformOperationSdkAuthoritySnapshot, PlatformOperationSdkPinValue} from "../../platform_operations.js";

/** An author-selected synchronous read. It is not a task or a durable credential. */
export interface PlatformFreeApplicationReadSelection {
  kind: "sql_read";
  alias: string;
  operation: Omit<PlatformOperationIdentity, "generation">;
  target: {kind: "project_resource"; resourceId: string; resourceType: "dataset"};
  /** Required for inspect/preview. Query uses only the selected Dataset's native table map. */
  tableId?: string;
  /** Optional author ceilings; never raise the native operation's limits. */
  rowLimit?: number;
  timeoutMs?: number;
}

/** Server-sealed stable source/schema/view policy. Row snapshots are fresh per call. */
export interface PlatformFreeApplicationReadBinding extends PlatformFreeApplicationReadSelection {
  authoritySnapshot: PlatformOperationSdkAuthoritySnapshot;
  requestPins: Record<string, PlatformOperationSdkPinValue>;
  bindingSha256: string;
  seal: string;
}
