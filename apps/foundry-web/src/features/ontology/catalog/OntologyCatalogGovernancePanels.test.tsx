// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { OntologyHealthResponse, OntologySourceMapping } from "../../../shared/types";
import { OntologyHealthPanel } from "./OntologyCatalogGovernancePanels";

const apiMocks = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPut: vi.fn()
}));

vi.mock("../../../shared/api", () => apiMocks);

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  const passthrough = ({ children }: { children?: ReactNode }) => React.createElement("div", null, children);
  return {
    Button: ({ text, onClick }: { text?: ReactNode; onClick?: () => void }) =>
      React.createElement("button", { onClick }, text),
    Card: passthrough,
    Classes: {
      DIALOG_BODY: "dialog-body",
      DIALOG_FOOTER: "dialog-footer",
      DIALOG_FOOTER_ACTIONS: "dialog-footer-actions"
    },
    Dialog: ({ children, isOpen }: { children?: ReactNode; isOpen?: boolean }) =>
      isOpen ? React.createElement("div", null, children) : null,
    FormGroup: passthrough,
    HTMLSelect: passthrough,
    Icon: () => null,
    Intent: { NONE: "none", SUCCESS: "success", WARNING: "warning" },
    Spinner: () => React.createElement("span", { "data-testid": "spinner" }),
    Tag: passthrough,
    TextArea: () => React.createElement("textarea")
  };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  apiMocks.apiGet.mockReset();
  apiMocks.apiPost.mockReset();
  apiMocks.apiPut.mockReset();
});

describe("OntologyHealthPanel", () => {
  it("does not report a healthy ontology while durable health is still loading", async () => {
    apiMocks.apiGet.mockReturnValue(new Promise(() => undefined));
    renderHealthPanel("project-one");

    await act(async () => Promise.resolve());

    expect(container?.textContent).toContain("Loading");
    expect(container?.textContent).not.toContain("No blocking Ontology issues were detected.");
  });

  it("fails closed when durable health cannot be loaded", async () => {
    apiMocks.apiGet.mockRejectedValue(new Error("health persistence unavailable"));
    renderHealthPanel("project-one");

    await act(async () => Promise.resolve());
    await act(async () => Promise.resolve());

    expect(container?.textContent).toContain("health persistence unavailable");
    expect(container?.textContent).not.toContain("No blocking Ontology issues were detected.");
  });

  it("publishes evaluated health so navigation counts stay synchronized", async () => {
    const initialHealth = healthResponse(1);
    const evaluatedHealth = healthResponse(0);
    const onHealthChange = vi.fn();
    apiMocks.apiGet.mockResolvedValue(initialHealth);
    apiMocks.apiPost.mockResolvedValue(evaluatedHealth);
    renderHealthPanel("project-one", onHealthChange);

    await act(async () => Promise.resolve());
    const refresh = [...(container?.querySelectorAll("button") ?? [])]
      .find((button) => button.textContent === "Refresh");
    await act(async () => refresh?.click());

    expect(onHealthChange).toHaveBeenCalledWith(evaluatedHealth);
  });

  it("does not leak the backend English detail in a Chinese health view", async () => {
    apiMocks.apiGet.mockResolvedValue(healthResponse(1, [healthObservation("source_schema_change")]));
    renderHealthPanel("project-one", undefined, "zh-CN");

    await act(async () => Promise.resolve());
    await act(async () => Promise.resolve());

    expect(container?.textContent).toContain("\u6570\u636e\u6e90\u67b6\u6784\u53d8\u66f4\u9700\u8981\u8bc4\u5ba1");
    expect(container?.textContent).toContain("\u6570\u636e\u6e90\u6620\u5c04");
    expect(container?.textContent).not.toContain("source_mapping");
    expect(container?.textContent).not.toContain("The backing source schema changed");
  });

  it("offers a direct Data Connection schema review action for source drift", async () => {
    const onOpenSchemaReview = vi.fn();
    apiMocks.apiGet.mockResolvedValue(healthResponse(1, [healthObservation("source_schema_change")]));
    renderHealthPanel("project-one", undefined, "en-US", onOpenSchemaReview);

    await act(async () => Promise.resolve());
    await act(async () => Promise.resolve());

    const reviewButton = [...(container?.querySelectorAll("button") ?? [])]
      .find((button) => button.textContent === "Open schema review");
    expect(reviewButton).toBeDefined();
    await act(async () => reviewButton?.click());
    expect(onOpenSchemaReview).toHaveBeenCalledWith(expect.objectContaining({ id: "mapping-vessel-position" }));
  });
});

function renderHealthPanel(
  projectId: string,
  onHealthChange?: (health: OntologyHealthResponse) => void,
  locale: "en-US" | "zh-CN" = "en-US",
  onOpenDataConnectionSchemaReview?: (mapping: OntologySourceMapping) => void
) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <I18nProvider value={createI18n(locale)}>
        <OntologyHealthPanel
          healthIssues={[]}
          onHealthChange={onHealthChange}
          projectId={projectId}
          sourceMappings={onOpenDataConnectionSchemaReview ? [{
            id: "mapping-vessel-position",
            sourceId: "source-vessel-position"
          } as OntologySourceMapping] : []}
          onOpenDataConnectionSchemaReview={onOpenDataConnectionSchemaReview}
        />
      </I18nProvider>
    );
  });
}

function healthResponse(open: number, observations: OntologyHealthResponse["observations"] = []): OntologyHealthResponse {
  return {
    ok: true,
    kind: "ontology_health",
    generatedAt: "2026-07-31T00:00:00.000Z",
    summary: {
      total: open,
      open,
      acknowledged: 0,
      waived: 0,
      resolved: 0,
      blocking: 0,
      errors: 0,
      warnings: open
    },
    observations
  };
}

function healthObservation(code: OntologyHealthResponse["observations"][number]["code"]): OntologyHealthResponse["observations"][number] {
  return {
    code,
    detail: "The backing source schema changed and its mapping requires review before promotion.",
    resourceId: "mapping-vessel-position",
    resourceKind: "source_mapping",
    severity: "warning",
    blocksPublication: false,
    evidence: ["schema-digest"],
    issueId: "issue-schema-change",
    status: "open",
    firstObservedAt: "2026-07-31T00:00:00.000Z",
    lastObservedAt: "2026-07-31T00:00:00.000Z",
    occurrenceCount: 1
  };
}
