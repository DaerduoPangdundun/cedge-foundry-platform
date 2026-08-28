// @vitest-environment happy-dom

import { act, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MarketplaceCatalogResponse, MarketplaceProduct } from "../../../../shared/types";
import { apiGet } from "../../../../shared/api";
import { createI18n } from "../../../../i18n";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import { WorkflowLineageMarketplacePanel } from "./WorkflowLineageMarketplacePanel";

vi.mock("../../../../shared/api", () => ({ apiGet: vi.fn() }));

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    children,
    icon: _icon,
    minimal: _minimal,
    small: _small,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: string; minimal?: boolean; small?: boolean; text?: ReactNode }) => (
    <button type="button" {...props}>{text ?? children}</button>
  ),
  Callout: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Checkbox: ({
    checked,
    label,
    onChange,
    ...props
  }: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }) => (
    <label>
      <input type="checkbox" checked={checked} onChange={onChange} {...props} />
      {label}
    </label>
  ),
  HTMLSelect: ({ children, fill: _fill, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) => (
    <select {...props}>{children}</select>
  ),
  Icon: ({ icon }: { icon: string }) => <span data-icon={icon} />,
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkflowLineageMarketplacePanel", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    vi.mocked(apiGet).mockReset();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("limits the picker to local stores and audits a selected product against graph nodes", async () => {
    vi.mocked(apiGet).mockResolvedValue(catalogResponse());
    const onGraphNodesSelect = vi.fn();
    const onRestoreNodes = vi.fn();

    await act(async () => {
      root.render(
        <WorkflowLineageMarketplacePanel
          currentProjectId="project-1"
          graphNodes={[ontologyNode("ontology-Order", "Order", "Order")]}
          hiddenNodeIdSet={new Set()}
          i18n={createI18n("en-US")}
          onClose={vi.fn()}
          onGraphNodesSelect={onGraphNodesSelect}
          onRestoreNodes={onRestoreNodes}
        />
      );
    });

    expect(apiGet).toHaveBeenCalledWith("/api/marketplace?includeInstallations=false&projectId=project-1");
    expect(container.textContent).toContain("Foundry Platform Starter Kit");
    expect(container.textContent).not.toContain("Remote store product");

    const checkbox = container.querySelector<HTMLInputElement>("input[type='checkbox']");
    expect(checkbox).not.toBeNull();
    await act(async () => checkbox?.click());

    expect(container.textContent).toContain("1 of 1 package resources are on the graph");
    expect(container.textContent).toContain("Complete");
    const addButton = findButton("Add all 1 nodes to graph");
    await act(async () => addButton.click());
    expect(onGraphNodesSelect).toHaveBeenCalledWith(["ontology-Order"]);
    expect(onRestoreNodes).not.toHaveBeenCalled();
  });

  it("restores hidden package nodes without inventing unavailable resources", async () => {
    vi.mocked(apiGet).mockResolvedValue(catalogResponse());
    const onGraphNodesSelect = vi.fn();
    const onRestoreNodes = vi.fn();

    await act(async () => {
      root.render(
        <WorkflowLineageMarketplacePanel
          currentProjectId="project-1"
          graphNodes={[ontologyNode("ontology-Order", "Order", "Order")]}
          hiddenNodeIdSet={new Set(["ontology-Order"])}
          i18n={createI18n("en-US")}
          onClose={vi.fn()}
          onGraphNodesSelect={onGraphNodesSelect}
          onRestoreNodes={onRestoreNodes}
        />
      );
    });
    const checkbox = container.querySelector<HTMLInputElement>("input[type='checkbox']");
    await act(async () => checkbox?.click());
    expect(container.textContent).toContain("1 of 1 package resources are on the graph");

    await act(async () => findButton("Add all 1 nodes to graph").click());
    expect(onRestoreNodes).toHaveBeenCalledWith(["ontology-Order"]);
    expect(onGraphNodesSelect).not.toHaveBeenCalled();
  });

  it("surfaces a rate limit with a localized retry action", async () => {
    const rateLimited = Object.assign(new Error("too many requests, please try again later"), { status: 429 });
    vi.mocked(apiGet)
      .mockRejectedValueOnce(rateLimited)
      .mockResolvedValueOnce(catalogResponse());

    await act(async () => {
      root.render(
        <WorkflowLineageMarketplacePanel
          currentProjectId="project-1"
          graphNodes={[]}
          hiddenNodeIdSet={new Set()}
          i18n={createI18n("en-US")}
          onClose={vi.fn()}
          onGraphNodesSelect={vi.fn()}
          onRestoreNodes={vi.fn()}
        />
      );
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Marketplace requests are temporarily rate-limited");
    const retry = findButton("Retry");
    await act(async () => {
      retry.click();
      await Promise.resolve();
    });
    expect(apiGet).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Foundry Platform Starter Kit");
  });

  function findButton(label: string): HTMLButtonElement {
    const button = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((candidate) => candidate.textContent === label);
    if (!button) throw new Error(`button not found: ${label}`);
    return button;
  }
});

function catalogResponse(): MarketplaceCatalogResponse {
  return {
    generatedAt: "2026-08-01T00:00:00.000Z",
    installations: [],
    kind: "marketplace_catalog",
    ok: true,
    products: [
      product("starter-kit", "local-store"),
      product("remote-product", "remote-store", "Remote store product")
    ],
    root: "project-1",
    stores: [
      { kind: "local", name: "Foundry Platform Store", productCount: 1, storeId: "local-store" } as never,
      { kind: "remote", name: "Remote Store", productCount: 1, storeId: "remote-store" } as never
    ]
  };
}

function product(productId: string, storeId: string, name = "Foundry Platform Starter Kit"): MarketplaceProduct {
  return {
    builder: "test",
    category: "test",
    changelog: [],
    content: {
      actionTypes: [],
      codeTemplates: [],
      dataSources: [],
      functions: [],
      ontologyObjects: [{
        datasourceMode: "none",
        definition: { id: "Order", apiName: "Order", displayName: "Order" } as never
      }],
      scenarios: [],
      toolboxes: [],
      workshopModules: []
    },
    description: "Test product",
    icon: "cube",
    inputs: [{
      id: "order-input",
      label: "Order",
      ontologyObjectDependency: { requiredProperties: [], sourceObjectTypeId: "Order" },
      required: true,
      type: "ontology_object"
    }],
    name,
    productId,
    releaseChannel: "stable",
    storeId,
    summary: "Test product",
    tags: [],
    updatedAt: "2026-08-01T00:00:00.000Z",
    version: "0.1.0"
  };
}

function ontologyNode(id: string, label: string, resourceId: string): WorkflowLineageNode {
  return {
    branchState: "live",
    icon: "cube",
    id,
    kind: "ontology",
    label,
    payload: { id: resourceId },
    provenance: { confidence: "declared", diagnostics: [], sourceContract: "test" },
    resourceId,
    status: "ready",
    subtitle: "ontology",
    x: 0,
    y: 0
  };
}
