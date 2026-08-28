// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import { ChecksPanel, pipelineCheckDetailItems } from "./ChecksPanel";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon }),
  Intent: {
    DANGER: "danger",
    PRIMARY: "primary",
    SUCCESS: "success",
    WARNING: "warning"
  },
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

describe("ChecksPanel", () => {
  it("splits semicolon-delimited governance detail into readable items", () => {
    expect(pipelineCheckDetailItems("A; B; ; C")).toEqual(["A", "B", "C"]);
  });

  it("opens a focused detail panel instead of putting all governance text in the card", () => {
    renderChecksPanel();

    const buttons = Array.from(container?.querySelectorAll(".pipeline-checks__list button") ?? []);
    const inputButton = buttons.find((button) => button.textContent?.includes("Input bindings")) as HTMLButtonElement | undefined;

    expect(inputButton).toBeInstanceOf(HTMLButtonElement);
    expect(inputButton?.textContent).toContain("1 inputs, 0 unresolved");

    act(() => {
      inputButton?.click();
    });

    const detail = container?.querySelector(".pipeline-checks-detail");

    expect(inputButton?.getAttribute("aria-selected")).toBe("true");
    expect(detail?.getAttribute("aria-label")).toBe("Input bindings");
    expect(detail?.textContent).toContain("1 inputs, 0 unresolved");
  });

  it("reports an incomplete output as partial instead of ready", () => {
    renderChecksPanel([{
      id: "output-1",
      kind: "output",
      status: "partial"
    }]);

    const buttons = Array.from(container?.querySelectorAll(".pipeline-checks__list button") ?? []);
    const outputButton = buttons.find((button) => button.textContent?.includes("Output readiness"));

    expect(outputButton?.textContent).toContain("partial");
    expect(outputButton?.textContent).not.toContain("ready");
  });
});

function renderChecksPanel(graphNodes: unknown[] = []) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <ChecksPanel
        dataConnection={{
          configuration: {
            validation: {
              ok: true,
              warnings: []
            }
          },
          gaps: [],
          governance: {
            credentialStorage: "Runtime env only; No browser storage",
            writebackPolicy: "disabled; governed proposals required"
          },
          sources: [{ id: "source-1" }],
          syncs: [{ id: "sync-1" }]
        } as never}
        dataConnectionInputs={[{ sourceId: "source-1", syncIds: ["sync-1"] }]}
        graphNodes={graphNodes as never}
        i18n={testI18n()}
      />
    );
  });
}

function testI18n(): I18nApi {
  return {
    number: (value: number) => String(value),
    status: (value?: string | boolean) => String(value ?? ""),
    t: (key: string, params?: Record<string, unknown>) => {
      if (key === "pipeline.check.proposals") return "Proposals";
      if (key === "pipeline.check.description") return "Checks decide deployment readiness.";
      if (key === "pipeline.check.registryValidation") return "Registry validation";
      if (key === "pipeline.check.inputBindings") return "Input bindings";
      if (key === "pipeline.check.inputBindingsDetail") return `${params?.inputs} inputs, ${params?.unresolved} unresolved`;
      if (key === "pipeline.check.graphIntegrity") return "Graph integrity";
      if (key === "pipeline.check.graphIntegrityDetail") return `${params?.nodes} nodes, ${params?.edges} edges, ${params?.invalid} invalid`;
      if (key === "pipeline.check.outputReadiness") return "Output readiness";
      if (key === "pipeline.check.outputReadinessDetail") return `${params?.outputs} outputs, ${params?.blocked} blocked`;
      if (key === "pipeline.check.buildProfile") return "Build profile";
      if (key === "pipeline.check.buildProfileMissing") return "Missing build profile";
      if (key === "pipeline.check.warningsCount") return `${params?.count} warnings`;
      if (key === "pipeline.check.gapsCount") return `${params?.count} gaps`;
      return key;
    }
  } as I18nApi;
}
