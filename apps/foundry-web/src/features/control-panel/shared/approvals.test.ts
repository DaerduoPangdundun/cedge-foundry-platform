import { describe, expect, it, vi } from "vitest";
import type { ControlPanelApprovalRecord, ControlPanelApprovalsResponse } from "../../../shared/types";
import {
  controlPanelApprovalDirectoryPath,
  loadCompleteControlPanelApprovalDirectory
} from "./approvals";

describe("Control Panel approval directory client", () => {
  it("traverses every module-scoped pending page without duplicates", async () => {
    const fetcher = vi.fn(async (path: string): Promise<ControlPanelApprovalsResponse> => {
      if (!path.includes("cursorApprovalId")) {
        return response(
          [approval("approval-3"), approval("approval-2")],
          { createdAt: "2026-07-11T02:00:00.000Z", approvalId: "approval-2" }
        );
      }
      return response([approval("approval-2"), approval("approval-1")]);
    });

    const result = await loadCompleteControlPanelApprovalDirectory({
      status: "pending",
      moduleId: "authentication",
      limit: 2
    }, fetcher);

    expect(result.items.map((item) => item.approvalId)).toEqual(["approval-3", "approval-2", "approval-1"]);
    expect(result.page.nextCursor).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0]?.[0]).toBe("/api/control-panel/approvals?limit=2&status=pending&moduleId=authentication");
    expect(fetcher.mock.calls[1]?.[0]).toContain("cursorApprovalId=approval-2");
  });

  it("rejects early termination and repeated cursors", async () => {
    await expect(loadCompleteControlPanelApprovalDirectory({ status: "pending" }, async () => ({
      ...response([approval("approval-1")]),
      summary: { total: 2, byStatus: { pending: 2, approved: 0, rejected: 0 } }
    }))).rejects.toThrow("ended early");

    const repeatedCursor = { createdAt: "2026-07-11T01:00:00.000Z", approvalId: "approval-1" };
    await expect(loadCompleteControlPanelApprovalDirectory({ status: "pending" }, async () =>
      response([], repeatedCursor)
    )).rejects.toThrow("control panel approval directory returned a repeated cursor");
  });

  it("encodes module identifiers and tuple cursors", () => {
    expect(controlPanelApprovalDirectoryPath(
      { status: "approved", moduleId: "module/a b", limit: 25 },
      { createdAt: "2026-07-11T00:00:00.000Z", approvalId: "approval/42" }
    )).toBe("/api/control-panel/approvals?limit=25&status=approved&moduleId=module%2Fa+b&cursorCreatedAt=2026-07-11T00%3A00%3A00.000Z&cursorApprovalId=approval%2F42");
  });
});

function response(
  approvals: ControlPanelApprovalRecord[],
  nextCursor?: ControlPanelApprovalsResponse["page"]["nextCursor"]
): ControlPanelApprovalsResponse {
  return {
    ok: true,
    kind: "control_panel_approvals",
    generatedAt: "2026-07-11T00:00:00.000Z",
    items: approvals,
    summary: { total: 3, byStatus: { pending: 3, approved: 0, rejected: 0 } },
    page: { limit: 2, nextCursor: nextCursor ?? null }
  };
}

function approval(approvalId: string): ControlPanelApprovalRecord {
  return {
    approvalId,
    kind: "control_panel_approval",
    moduleId: "authentication",
    title: approvalId,
    status: "pending",
    createdAt: "2026-07-11T00:00:00.000Z",
    updatedAt: "2026-07-11T00:00:00.000Z",
    requestedAt: "2026-07-11T00:00:00.000Z"
  };
}
