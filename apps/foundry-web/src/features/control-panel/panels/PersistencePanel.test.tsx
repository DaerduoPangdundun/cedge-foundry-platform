// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { PlatformAuthSessionResponse } from "../../../shared/types";
import { ControlPanelPersistence } from "./PersistencePanel";

const apiGetMock = vi.fn();
const apiPostMock = vi.fn();

vi.mock("../../../shared/api", () => ({
  apiGet: (...args: unknown[]) => apiGetMock(...args),
  apiPost: (...args: unknown[]) => apiPostMock(...args)
}));

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  const stripButtonProps = ({
    children,
    disabled,
    icon: _icon,
    intent: _intent,
    loading,
    minimal: _minimal,
    small: _small,
    ...props
  }: Record<string, unknown>) => ({
    children,
    props: { ...props, disabled: Boolean(disabled || loading) }
  });
  return {
    Button: (buttonProps: Record<string, unknown>) => {
      const { children, props } = stripButtonProps(buttonProps);
      return React.createElement("button", props, children as React.ReactNode);
    },
    Callout: ({ children, title }: { children?: React.ReactNode; title?: React.ReactNode }) =>
      React.createElement("section", null, title, children),
    Card: ({ children, interactive: _interactive, ...props }: Record<string, unknown>) =>
      React.createElement("div", props, children as React.ReactNode),
    FormGroup: ({ children, label }: { children?: React.ReactNode; label?: React.ReactNode }) =>
      React.createElement("label", null, label, children),
    HTMLSelect: ({ children, fill: _fill, ...props }: Record<string, unknown>) =>
      React.createElement("select", props, children as React.ReactNode),
    Icon: ({ icon }: { icon: string }) => React.createElement("span", null, icon),
    InputGroup: ({ fill: _fill, leftIcon: _leftIcon, ...props }: Record<string, unknown>) =>
      React.createElement("input", props),
    Intent: {
      DANGER: "danger",
      NONE: "none",
      PRIMARY: "primary",
      SUCCESS: "success",
      WARNING: "warning"
    },
    NonIdealState: ({ description, title }: { description?: React.ReactNode; title?: React.ReactNode }) =>
      React.createElement("section", null, title, description),
    Spinner: () => React.createElement("span", null, "loading"),
    Tag: ({ children }: { children?: React.ReactNode }) => React.createElement("span", null, children)
  };
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root && container) {
    act(() => root?.unmount());
    container.remove();
  }
  root = null;
  container = null;
  apiGetMock.mockReset();
  apiPostMock.mockReset();
});

