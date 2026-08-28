// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act, createElement, type ReactNode } from "react";
import type { WriteExecutionResponse, WriteProposalRecord } from "#shared/actions";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import {
  executedActionUndoOutboxId,
  GovernedWriteProposalReview
} from "./GovernedWriteProposalReview";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const loadGovernedWriteProposalsMock = vi.hoisted(() => vi.fn());
const approveGovernedWriteProposalMock = vi.hoisted(() => vi.fn());
const dryRunGovernedWriteProposalMock = vi.hoisted(() => vi.fn());
const executeGovernedWriteProposalMock = vi.hoisted(() => vi.fn());
const loadGovernedWriteExecutionOutboxMock = vi.hoisted(() => vi.fn());
const drainGovernedWriteExecutionOutboxMock = vi.hoisted(() => vi.fn());
const retryGovernedWriteExecutionOutboxMock = vi.hoisted(() => vi.fn());
const revertGovernedWriteExecutionOutboxMock = vi.hoisted(() => vi.fn());

vi.mock("../../shared/services/dataConnectionClient", () => ({
  loadGovernedWriteProposals: loadGovernedWriteProposalsMock,
  loadGovernedWriteExecutionOutbox: loadGovernedWriteExecutionOutboxMock,
  approveGovernedWriteProposal: approveGovernedWriteProposalMock,
  dryRunGovernedWriteProposal: dryRunGovernedWriteProposalMock,
  executeGovernedWriteProposal: executeGovernedWriteProposalMock,
  drainGovernedWriteExecutionOutbox: drainGovernedWriteExecutionOutboxMock,
  retryGovernedWriteExecutionOutbox: retryGovernedWriteExecutionOutboxMock,
  revertGovernedWriteExecutionOutbox: revertGovernedWriteExecutionOutboxMock
}));

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    children,
    disabled,
    onClick,
    text,
    title,
    type = "button"
  }: {
    children?: ReactNode;
    disabled?: boolean;
    onClick?: () => void;
    text?: ReactNode;
    title?: string;
    type?: "button" | "submit" | "reset";
  }) => createElement("button", { disabled, onClick, title, type }, text ?? children ?? title),
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon }),
  InputGroup: ({
    onChange,
    placeholder,
    value
  }: {
    onChange?: (event: { currentTarget: { value: string } }) => void;
    placeholder?: string;
    value?: string;
  }) => createElement("input", { onInput: (event) => onChange?.({ currentTarget: { value: (event.target as HTMLInputElement).value } }), placeholder, value }),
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
  loadGovernedWriteProposalsMock.mockReset();
  approveGovernedWriteProposalMock.mockReset();
  dryRunGovernedWriteProposalMock.mockReset();
  executeGovernedWriteProposalMock.mockReset();
  loadGovernedWriteExecutionOutboxMock.mockReset();
  drainGovernedWriteExecutionOutboxMock.mockReset();
  retryGovernedWriteExecutionOutboxMock.mockReset();
  revertGovernedWriteExecutionOutboxMock.mockReset();
});

