// @vitest-environment happy-dom

import { act, type InputHTMLAttributes, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { createI18n } from "../../i18n";
import { I18nProvider } from "../../i18n/context";
import type { MarketplaceProduct, PlatformProjectRecord } from "../../shared/types";
import { MarketplaceInstallDialog } from "./MarketplaceInstallDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({ text, type }: { text?: string; type?: "button" | "submit" }) =>
    <button type={type}>{text}</button>,
  Callout: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Icon: () => <span aria-hidden="true" />,
  InputGroup: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>
}));

test("offers only compatible Ontology object bindings after preflight", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const onInputValuesChange = vi.fn();

  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MarketplaceInstallDialog
          busy={false}
          inputValues={{}}
          installationMode="production"
          installationPosition={1}
          installationTotal={1}
          onClose={() => undefined}
          onInputValuesChange={onInputValuesChange}
          onInstallationModeChange={() => undefined}
          onSubmit={() => undefined}
          onTargetProjectChange={() => undefined}
          preflight={preflight()}
          product={product()}
          projects={[project()]}
          stores={[]}
          targetProjectId="project-one"
        />
      </I18nProvider>
    );
  });
  act(() => {
    container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

  const objectSelect = [...container.querySelectorAll<HTMLSelectElement>("select")]
    .find((select) => select.textContent?.includes("CompatibleInspection"));
  expect(objectSelect).toBeDefined();
  expect(objectSelect?.querySelector('option[value="WrongInspection"]')?.hasAttribute("disabled"))
    .toBe(true);
  act(() => {
    if (!objectSelect) return;
    objectSelect.value = "CompatibleInspection";
    objectSelect.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(onInputValuesChange).toHaveBeenCalledWith({
    "ontology-object:Inspection": "CompatibleInspection"
  });
  act(() => root.unmount());
});

function preflight() {
  return {
    ok: false,
    status: "blocked" as const,
    productId: "starter",
    projectId: "project-one",
    transition: { operation: "install" as const, toVersion: "1.0.0" },
    issues: [{
      code: "missing_ontology_object_binding" as const,
      inputId: "ontology-object:Inspection",
      message: "Binding required."
    }],
    dataSourceOptions: [],
    ontologyObjectOptions: [{
      inputId: "ontology-object:Inspection",
      candidates: [
        { objectTypeId: "CompatibleInspection", label: "Compatible", status: "ready" as const },
        { objectTypeId: "WrongInspection", label: "Wrong", status: "incompatible" as const }
      ]
    }],
    dataSourceResolutions: []
  };
}

function product(): MarketplaceProduct {
  return {
    productId: "starter",
    storeId: "local",
    name: "Starter",
    summary: "Starter",
    description: "Starter",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "applications",
    tags: [],
    updatedAt: "2026-07-30T00:00:00.000Z",
    builder: "Foundry",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [{
      id: "ontology-object:Inspection",
      label: "Inspection object",
      type: "ontology_object",
      required: true,
      ontologyObjectDependency: {
        sourceObjectTypeId: "Inspection",
        requiredProperties: [{ id: "inspectionId", type: "string" }]
      }
    }],
    changelog: []
  };
}

function project(): PlatformProjectRecord {
  return {
    projectId: "project-one",
    name: "Project one",
    portfolio: "",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-07-30T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-30T00:00:00.000Z",
    updatedBy: "tester",
    tags: [],
    members: []
  };
}
