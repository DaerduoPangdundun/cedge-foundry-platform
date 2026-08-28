// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act, createElement, type ReactNode } from "react";
import type { DataConnectionWriteBackProposalRecord } from "#shared/data-connection";
import { createI18n } from "../../../../i18n";
import {
  DataConnectionWriteBackProposalQueue,
  writeBackProposalAuditExport
} from "./DataConnectionWriteBackProposalQueue";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    active,
    children,
    disabled,
    onClick,
    text,
    title,
    type = "button"
  }: {
    active?: boolean;
    children?: ReactNode;
    disabled?: boolean;
    onClick?: () => void;
    text?: ReactNode;
    title?: string;
    type?: "button" | "submit" | "reset";
  }) => createElement("button", { "aria-pressed": active, disabled, onClick, title, type }, text ?? children ?? title),
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon }),
  Tag: ({ children }: { children?: ReactNode }) => createElement("span", null, children)
}));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
  }
  container?.remove();
  root = null;
  container = null;
});

describe("DataConnectionWriteBackProposalQueue", () => {
  it("uses a compact empty state until governed proposals exist", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <DataConnectionWriteBackProposalQueue
          i18n={createI18n("en-US")}
          loading={false}
          pendingIds={new Set()}
          proposals={[]}
          onApprove={vi.fn()}
          onDrain={vi.fn()}
          onExecute={vi.fn()}
          onReconcile={vi.fn()}
          onRefresh={vi.fn()}
          onReject={vi.fn()}
        />
      );
    });

    const text = container.textContent ?? "";
    expect(text).toContain("Writeback proposals");
    expect(text).toContain("No writeback proposals");
    expect(text).not.toContain("Analytics");
    expect(text).not.toContain("Export audit");
    expect(text).not.toContain("Runnable");
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it("does not render zero-valued queue analytics while proposals are loading", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <DataConnectionWriteBackProposalQueue
          i18n={createI18n("en-US")}
          loading
          pendingIds={new Set()}
          proposals={[]}
          onApprove={vi.fn()}
          onDrain={vi.fn()}
          onExecute={vi.fn()}
          onReconcile={vi.fn()}
          onRefresh={vi.fn()}
          onReject={vi.fn()}
        />
      );
    });

    const text = container.textContent ?? "";
    expect(container.querySelector('[role="status"]')).not.toBeNull();
    expect(container.querySelector('button[title="Refresh"]')?.hasAttribute("disabled")).toBe(true);
    expect(text).toContain("Loading proposals");
    expect(text).not.toContain("Analytics");
    expect(text).not.toContain("Runnable now");
  });

  it("renders approval, execution, and drain controls for writeback proposals", () => {
    const approve = vi.fn();
    const reject = vi.fn();
    const execute = vi.fn();
    const reconcile = vi.fn();
    const drain = vi.fn();
    const drainWorker = vi.fn();
    const refresh = vi.fn();
    const proposals = [
      makeProposal({ proposalId: "dcwb-ready", status: "dry_run_ready", title: "Update summary" }),
      makeProposal({
        proposalId: "dcwb-approved",
        status: "approved",
        title: "Update priority",
        decisionReason: "approved after field review",
        changeTicket: "CHG-41"
      }),
      makeProposal({ proposalId: "dcwb-failed", status: "execution_failed", title: "Retry stale item" }),
      makeProposal({ proposalId: "dcwb-executed", status: "execution_recorded", title: "Executed update" }),
      makeProposal({ proposalId: "dcwb-rejected", status: "rejected", title: "Rejected update" })
    ];

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <DataConnectionWriteBackProposalQueue
          i18n={createI18n("en-US")}
          loading={false}
          pendingIds={new Set()}
          proposals={proposals}
          summary={{
            total: 5,
            review: 1,
            approved: 1,
            runnable: 2,
            waitingRetry: 1,
            failed: 1,
            executed: 1,
            rejected: 1,
            fieldConflicts: 3,
            editedResolutions: 2,
            nextRetryAt: "2026-06-14T10:05:00.000Z",
            oldestReviewAt: "2026-06-14T09:00:00.000Z",
            latestFailureAt: "2026-06-14T10:00:00.000Z",
            latestExecutedAt: "2026-06-14T10:10:00.000Z",
            activity: [{
              date: "2026-06-14",
              created: 2,
              approved: 1,
              rejected: 1,
              executed: 1,
              failed: 1,
              reconciled: 1
            }]
          }}
          onApprove={approve}
          onDrain={drain}
          onDrainWorker={drainWorker}
          onExecute={execute}
          onReconcile={reconcile}
          onRefresh={refresh}
          onReject={reject}
        />
      );
    });

    const text = container.textContent ?? "";
    expect(text).toContain("Writeback proposals");
    expect(text).toContain("Export audit");
    expect(text).toContain("Drain projection worker");
    expect(text).toContain("Analytics");
    expect(text).toContain("All 5");
    expect(text).toContain("Review 1");
    expect(text).toContain("Runnable 2");
    expect(text).toContain("Failed 1");
    expect(text).toContain("Executed 1");
    expect(text).toContain("Runnable now2");
    expect(text).toContain("Waiting retry1");
    expect(text).toContain("Needs approval1");
    expect(text).toContain("Field conflicts3");
    expect(text).toContain("Edited merges2");
    expect(text).toContain("Rejected1");
    expect(text).toContain("Next retry");
    expect(text).toContain("Oldest review");
    expect(text).toContain("Latest failure");
    expect(text).toContain("Latest executed");
    expect(text).toContain("2026-06-14");
    expect(text).toContain("Created 2");
    expect(text).toContain("Approved 1");
    expect(text).toContain("Failed 1");
    expect(text).toContain("Reconciled 1");
    expect(text).toContain("Update summary");
    expect(text).toContain("Ready for approval");
    expect(text).toContain("Update priority");
    expect(text).toContain("Approved");
    expect(text).toContain("Retry stale item");
    expect(text).toContain("Executed update");
    expect(text).toContain("Proposed fields");
    expect(text).toContain("1518: Name: Recovered requirement -> Updated requirement");
    expect(text).toContain("Review reason");
    expect(text).toContain("Change ticket");
    expect(text).toContain("Review decision");
    expect(text).toContain("approved after field review");
    expect(text).toContain("Change ticket CHG-41");

    changeInput(0, "reviewed in UI");
    changeInput(1, "CHG-42");

    clickButton("Approve");
    expect(approve).toHaveBeenCalledWith("dcwb-ready", {
      reason: "reviewed in UI",
      changeTicket: "CHG-42"
    });
    clickButton("Reject");
    expect(reject).toHaveBeenCalledWith("dcwb-ready", {
      reason: "reviewed in UI",
      changeTicket: "CHG-42"
    });
    clickButton("Execute");
    expect(execute).toHaveBeenCalledWith("dcwb-approved");
    clickButton("Drain");
    expect(drain).toHaveBeenCalledTimes(1);
    clickButton("Drain projection worker");
    expect(drainWorker).toHaveBeenCalledTimes(1);
    expect(reconcile).not.toHaveBeenCalled();

    clickButton("Failed 1");
    expect(container.textContent ?? "").toContain("Retry stale item");
    expect(container.textContent ?? "").not.toContain("Update summary");
    expect(container.textContent ?? "").not.toContain("Executed update");

    clickButton("Executed 1");
    expect(container.textContent ?? "").toContain("Executed update");
    expect(container.textContent ?? "").not.toContain("Retry stale item");

    clickButton("Analytics");
    expect(container.textContent ?? "").toContain("Proposal analytics");
    expect(container.textContent ?? "").toContain("Execution rate");
    expect(container.textContent ?? "").toContain("1/5");
    expect(container.textContent ?? "").toContain("Outbox timing");
    expect(container.textContent ?? "").toContain("Seven-day activity");
    expect(container.textContent ?? "").toContain("2026-06-14");
  });

  it("builds a governed writeback proposal audit export", () => {
    const exportJson = writeBackProposalAuditExport([
      makeProposal({
        proposalId: "dcwb-approved",
        status: "approved",
        projectId: "demo-manufacturing-ops",
        resourceId: "codebeamer-tracker-3253",
        approvedBy: "approver",
        decidedAt: "2026-06-14T02:00:00.000Z",
        decisionReason: "field review complete",
        changeTicket: "CHG-9001"
      })
    ], {
      total: 1,
      review: 0,
      approved: 1,
      runnable: 1,
      waitingRetry: 0,
      failed: 0,
      executed: 0,
      rejected: 0,
      fieldConflicts: 0,
      editedResolutions: 0
    });
    const parsed = JSON.parse(exportJson) as {
      kind: string;
      summary: { approved: number };
      proposals: Array<{
        proposalId: string;
        projectId?: string;
        resourceId?: string;
        approvedBy?: string;
        changeTicket?: string;
      }>;
    };
    expect(parsed.kind).toBe("data_connection_writeback_proposal_audit_export");
    expect(parsed.summary.approved).toBe(1);
    expect(parsed.proposals[0]).toMatchObject({
      proposalId: "dcwb-approved",
      projectId: "demo-manufacturing-ops",
      resourceId: "codebeamer-tracker-3253",
      approvedBy: "approver",
      changeTicket: "CHG-9001"
    });
  });

  it("surfaces latest execution blockers and expected revisions", () => {
    const reconcile = vi.fn();
    const proposals = [
      makeProposal({
        proposalId: "dcwb-conflict",
        status: "execution_failed",
        title: "Update stale requirement",
        reconciledAt: "2026-06-14T02:30:00.000Z",
        reconciledBy: "reconciler",
        reconciliationReason: "accept current Codebeamer revision",
        fieldReconciliations: [{
          recordId: "1518",
          field: "Name",
          action: "accept_current",
          proposedValue: "Updated requirement",
          currentValue: "Current Codebeamer requirement",
          baselineValue: "Recovered requirement"
        }],
        records: [{
          recordId: "1518",
          expectedRevision: "7",
          fields: { Name: "Updated requirement" }
        }],
        executionAttempts: [{
          attemptId: "attempt-1",
          operationId: "operation-live-1",
          status: "blocked",
          attemptedAt: "2026-06-14T02:00:00.000Z",
          attemptedBy: "admin",
          recordCount: 1,
          completedCount: 0,
          blockedCount: 1,
          detail: "Codebeamer update was rejected because the item revision changed.",
          blockers: ["Expected revision 7 but Codebeamer returned revision 8."],
          writes: [{
            recordId: "1518",
            objectRef: "item:1518",
            expectedRevision: "7",
            currentRevision: "8",
            fieldConflicts: [{
              field: "Name",
              baselineValue: "Recovered requirement",
              currentValue: "Current Codebeamer requirement",
              proposedValue: "Updated requirement"
            }],
            status: "blocked",
            dryRun: false,
            detail: "Revision conflict.",
            blockers: ["Expected revision 7 but Codebeamer returned revision 8."]
          }]
        }]
      })
    ];

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <DataConnectionWriteBackProposalQueue
          i18n={createI18n("en-US")}
          loading={false}
          pendingIds={new Set()}
          proposals={proposals}
          onApprove={vi.fn()}
          onDrain={vi.fn()}
          onExecute={vi.fn()}
          onReconcile={reconcile}
          onRefresh={vi.fn()}
          onReject={vi.fn()}
        />
      );
    });

    const text = container.textContent ?? "";
    expect(text).toContain("Execution failed");
    expect(text).toContain("Expected revision 7");
    expect(text).toContain("Current revision 8");
    expect(text).toContain("Reconciled");
    expect(text).toContain("Reconciled revision");
    expect(text).toContain("By reconciler");
    expect(text).toContain("accept current Codebeamer revision");
    expect(text).toContain("Name: Accepted current (Current Codebeamer requirement / Updated requirement)");
    expect(text).toContain("Latest blocker");
    expect(text).toContain("item:1518 - blocked (Expected revision 7, Current revision 8)");
    expect(text).toContain("Name: Recovered requirement -> Current Codebeamer requirement -> Updated requirement");
    expect(text).toContain("Codebeamer update was rejected because the item revision changed.");
    expect(text).toContain("Expected revision 7 but Codebeamer returned revision 8.");
    clickButton("Reconcile revision");
    expect(reconcile).toHaveBeenCalledWith("dcwb-conflict");
    clickButton("Accept current fields");
    expect(reconcile).toHaveBeenCalledWith("dcwb-conflict", {
      fieldResolutions: [{
        recordId: "1518",
        field: "Name",
        action: "accept_current",
        proposedValue: "Updated requirement",
        currentValue: "Current Codebeamer requirement",
        baselineValue: "Recovered requirement"
      }],
      reason: "Accept current Codebeamer field values"
    });
    clickButton("Keep proposed fields");
    expect(reconcile).toHaveBeenCalledWith("dcwb-conflict", {
      fieldResolutions: [{
        recordId: "1518",
        field: "Name",
        action: "keep_proposed",
        proposedValue: "Updated requirement",
        currentValue: "Current Codebeamer requirement",
        baselineValue: "Recovered requirement"
      }],
      reason: "Keep proposed Codebeamer field values"
    });
    changeInput(0, "Merged requirement title");
    clickButton("Use edited fields");
    expect(reconcile).toHaveBeenCalledWith("dcwb-conflict", {
      fieldResolutions: [{
        recordId: "1518",
        field: "Name",
        action: "use_value",
        proposedValue: "Updated requirement",
        currentValue: "Current Codebeamer requirement",
        baselineValue: "Recovered requirement",
        resolvedValue: "Merged requirement title"
      }],
      reason: "Use edited Codebeamer field values"
    });
  });
});

