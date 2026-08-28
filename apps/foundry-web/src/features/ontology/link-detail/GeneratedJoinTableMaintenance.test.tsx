// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { GeneratedJoinTableMaintenance } from "./GeneratedJoinTableMaintenance";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  return {
    Button: ({ children, disabled, onClick, text }: {
      children?: ReactNode;
      disabled?: boolean;
      onClick?: () => void;
      text?: ReactNode;
    }) => React.createElement("button", { disabled, onClick, type: "button" }, children ?? text),
    Callout: ({ children, title }: { children?: ReactNode; title?: ReactNode }) =>
      React.createElement("div", null, title, children),
    FileInput: ({ buttonText, inputProps, onInputChange, text }: {
      buttonText?: ReactNode;
      inputProps?: React.InputHTMLAttributes<HTMLInputElement>;
      onInputChange?: React.ChangeEventHandler<HTMLInputElement>;
      text?: ReactNode;
    }) => React.createElement("label", null,
      React.createElement("span", null, text ?? buttonText),
      React.createElement("input", { ...inputProps, onChange: onInputChange, type: "file" })
    ),
    Icon: ({ icon }: { icon?: string }) => React.createElement("span", { "data-icon": icon }),
    HTMLSelect: ({ onChange, options, value }: {
      onChange?: React.ChangeEventHandler<HTMLSelectElement>;
      options?: string[];
      value?: string;
    }) => React.createElement("select", { onChange, value }, options?.map((option) =>
      React.createElement("option", { key: option }, option)
    )),
    InputGroup: ({ "aria-label": ariaLabel, onChange, value }: {
      "aria-label"?: string;
      onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void;
      value?: string;
    }) => React.createElement("input", { "aria-label": ariaLabel, onChange, value }),
    Spinner: () => React.createElement("span", { role: "status" }),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", null, children)
  };
});

describe("GeneratedJoinTableMaintenance activation evidence", () => {
  let root: Root | null = null;
  let container: HTMLElement | null = null;

  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    vi.unstubAllGlobals();
    root = null;
    container = null;
  });

  it("loads cross-checked evidence for an activated candidate", async () => {
    const endpoint = "/api/v1/projects/project-one/resources/join-one/generated-join-table";
    const fetchMock = vi.fn(async (path: string) => {
      if (path === `${endpoint}/candidates/approval-1/evidence`) {
        return json({
          ok: true,
          kind: "platform_generated_join_table_activation_evidence",
          generatedAt: "2026-07-28T12:03:00.000Z",
          projectId: "project-one",
          resourceId: "join-one",
          linkId: "asset-work-order",
          status: "verified",
          current: true,
          approval: {
            approvalId: "approval-1",
            status: "approved",
            requestedAt: "2026-07-28T12:00:00.000Z",
            reviewedAt: "2026-07-28T12:01:00.000Z",
            reviewedBy: "reviewer"
          },
          candidate: {
            candidateId: "candidate-1",
            baseRevision: 1,
            mutationCount: 1,
            contentDigest: "a".repeat(64),
            activatedRevision: 2
          },
          activation: {
            id: "candidate-1:2",
            revision: 2
          },
          checks: [
            {
              code: "candidate.file_digest",
              status: "passed",
              message: "Candidate file identity and SHA-256 match the approval payload."
            }
          ]
        });
      }
      if (path === `${endpoint}/candidates`) {
        return json({
          ok: true,
          kind: "platform_generated_join_table_candidates",
          generatedAt: "2026-07-28T12:02:00.000Z",
          projectId: "project-one",
          resourceId: "join-one",
          candidates: [{
            candidateId: "candidate-1",
            approvalId: "approval-1",
            approvalStatus: "approved",
            activationStatus: "activated",
            requestedAt: "2026-07-28T12:00:00.000Z",
            reviewedBy: "reviewer",
            baseRevision: 1,
            mutationCount: 1,
            contentDigest: "a".repeat(64),
            activatedRevision: 2
          }]
        });
      }
      return json(maintenance());
    });
    vi.stubGlobal("fetch", fetchMock);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <I18nProvider value={createI18n("en-US")}>
          <GeneratedJoinTableMaintenance projectId="project-one" resourceId="join-one" />
        </I18nProvider>
      );
    });

    const viewEvidence = [...container.querySelectorAll("button")]
      .find((button) => button.textContent === "View evidence");
    expect(viewEvidence).toBeDefined();
    await act(async () => {
      viewEvidence?.click();
    });
    expect(container.textContent).toContain("verified");
    expect(container.textContent).toContain("Candidate file identity and SHA-256 match the approval payload.");
  });
});

function maintenance() {
  return {
    ok: true,
    kind: "platform_generated_join_table_maintenance",
    generatedAt: "2026-07-28T12:02:00.000Z",
    resource: {
      projectId: "project-one",
      resourceId: "join-one",
      name: "Relationships",
      updatedAt: "2026-07-28T12:02:00.000Z",
      updatedBy: "modeler"
    },
    contract: {
      version: 1,
      linkId: "asset-work-order",
      dataSourceId: "dataset:project-one:join-one",
      columns: ["asset_id", "work_order_id"]
    },
    rows: [{ asset_id: "A-1", work_order_id: "WO-1" }],
    quality: { status: "passed", rowCount: 1, pageRowCount: 1, issues: [] },
    relationship: {
      fromObjectTypeId: "Asset",
      fromPropertyId: "assetId",
      toObjectTypeId: "WorkOrder",
      toPropertyId: "workOrderId"
    },
    referenceValidation: {
      status: "passed",
      checkedValues: 2,
      source: "object_index_projection",
      issues: []
    },
    page: { limit: 200, truncated: false },
    revision: 2
  };
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}