describe("ControlPanelPersistence", () => {
  it("loads and dispatches DatasetKernel repair work for the selected namespace", async () => {
    let tenantInventoryLoads = 0;
    apiGetMock.mockImplementation((path: string) => {
      if (path === "/api/control-panel/modules/persistence/settings") {
        return Promise.resolve(controlPanelPersistenceSettings());
      }
      if (path === "/api/runtime/persistence/dataset-kernel?namespace=foundry-platform&repairReceiptLimit=20") {
        return Promise.resolve(datasetKernelInventory("foundry-platform", 1));
      }
      if (path === "/api/runtime/persistence/materializations?namespace=foundry&status=failed&limit=50") {
        return Promise.resolve({
          generatedAt: "2026-07-15T00:00:00.000Z",
          namespace: "foundry",
          jobs: [],
          failureReviews: { totalFailed: 0, open: 0, claimed: 0, resolved: 0, states: [] }
        });
      }
      if (path === "/api/runtime/persistence/dataset-kernel?namespace=tenant%2Fa+b&repairReceiptLimit=20") {
        tenantInventoryLoads += 1;
        if (tenantInventoryLoads > 1) {
          return Promise.resolve(completedDatasetKernelInventory("tenant/a b"));
        }
        return Promise.resolve(datasetKernelInventory("tenant/a b", 2));
      }
      throw new Error(`Unexpected API request: ${path}`);
    });
    apiPostMock.mockImplementation((path: string, body: unknown) => {
      if (path === "/api/runtime/persistence/dataset-kernel/repairs/dispatch") {
        return Promise.resolve({
          ...datasetKernelInventory((body as { namespace: string }).namespace, 1, {
            materializationQueuedCount: 1,
            receiptCount: 1
          }),
          repairDispatchPlan: {
            dispatchCount: 1,
            queuedCount: 1,
            manualReviewCount: 0,
            dispatchActionCounts: { refresh_materialization: 1 }
          }
        });
      }
      if (path === "/api/runtime/persistence/dataset-kernel/repairs/reviews/external-reference") {
        return Promise.resolve(datasetKernelInventory((body as { namespace: string }).namespace, 0));
      }
      throw new Error(`Unexpected API post: ${path}`);
    });

    await renderPersistence();

    expect(apiGetMock).toHaveBeenCalledWith("/api/runtime/persistence/dataset-kernel?namespace=foundry-platform&repairReceiptLimit=20");
    expect(container?.textContent).toContain("Repair dispatches1");
    expect(container?.textContent).toContain("Active / waiting locks1 / 2");
    expect(container?.textContent).toContain("Acquired / timed out / rejected / failed7 / 3 / 2 / 1");
    expect(container?.textContent).toContain("Lock queue capacity64");
    expect(container?.textContent).toContain("Lock connections active / waiting / capacity / reserved2 / 1 / 6 / 2");
    expect(container?.textContent).toContain("Connection pool total / idle / waiting / max8 / 6 / 1 / 8");
    expect(container?.textContent).toContain("Connection pool config source / acquire timeoutenvironment / 2500 ms");
    expect(container?.textContent).toContain("Average / max lock wait12 / 3005 ms");
    expect(container?.textContent).toContain("Lightweight baseline (status / checked / queries / deferred)");
    expect(container?.textContent).toContain("ok / ");
    expect(container?.textContent).toContain("81 / 2");

    const namespaceInput = container?.querySelector<HTMLInputElement>("#control-panel-persistence-repair-namespace");
    expect(namespaceInput?.value).toBe("foundry-platform");
    await act(async () => {
      if (namespaceInput) changeInputValue(namespaceInput, "tenant/a b");
      await flush();
    });

    await act(async () => {
      refreshButtons()[1]?.click();
      await flush();
    });

    expect(apiGetMock).toHaveBeenCalledWith("/api/runtime/persistence/dataset-kernel?namespace=tenant%2Fa+b&repairReceiptLimit=20");
    expect(container?.textContent).toContain("Repair dispatches2");

    await act(async () => {
      buttonByText("Dispatch repairs")?.click();
      await flush();
    });

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/runtime/persistence/dataset-kernel/repairs/dispatch",
      {
        namespace: "tenant/a b",
        primitiveLimit: 100,
        activeViewLimit: 20,
        publishLimit: 20,
        repairReceiptLimit: 20
      }
    );
    expect(container?.textContent).toContain("Repair dispatches1");
    expect(container?.textContent).toContain("Queued dispatches1");
    expect(container?.textContent).toContain("Repair receipts1");
    expect(container?.textContent).toContain("Materialization queued receipts1");
    expect(container?.textContent).toContain("refresh_materialization: 1");

    await act(async () => {
      buttonByText("Wait external")?.click();
      await flush();
    });

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/runtime/persistence/dataset-kernel/repairs/reviews/external-reference",
      {
        namespace: "tenant/a b",
        reviewId: "review-open",
        externalSystem: "data_connection",
        externalReferenceKind: "schema_governance",
        externalReferenceId: "data_connection:dataset",
        externalStatus: "pending",
        evidence: ["control-panel external owner handoff: review_schema_or_lineage_contract"],
        repairReceiptLimit: 20
      }
    );

    await act(async () => {
      refreshButtons()[1]?.click();
      await flush();
    });

    expect(container?.textContent).toContain("Repair dispatches0");
    expect(container?.textContent).toContain("Queued dispatches0");
    expect(container?.textContent).toContain("Repair receipts1");
    expect(container?.textContent).toContain("Materialization queued receipts1");
    expect(container?.textContent).toContain("No repair reviews");
  });
});

async function renderPersistence() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ControlPanelPersistence authSession={adminSession()} />
      </I18nProvider>
    );
    await flush();
  });
}

async function flush() {
  await Promise.resolve();
  await new Promise((resolve) => window.setTimeout(resolve, 0));
}

function refreshButtons(): HTMLButtonElement[] {
  return Array.from(container?.querySelectorAll<HTMLButtonElement>("button") ?? [])
    .filter((button) => button.textContent === "Refresh");
}

function buttonByText(text: string): HTMLButtonElement | undefined {
  return Array.from(container?.querySelectorAll<HTMLButtonElement>("button") ?? [])
    .find((button) => button.textContent === text);
}

