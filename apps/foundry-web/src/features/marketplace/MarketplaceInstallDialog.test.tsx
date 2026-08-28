// @vitest-environment happy-dom

import { act, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { createI18n } from "../../i18n";
import { I18nProvider } from "../../i18n/context";
import type { MarketplaceInstallation, MarketplaceProduct, PlatformProjectRecord } from "../../shared/types";
import {
  MarketplaceInstallDialog,
  type MarketplaceLinkedProductConfigurationDraft,
} from "./MarketplaceInstallDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({ children, disabled, onClick, text, type }: {
    children?: ReactNode;
    disabled?: boolean;
    onClick?: () => void;
    text?: string;
    type?: "button" | "submit";
  }) => <button disabled={disabled} onClick={onClick} type={type}>{text ?? children}</button>,
  Callout: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Icon: () => <span aria-hidden="true" />,
  InputGroup: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>
}));

describe("Marketplace installation target", () => {
  it("selects the target project inside the installation job", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const onTargetProjectChange = vi.fn();
    const onInstallationModeChange = vi.fn();

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <MarketplaceInstallDialog
            busy={false}
            inputValues={{ targetProject: "Project one" }}
            installationMode="singleton"
            installationPosition={1}
            installationTotal={1}
            onClose={() => undefined}
            onInputValuesChange={() => undefined}
            onInstallationModeChange={onInstallationModeChange}
            onSubmit={() => undefined}
            onTargetProjectChange={onTargetProjectChange}
            preflight={null}
            product={product()}
            projects={[project("project-one", "Project one"), project("project-two", "Project two")]}
            stores={[]}
            targetProjectId="project-one"
          />
        </I18nProvider>
      );
    });

    const target = container.querySelector<HTMLSelectElement>("select");
    expect(target?.value).toBe("project-one");
    expect(container.querySelector(".marketplace-install-steps")?.textContent)
      .toContain("1General2Inputs3Outputs");
    expect(container.textContent).toContain("Singleton");
    expect(container.textContent).toContain("Lock project");
    act(() => {
      if (!target) return;
      target.value = "project-two";
      target.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onTargetProjectChange).toHaveBeenCalledWith("project-two");
    const mode = container.querySelectorAll<HTMLSelectElement>("select")[1];
    act(() => {
      if (!mode) return;
      mode.value = "bootstrap";
      mode.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onInstallationModeChange).toHaveBeenCalledWith("bootstrap");

    act(() => root.unmount());
  });

  it("applies a published input preset and records default tracking", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const onInputValuesChange = vi.fn();
    const onInputPresetSelectionsChange = vi.fn();
    const presetProduct: MarketplaceProduct = {
      ...product(),
      inputs: [{
        id: "warehouse",
        label: "Warehouse",
        type: "string",
        required: true,
        presetPolicy: {
          method: "overrides",
          allowCustomValues: false,
          defaultPresetId: "primary",
          presets: [
            { id: "primary", label: "Primary warehouse", value: "warehouse-a" },
            { id: "legacy", label: "Legacy warehouse", value: "warehouse-b" }
          ]
        }
      }]
    };

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <MarketplaceInstallDialog
            busy={false}
            inputPresetSelections={{ warehouse: { presetId: "primary" } }}
            inputValues={{ warehouse: "warehouse-a" }}
            installationMode="singleton"
            installationPosition={1}
            installationTotal={1}
            onClose={() => undefined}
            onInputPresetSelectionsChange={onInputPresetSelectionsChange}
            onInputValuesChange={onInputValuesChange}
            onInstallationModeChange={() => undefined}
            onSubmit={() => undefined}
            onTargetProjectChange={() => undefined}
            preflight={null}
            product={presetProduct}
            projects={[project("project-one", "Project one")]}
            stores={[]}
            targetProjectId="project-one"
          />
        </I18nProvider>
      );
    });

    const inputsStep = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.includes("Inputs"),
    );
    act(() => inputsStep?.click());
    const preset = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Preset for Warehouse"]',
    );
    expect(preset?.value).toBe("primary");
    act(() => {
      if (!preset) return;
      preset.value = "legacy";
      preset.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onInputValuesChange).toHaveBeenCalledWith({ warehouse: "warehouse-b" });
    expect(onInputPresetSelectionsChange).toHaveBeenCalledWith({
      warehouse: { presetId: "legacy" },
    });

    act(() => root.unmount());
  });

  it("selects an existing linked-product installation from another project", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const onLinkedProductReferencesChange = vi.fn();
    const onIncludeLinkedProduct = vi.fn();
    const linkedProduct = product();
    linkedProduct.linkedProducts = [{
      source: "same_store",
      upstreamProductId: "ontology-pack",
      upstreamProductName: "Ontology Pack",
      upstreamStoreId: "foundry-store",
      versionRange: "^1.0.0",
      required: true,
      mappings: [],
    }];
    const candidate: MarketplaceInstallation = {
      installationId: "install-external",
      productId: "ontology-pack",
      productName: "Ontology Pack",
      version: "1.2.0",
      projectId: "project-upstream",
      projectName: "Upstream",
      status: "installed",
      installedAt: "2026-08-14T00:00:00.000Z",
      installedBy: "tester",
      inputValues: {},
      generatedDraftIds: [],
    };

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <MarketplaceInstallDialog
            busy={false}
            inputValues={{}}
            installationMode="production"
            installationPosition={1}
            installationTotal={1}
            linkedProductAvailability={[{
              upstreamProductId: "ontology-pack",
              upstreamProductName: "Ontology Pack",
              upstreamStoreId: "foundry-store",
              versionRange: "^1.0.0",
              required: true,
              newInstallationAllowed: true,
              newInstallationVersion: "1.2.0",
              newInstallationMissingInputIds: [],
              candidates: [{
                installation: candidate,
                status: "upgrade_available",
                referenceAllowed: true,
                upgradeAllowed: true,
                upgradeVersion: "1.3.0",
                upgradeMissingInputIds: ["apiKey"],
              }],
            }]}
            onClose={() => undefined}
            onInputValuesChange={() => undefined}
            onInstallationModeChange={() => undefined}
            onIncludeLinkedProduct={onIncludeLinkedProduct}
            onLinkedProductReferencesChange={onLinkedProductReferencesChange}
            onSubmit={() => undefined}
            onTargetProjectChange={() => undefined}
            preflight={null}
            product={linkedProduct}
            projects={[
              project("project-downstream", "Downstream"),
              project("project-upstream", "Upstream"),
            ]}
            stores={[]}
            targetProjectId="project-downstream"
          />
        </I18nProvider>,
      );
    });

    const referenceButton = container.querySelector<HTMLButtonElement>(
      ".marketplace-linked-product-choices button",
    );
    act(() => {
      referenceButton?.click();
    });
    expect(onLinkedProductReferencesChange).toHaveBeenCalledWith([{
      upstreamProductId: "ontology-pack",
      upstreamStoreId: "foundry-store",
      installationId: "install-external",
      projectId: "project-upstream",
    }]);
    const upgradeButton = container.querySelectorAll<HTMLButtonElement>(
      ".marketplace-linked-product-choices button",
    )[1];
    act(() => upgradeButton?.click());
    expect(onIncludeLinkedProduct).toHaveBeenCalledWith(
      expect.objectContaining({ upstreamProductId: "ontology-pack" }),
      expect.objectContaining({
        upgradeVersion: "1.3.0",
        installation: expect.objectContaining({ installationId: "install-external" }),
      }),
    );
    act(() => root.unmount());
  });

  it("configures new mandatory inputs for an included linked-product upgrade", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const onApplyLinkedProductConfiguration = vi.fn();
    const downstream = product();
    downstream.linkedProducts = [{
      source: "same_store",
      upstreamProductId: "ontology-pack",
      upstreamProductName: "Ontology Pack",
      upstreamStoreId: "foundry-store",
      versionRange: "^1.0.0",
      required: true,
      mappings: [],
    }];
    const upstream: MarketplaceProduct = {
      ...product(),
      productId: "ontology-pack",
      name: "Ontology Pack",
      version: "1.3.0",
      inputs: [{
        id: "apiKey",
        label: "API key",
        description: "Credential reference used by the upgraded pipeline.",
        type: "string",
        required: true,
      }],
    };
    const source: MarketplaceInstallation = {
      installationId: "install-upstream",
      productId: "ontology-pack",
      productName: "Ontology Pack",
      version: "1.2.0",
      projectId: "project-upstream",
      projectName: "Upstream",
      status: "installed",
      installedAt: "2026-08-14T00:00:00.000Z",
      installedBy: "tester",
      inputValues: {},
      generatedDraftIds: [],
    };
    const availability = {
      upstreamProductId: "ontology-pack",
      upstreamProductName: "Ontology Pack",
      upstreamStoreId: "foundry-store",
      versionRange: "^1.0.0",
      required: true,
      newInstallationAllowed: true,
      newInstallationVersion: "1.3.0",
      newInstallationMissingInputIds: ["apiKey"],
      candidates: [{
        installation: source,
        status: "upgrade_available" as const,
        referenceAllowed: true,
        upgradeAllowed: true,
        upgradeVersion: "1.3.0",
        upgradeMissingInputIds: ["apiKey"],
      }],
    };

    function Harness() {
      const [configuration, setConfiguration] = useState<MarketplaceLinkedProductConfigurationDraft>({
        availability,
        candidate: availability.candidates[0],
        product: upstream,
        sourceInstallation: source,
        projectId: "project-upstream",
        projectName: "Upstream",
        installationMode: "production" as const,
        target: {},
        inputValues: { apiKey: "" },
        inputPresetSelections: {},
      });
      return (
        <I18nProvider value={createI18n("en-US")}>
          <MarketplaceInstallDialog
            batchProductIds={["ontology-pack"]}
            busy={false}
            inputValues={{}}
            installationMode="production"
            installationPosition={1}
            installationTotal={2}
            linkedProductAvailability={[availability]}
            linkedProductConfiguration={configuration}
            onApplyLinkedProductConfiguration={onApplyLinkedProductConfiguration}
            onClose={() => undefined}
            onInputValuesChange={() => undefined}
            onInstallationModeChange={() => undefined}
            onLinkedProductConfigurationChange={setConfiguration}
            onSubmit={() => undefined}
            onTargetProjectChange={() => undefined}
            preflight={null}
            product={downstream}
            projects={[
              project("project-downstream", "Downstream"),
              project("project-upstream", "Upstream"),
            ]}
            stores={[]}
            targetProjectId="project-downstream"
          />
        </I18nProvider>
      );
    }

    act(() => root.render(<Harness />));
    expect(container.textContent).toContain("Configure Ontology Pack inputs");
    expect(container.textContent).toContain("Upgrade 1.2.0 to 1.3.0 in Upstream");
    const apply = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Apply to installation job",
    );
    expect(apply?.disabled).toBe(true);
    const apiKey = container.querySelector<HTMLInputElement>('input[aria-label="API key"]');
    act(() => {
      if (!apiKey) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")
        ?.set?.call(apiKey, "secret-ref");
      apiKey.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const enabledApply = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Apply to installation job",
    );
    expect(enabledApply?.disabled).toBe(false);
    act(() => enabledApply?.click());
    expect(onApplyLinkedProductConfiguration).toHaveBeenCalledOnce();
    act(() => root.unmount());
  });

  it("surfaces aggregate Ontology entity limit blockers for a linked installation job", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <MarketplaceInstallDialog
            batchPreflight={{
              ok: false,
              status: "blocked",
              projectId: "project-one",
              productIds: ["starter", "ontology-pack"],
              items: [],
              issues: [{
                code: "ontology_entity_limit_exceeded",
                entityKind: "object_type",
                count: 501,
                limit: 500,
                message: "Marketplace installation job contains 501 Object Types; the supported limit is 500.",
              }],
              ontologyEntityBudget: {
                counts: {
                  object_type: 501,
                  shared_property_type: 0,
                  link_type: 0,
                  action_type: 0,
                  interface: 0,
                },
                limits: {
                  object_type: 500,
                  shared_property_type: 500,
                  link_type: 500,
                  action_type: 750,
                  interface: 200,
                },
              },
            }}
            busy={false}
            inputValues={{}}
            installationMode="production"
            installationPosition={1}
            installationTotal={2}
            onClose={() => undefined}
            onInputValuesChange={() => undefined}
            onInstallationModeChange={() => undefined}
            onSubmit={() => undefined}
            onTargetProjectChange={() => undefined}
            preflight={null}
            product={product()}
            projects={[project("project-one", "Project one")]}
            stores={[]}
            targetProjectId="project-one"
          />
        </I18nProvider>,
      );
    });

    const inputsStep = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.includes("Inputs"),
    );
    act(() => inputsStep?.click());
    expect(container.textContent).toContain("Resolve blocking errors for every product");
    expect(container.textContent).toContain("501 Object Types");
    expect(container.textContent).toContain("limit is 500");
    act(() => root.unmount());
  });

});

function project(projectId: string, name: string): PlatformProjectRecord {
  return {
    projectId,
    name,
    portfolio: "",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-07-01T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-01T00:00:00.000Z",
    updatedBy: "tester",
    tags: [],
    members: []
  };
}

function product(): MarketplaceProduct {
  return {
    productId: "starter",
    storeId: "foundry-store",
    name: "Starter",
    summary: "Starter",
    description: "Starter",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    installationMode: "singleton",
    icon: "applications",
    tags: [],
    updatedAt: "2026-07-01T00:00:00.000Z",
    builder: "Foundry",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [],
    changelog: []
  };
}