function clickButton(titleOrText: string) {
  const button = Array.from(container?.querySelectorAll("button") ?? [])
    .find((item) => !item.disabled && (item.title === titleOrText || item.textContent === titleOrText));
  expect(button).toBeTruthy();
  act(() => {
    button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

function changeInput(index: number, value: string) {
  const input = container?.querySelectorAll("input")[index] as HTMLInputElement | undefined;
  expect(input).toBeTruthy();
  act(() => {
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    valueSetter?.call(input, value);
    input!.dispatchEvent(new Event("input", { bubbles: true }));
    input!.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function makeProposal(
  overrides: Partial<DataConnectionWriteBackProposalRecord> = {}
): DataConnectionWriteBackProposalRecord {
  return {
    proposalId: "dcwb-1",
    status: "dry_run_ready",
    approvalRequired: true,
    executionMode: "dry_run",
    title: "Update tracker item",
    target: "tracker:3253",
    createdAt: "2026-06-14T01:00:00.000Z",
    dryRun: true,
    nextActions: ["Approve proposal"],
    sourceTypeId: "codebeamer-rest",
    objectRef: "tracker:3253",
    operationId: "operation-1",
    action: "update",
    records: [{
      recordId: "1518",
      currentFields: {
        Name: "Recovered requirement"
      },
      fields: {
        Name: "Updated requirement"
      }
    }],
    recordCount: 1,
    blockedCount: 0,
    completedCount: 1,
    ...overrides
  };
}
