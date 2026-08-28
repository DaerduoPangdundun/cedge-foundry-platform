// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { DataConnectionWriteBackProposalRecord } from "#shared/data-connection";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import type { OperationRecord } from "../../domain/dataConnectionModel";
import { DataConnectionPreviewPanel } from "./DataConnectionPreviewPanel";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
  HTMLTable: ({ children }: { children?: ReactNode }) => createElement("table", null, children),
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

describe("DataConnectionPreviewPanel", () => {
  it("shows writeback proposal history beside the operation log", () => {
    const approve = vi.fn();
    const drain = vi.fn();
    const execute = vi.fn();
    const reject = vi.fn();
    const i18n = createI18n("en-US");

    renderPanel(
      <I18nProvider value={i18n}>
        <DataConnectionPreviewPanel
          activeSource={null}
          i18n={i18n}
          operationLog={[makeOperation()]}
          previewPanel={{
            status: "ready",
            fields: [{ name: "Name", type: "string", origin: "source", linked: 1 }],
            rows: [["Requirement 1518"]],
            rowCount: 1,
            summary: "1 row loaded"
          }}
          showOperationLog
          writeBackProposalLoading={false}
          writeBackProposalPendingIds={new Set()}
          writeBackProposals={[
            makeProposal({ proposalId: "dcwb-ready", status: "dry_run_ready", title: "Update summary" }),
            makeProposal({ proposalId: "dcwb-approved", status: "approved", title: "Update priority" })
          ]}
          onApproveWriteBackProposal={approve}
          onClearOperationLog={vi.fn()}
          onDrainWriteBackProposals={drain}
          onExecuteWriteBackProposal={execute}
          onReconcileWriteBackProposal={vi.fn()}
          onRefreshWriteBackProposals={vi.fn()}
          onRejectWriteBackProposal={reject}
          onToggleOperationLog={vi.fn()}
        />
      </I18nProvider>
    );

    const text = container?.textContent ?? "";
    expect(text).toContain("Operation log");
    expect(text).toContain("Test source");
    expect(text).toContain("Writeback proposals");
    expect(text).toContain("Update summary");
    expect(text).toContain("Update priority");

    clickButton("Approve");
    expect(approve).toHaveBeenCalledWith("dcwb-ready", undefined);
    clickButton("Reject");
    expect(reject).toHaveBeenCalledWith("dcwb-ready", undefined);
    clickButton("Execute");
    expect(execute).toHaveBeenCalledWith("dcwb-approved");
    clickButton("Drain");
    expect(drain).toHaveBeenCalledTimes(1);
  });
});

function renderPanel(node: ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(node);
  });
}

function clickButton(titleOrText: string) {
  const button = Array.from(container?.querySelectorAll("button") ?? [])
    .find((item) => !item.disabled && (item.title === titleOrText || item.textContent === titleOrText));
  expect(button).toBeTruthy();
  act(() => {
    button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

function makeOperation(): OperationRecord {
  return {
    id: "operation-1",
    title: "Test source",
    target: "Codebeamer",
    detail: "Connector reachable",
    createdAt: "Jun 14, 2026, 10:00 AM",
    icon: "tick-circle",
    status: "completed"
  };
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
