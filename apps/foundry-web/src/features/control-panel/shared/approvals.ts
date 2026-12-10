import { apiGet } from "../../../shared/api";
import { collectCursorPages } from "../../../shared/cursorPagination";
import type {
  ControlPanelApprovalRecord,
  ControlPanelApprovalStatus,
  ControlPanelApprovalsResponse
} from "../../../shared/types";

export interface ControlPanelApprovalDirectoryOptions {
  projectId?: string;
  status?: ControlPanelApprovalStatus;
  moduleId?: string;
  limit?: number;
}

type ApprovalDirectoryFetcher = (path: string, signal?: AbortSignal) => Promise<ControlPanelApprovalsResponse>;

export function controlPanelApprovalDirectoryPath(
  options: ControlPanelApprovalDirectoryOptions,
  cursor?: ControlPanelApprovalsResponse["page"]["nextCursor"]
): string {
  const params = new URLSearchParams({ limit: String(options.limit ?? 500) });
  if (options.status) params.set("status", options.status);
  if (options.moduleId) params.set("moduleId", options.moduleId);
  if (options.projectId) params.set("projectId", options.projectId);
  if (cursor) {
    params.set("cursorCreatedAt", cursor.createdAt);
    params.set("cursorApprovalId", cursor.approvalId);
  }
  return `/api/control-panel/approvals?${params.toString()}`;
}

export async function loadCompleteControlPanelApprovalDirectory(
  options: ControlPanelApprovalDirectoryOptions = {},
  fetcher: ApprovalDirectoryFetcher = (path, signal) => apiGet<ControlPanelApprovalsResponse>(
    path,
    signal ? { signal } : undefined
  ),
  signal?: AbortSignal
): Promise<ControlPanelApprovalsResponse> {
  let firstResponse: ControlPanelApprovalsResponse | null = null;
  let expectedCount = 0;
  const result = await collectCursorPages({
    context: "control panel approval directory",
    cursorKey: (cursor: NonNullable<ControlPanelApprovalsResponse["page"]["nextCursor"]>) =>
      `${cursor.createdAt}\u0000${cursor.approvalId}`,
    items: (response: ControlPanelApprovalsResponse) => response.items,
    itemKey: (approval: ControlPanelApprovalRecord) => approval.approvalId,
    loadPage: async (cursor, activeSignal) => {
      const path = controlPanelApprovalDirectoryPath(options, cursor);
      const response = activeSignal ? await fetcher(path, activeSignal) : await fetcher(path);
      if (!firstResponse) {
        firstResponse = response;
        expectedCount = options.status
          ? response.summary.byStatus[options.status]
          : response.summary.total;
      }
      return response;
    },
    maxItems: 100_000,
    nextCursor: (response) => response.page.nextCursor,
    shouldStop: ({ items }) => items.length >= expectedCount,
    signal
  });

  if (!firstResponse) throw new Error("control panel approval directory returned no response");
  const initialResponse = firstResponse as ControlPanelApprovalsResponse;
  if (result.items.length < expectedCount) {
    throw new Error(`control panel approval directory ended early (${result.items.length}/${expectedCount})`);
  }
  return {
    ...initialResponse,
    items: result.items,
    page: {
      limit: options.limit ?? 500,
      nextCursor: null
    }
  };
}