function changeInputValue(input: HTMLInputElement, value: string) {
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  valueSetter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function controlPanelPersistenceSettings() {
  return {
    ok: true,
    settings: {
      health: { ok: true, status: { backend: "memory", state: "ready" } },
      summary: {
        ok: true,
        generatedAt: "2026-06-27T02:00:00.000Z",
        advisoryLocks: {
          scope: "process",
          active: 1,
          waiting: 2,
          acquired: 7,
          timedOut: 3,
          failed: 1,
          rejected: 2,
          queueCapacity: 64,
          connectionSlotsActive: 2,
          connectionSlotsWaiting: 1,
          connectionSlotCapacity: 6,
          reservedPoolConnections: 2,
          averageWaitMs: 12,
          maxWaitMs: 3005
        },
        connectionPool: {
          scope: "process",
          max: 8,
          total: 8,
          idle: 6,
          waiting: 1,
          connectionTimeoutMs: 2500,
          configurationSource: "environment"
        },
        scaleEvidence: {
          status: "attention",
          requiredCompletedFreshnessStatus: "stale",
          requiredProfile: "multi-hour",
          findings: [{ severity: "attention", code: "scale_evidence_completed_run_stale" }],
          latestSnapshot: {
            checkedAt: "2026-07-15T01:55:00.000Z",
            status: "ok",
            productionReviewCheckedQueries: 81,
            partitionDeferredParentRebuildFamilies: 2
          }
        },
        totals: { records: 1, events: 0, projectResources: 0, projectResourceFileBytes: 0 },
        records: [],
        events: [],
        projectResources: [],
        projectResourceFiles: [],
        schemaBaseline: []
      }
    }
  };
}

function datasetKernelInventory(
  namespace: string,
  dispatchCount: number,
  options: {
    materializationQueuedCount?: number;
    receiptCount?: number;
  } = {}
) {
  return {
    ok: true,
    generatedAt: "2026-06-27T02:00:00.000Z",
    namespace,
    repairDispatchPlan: {
      dispatchCount,
      queuedCount: dispatchCount,
      manualReviewCount: 0,
      dispatchActionCounts: dispatchCount ? { refresh_materialization: dispatchCount } : {}
    },
    repairReceiptInventory: {
      receiptCount: options.receiptCount ?? 0,
      materializationQueuedCount: options.materializationQueuedCount ?? 0,
      manualReviewDocket: {
        itemCount: 1,
        readPlanFailedProofStepCounts: { schema_governance: 1 },
        items: [{
          reviewId: "review-open",
          reviewSubject: "data_connection:dataset",
          reviewLane: "schema_governance",
          recommendedReviewAction: "review_schema_or_lineage_contract",
          provider: "data_connection",
          governedStatus: "missing_schema_governance",
          priority: "high"
        }]
      },
      reviewLifecycleInventory: {
        claimedReviewIds: [],
        closedReviewIds: [],
        statusCounts: {},
        states: []
      },
      reviewExternalReferenceInventory: {
        referenceCount: 0,
        externalStatusCounts: {},
        externalSystemCounts: {},
        records: []
      },
      reviewBacklog: {
        manualReviewCount: 0,
        actionableReviewCount: 1,
        claimedActionableReviewCount: 0,
        routingDecision: {
          status: "idle",
          owner: "storage",
          controlAction: "monitor",
          nextReviewIds: []
        },
        routingQueue: {
          storageOwnedReviewIds: []
        }
      }
    }
  };
}

function completedDatasetKernelInventory(namespace: string) {
  return {
    ok: true,
    generatedAt: "2026-06-27T02:05:00.000Z",
    namespace,
    repairDispatchPlan: {
      dispatchCount: 0,
      queuedCount: 0,
      manualReviewCount: 0,
      dispatchActionCounts: {}
    },
    repairReceiptInventory: {
      receiptCount: 1,
      materializationQueuedCount: 1,
      manualReviewDocket: {
        itemCount: 0,
        readPlanFailedProofStepCounts: {},
        items: []
      },
      reviewLifecycleInventory: {
        claimedReviewIds: [],
        closedReviewIds: [],
        statusCounts: {},
        states: []
      },
      reviewExternalReferenceInventory: {
        referenceCount: 0,
        externalStatusCounts: {},
        externalSystemCounts: {},
        records: []
      },
      reviewBacklog: {
        manualReviewCount: 0,
        actionableReviewCount: 0,
        claimedActionableReviewCount: 0,
        routingDecision: {
          status: "idle",
          owner: "storage",
          controlAction: "monitor",
          nextReviewIds: []
        },
        routingQueue: {
          storageOwnedReviewIds: []
        }
      }
    }
  };
}

function adminSession(): PlatformAuthSessionResponse {
  return {
    ok: true,
    authenticated: true,
    auth: { authenticated: true, mode: "local", principal: { id: "admin", source: "internal" } },
    user: {
      userId: "admin",
      username: "admin",
      displayName: "Admin",
      email: "admin@example.com",
      status: "active",
      roles: [],
      groups: [],
      permissions: ["platform.admin"],
      createdAt: "2026-06-19T00:00:00.000Z",
      updatedAt: "2026-06-19T00:00:00.000Z"
    }
  } as unknown as PlatformAuthSessionResponse;
}