describe("GovernedWriteProposalReview", () => {
  it("offers success Undo only for an executed outbox with submission-time revert support", () => {
    const response = {
      executed: true,
      result: {
        outbox: {
          outboxId: "outbox-revertible",
          status: "executed",
          revertPolicy: {
            enabledAtSubmission: true,
            executorSupportedAtExecution: true,
            sideEffectsReverted: false
          }
        }
      }
    } as WriteExecutionResponse;

    expect(executedActionUndoOutboxId(response)).toBe("outbox-revertible");
    expect(executedActionUndoOutboxId({
      ...response,
      result: {
        outbox: {
          ...response.result!.outbox!,
          revertPolicy: {
            enabledAtSubmission: true,
            executorSupportedAtExecution: false,
            sideEffectsReverted: false
          }
        }
      }
    })).toBeNull();
  });

  it("keeps an empty governed writeback source compact", async () => {
    loadGovernedWriteProposalsMock.mockResolvedValueOnce({ proposals: [] });
    loadGovernedWriteExecutionOutboxMock.mockResolvedValueOnce({ outbox: [] });

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <I18nProvider value={createI18n("en-US")}>
          <GovernedWriteProposalReview projectId="demo-manufacturing-ops" />
        </I18nProvider>
      );
      await Promise.resolve();
    });

    expect(container.textContent ?? "").toContain("No governed proposals");
    expect(container.textContent ?? "").toContain("No pending writeback");
    expect(container.textContent ?? "").not.toContain("Approval secret");
    expect(container.textContent ?? "").not.toContain("Manual retry reason");
    expect(container.querySelectorAll("input")).toHaveLength(0);
    expect(Array.from(container.querySelectorAll("button")).map((button) => button.textContent)).not.toContain("Drain");
  });

  it("keeps the initial loading state compact instead of showing empty review controls", async () => {
    loadGovernedWriteProposalsMock.mockImplementationOnce(() => new Promise(() => undefined));
    loadGovernedWriteExecutionOutboxMock.mockImplementationOnce(() => new Promise(() => undefined));

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <I18nProvider value={createI18n("en-US")}>
          <GovernedWriteProposalReview projectId="demo-manufacturing-ops" />
        </I18nProvider>
      );
      await Promise.resolve();
    });

    expect(container.textContent ?? "").toContain("Loading proposals");
    expect(container.textContent ?? "").not.toContain("Approval secret");
    expect(container.textContent ?? "").not.toContain("Manual retry reason");
  });

  it("reviews Windchill governed proposals and shows blocked execution results", async () => {
    loadGovernedWriteProposalsMock.mockResolvedValueOnce({
      proposals: [
        proposal({ proposalId: "proposal-draft", status: "draft", title: "Create Windchill part" }),
        proposal({ proposalId: "proposal-approved", status: "approved", title: "Update Windchill BOM", operation: "update_bom" }),
        proposal({ proposalId: "proposal-failed", status: "approved", title: "Retry Windchill document", operation: "update_document" }),
        proposal({ proposalId: "proposal-other", status: "draft", title: "Other proposal", operation: "create_capa", actionTypeId: "create_capa" })
      ]
    });
    loadGovernedWriteExecutionOutboxMock.mockResolvedValueOnce({
      outbox: [
        {
          outboxId: "outbox-approved",
          proposalId: "proposal-approved",
          projectId: "demo-manufacturing-ops",
          operation: "update_bom",
          actionTypeId: "update_bom",
          status: "executed",
          attempt: 1,
          maxAttempts: 3,
          createdAt: "2026-06-15T00:01:00.000Z",
          updatedAt: "2026-06-15T00:01:01.000Z",
          readinessBlockers: [],
          readinessWarnings: [],
          realWriteEnabled: true,
          executorAttached: true,
          executorExecution: {
            ok: true,
            executed: true,
            executedAt: "2026-06-15T00:01:01.000Z",
            executorName: "windchill-governed-write-executor-v0",
            operation: "update_bom",
            mutationSubmitted: true,
            retryable: false,
            blockers: [],
            warnings: [],
            mutationAudit: {
              auditId: "audit-one",
              submittedAt: "2026-06-15T00:01:01.000Z",
              completedAt: "2026-06-15T00:01:01.000Z",
              outcome: "succeeded",
              method: "PATCH",
              endpoint: "/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A1')",
              responseStatus: 200,
              rollback: {
                required: false,
                status: "not_required",
                reason: "Windchill accepted the governed mutation request.",
                evidence: ["outbox:outbox-approved"]
              },
              notes: ["External Windchill mutation request completed successfully."]
            }
          }
        },
        {
          outboxId: "outbox-failed",
          proposalId: "proposal-failed",
          projectId: "demo-manufacturing-ops",
          operation: "update_document",
          actionTypeId: "update_document",
          status: "failed",
          attempt: 2,
          maxAttempts: 2,
          createdAt: "2026-06-15T00:02:00.000Z",
          updatedAt: "2026-06-15T00:04:00.000Z",
          blockedReason: "Windchill returned HTTP 409 Conflict.",
          readinessBlockers: [],
          readinessWarnings: [],
          realWriteEnabled: true,
          executorAttached: true,
          executorExecution: {
            ok: false,
            executed: false,
            executedAt: "2026-06-15T00:04:00.000Z",
            executorName: "windchill-governed-write-executor-v0",
            operation: "update_document",
            mutationSubmitted: true,
            retryable: false,
            blockers: ["Windchill returned HTTP 409 Conflict."],
            warnings: [],
            mutationAudit: {
              auditId: "audit-failed",
              submittedAt: "2026-06-15T00:04:00.000Z",
              completedAt: "2026-06-15T00:04:00.000Z",
              outcome: "failed",
              method: "PATCH",
              endpoint: "/Windchill/servlet/odata/DocMgmt/Documents('OR%3Awt.doc.WTDocument%3A1')",
              responseStatus: 409,
              failureKind: "windchill_checkout_conflict",
              rollback: {
                required: true,
                status: "manual_review_required",
                reason: "Windchill rejected the mutation after submission.",
                suggestedAction: "Inspect Windchill audit trail",
                evidence: ["outbox:outbox-failed"]
              },
              retryGuidance: [
                "Inspect the Windchill checkout owner and working-copy state.",
                "Retry from the governed outbox after checkout state is clean."
              ],
              notes: ["External Windchill mutation request failed after submission."]
            }
          }
        }
      ]
    });
    approveGovernedWriteProposalMock.mockResolvedValueOnce({
      proposal: proposal({ proposalId: "proposal-draft", status: "approved", title: "Create Windchill part" }),
      audit: { written: true }
    });
    dryRunGovernedWriteProposalMock.mockResolvedValueOnce({
      proposalId: "proposal-approved",
      ok: true,
      validation: { ok: true, summary: "Proposal is ready for review" }
    });
    executeGovernedWriteProposalMock.mockResolvedValueOnce({
      proposalId: "proposal-approved",
      ok: false,
      executed: false,
      realWriteEnabled: false,
      blockedReason: "Real write executor is not attached"
    });
    drainGovernedWriteExecutionOutboxMock.mockResolvedValueOnce({
      ok: true,
      kind: "write_execution_outbox_drain",
      drainedAt: "2026-06-15T00:04:30.000Z",
      summary: {
        requested: 1,
        processed: 1,
        rescheduled: 0,
        executed: 1,
        failed: 0,
        skipped: 0,
        realWriteEnabled: true,
        executorAttached: true
      },
      outbox: [
        {
          outboxId: "outbox-approved",
          proposalId: "proposal-approved",
          projectId: "demo-manufacturing-ops",
          operation: "update_bom",
          actionTypeId: "update_bom",
          status: "executed",
          attempt: 2,
          maxAttempts: 3,
          createdAt: "2026-06-15T00:01:00.000Z",
          updatedAt: "2026-06-15T00:04:30.000Z",
          readinessBlockers: [],
          readinessWarnings: [],
          realWriteEnabled: true,
          executorAttached: true
        }
      ]
    });
    retryGovernedWriteExecutionOutboxMock.mockResolvedValueOnce({
      ok: true,
      kind: "write_execution_outbox_retry",
      retriedAt: "2026-06-15T00:05:00.000Z",
      outbox: {
        outboxId: "outbox-failed",
        proposalId: "proposal-failed",
        projectId: "demo-manufacturing-ops",
        operation: "update_document",
        actionTypeId: "update_document",
        status: "ready_for_retry",
        attempt: 2,
        maxAttempts: 3,
        createdAt: "2026-06-15T00:02:00.000Z",
        updatedAt: "2026-06-15T00:05:00.000Z",
        nextRetryAt: "2026-06-15T00:05:00.000Z",
        blockedReason: "Manual retry requested: Operator confirmed no partial side effect.",
        readinessBlockers: [],
        readinessWarnings: [],
        realWriteEnabled: true,
        executorAttached: true
      }
    });

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <I18nProvider value={createI18n("en-US")}>
          <GovernedWriteProposalReview projectId="demo-manufacturing-ops" />
        </I18nProvider>
      );
      await Promise.resolve();
    });

    expect(loadGovernedWriteProposalsMock).toHaveBeenCalledWith("demo-manufacturing-ops", 30);
    expect(loadGovernedWriteExecutionOutboxMock).toHaveBeenCalledWith("demo-manufacturing-ops", 30);
    expect(container.textContent ?? "").toContain("Governed writeback");
    expect(container.textContent ?? "").toContain("Create Windchill part");
    expect(container.textContent ?? "").toContain("Update Windchill BOM");
    expect(container.textContent ?? "").toContain("Retry Windchill document");
    expect(container.textContent ?? "").toContain("Outbox executed");
    expect(container.textContent ?? "").toContain("Audit succeeded HTTP 200");
    expect(container.textContent ?? "").toContain("Rollback not_required");
    expect(container.textContent ?? "").toContain("Outbox Failed");
    expect(container.textContent ?? "").toContain("Audit failed HTTP 409");
    expect(container.textContent ?? "").toContain("Failure windchill_checkout_conflict");
    expect(container.textContent ?? "").toContain("Rollback manual_review_required");
    expect(container.textContent ?? "").toContain("Inspect Windchill audit trail");
    expect(container.textContent ?? "").toContain("Retry from the governed outbox after checkout state is clean.");
    expect(container.textContent ?? "").not.toContain("Other proposal");

    const inputs = Array.from(container.querySelectorAll("input"));
    expect(inputs).toHaveLength(3);
    await act(async () => {
      Object.defineProperty(inputs[0], "value", { value: "review-secret", configurable: true });
      inputs[0]?.dispatchEvent(new Event("input", { bubbles: true }));
      Object.defineProperty(inputs[1], "value", { value: "Operator confirmed no partial side effect.", configurable: true });
      inputs[1]?.dispatchEvent(new Event("input", { bubbles: true }));
      inputs[2]?.click();
    });

    await act(async () => {
      clickButton("Approve");
      await Promise.resolve();
    });
    expect(approveGovernedWriteProposalMock).toHaveBeenCalledWith({
      projectId: "demo-manufacturing-ops",
      proposalId: "proposal-draft",
      approvalSecret: "review-secret",
      comment: "Approved from Data Connection governed proposal review"
    });

    await act(async () => {
      clickButton("Dry run");
      await Promise.resolve();
    });
    expect(dryRunGovernedWriteProposalMock).toHaveBeenCalledWith({
      projectId: "demo-manufacturing-ops",
      proposalId: "proposal-draft"
    });
    expect(container.textContent ?? "").toContain("Dry run ready");

    await act(async () => {
      const executeButtons = Array.from(container?.querySelectorAll("button") ?? []).filter((button) => button.textContent === "Execute");
      executeButtons[1]?.click();
      await Promise.resolve();
    });
    expect(executeGovernedWriteProposalMock).toHaveBeenCalledWith({
      projectId: "demo-manufacturing-ops",
      proposalId: "proposal-approved",
      approvalSecret: "review-secret",
      confirmRealWrite: true
    });
    expect(container.textContent ?? "").toContain("Execution blocked");
    expect(container.textContent ?? "").toContain("Real write executor is not attached");

    await act(async () => {
      clickButton("Drain");
      await Promise.resolve();
    });
    expect(drainGovernedWriteExecutionOutboxMock).toHaveBeenCalledWith({
      projectId: "demo-manufacturing-ops",
      limit: 5,
      force: true
    });
    expect(container.textContent ?? "").toContain("Outbox drain: 1 executed, 0 failed, 0 rescheduled");
    expect(container.textContent ?? "").toContain("Attempt 2/3");

    await act(async () => {
      clickButton("Retry outbox");
      await Promise.resolve();
    });
    expect(retryGovernedWriteExecutionOutboxMock).toHaveBeenCalledWith({
      projectId: "demo-manufacturing-ops",
      outboxId: "outbox-failed",
      reason: "Operator confirmed no partial side effect.",
      externalReviewConfirmed: true
    });
    expect(container.textContent ?? "").toContain("Retry queued outbox-failed");
  });
});

function clickButton(text: string) {
  const button = Array.from(container?.querySelectorAll("button") ?? []).find((candidate) => candidate.textContent === text);
  expect(button).not.toBeUndefined();
  button?.click();
}

function proposal(patch: Partial<WriteProposalRecord>): WriteProposalRecord {
  return {
    proposalId: "proposal",
    createdAt: "2026-06-15T00:00:00.000Z",
    status: "draft",
    mode: "write_proposed",
    riskLevel: "high",
    title: "Windchill proposal",
    question: "Review Windchill proposal",
    operation: "create_part",
    actionTypeId: "create_part",
    actionTypeVersion: "1.0.0",
    target: "WindchillPart WCAI-001",
    rationale: "Review",
    evidencePreview: [],
    actions: [],
    approvalRequired: true,
    blockedReason: "Approval and executor required",
    ...patch
  };
}
