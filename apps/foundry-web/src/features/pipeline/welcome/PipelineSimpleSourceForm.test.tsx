// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { DataConnectionSourceType } from "#shared/data-connection";
import type { I18nApi } from "../../../i18n";
import { PipelineSimpleSourceForm } from "./PipelineSimpleSourceForm";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({ children, disabled, loading, onClick }: { children?: ReactNode; disabled?: boolean; loading?: boolean; onClick?: () => void }) =>
    createElement("button", { disabled: disabled || loading, onClick, type: "button" }, children),
  Callout: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
  FormGroup: ({ children, label }: { children?: ReactNode; label?: ReactNode }) => createElement("label", null, label, children),
  HTMLSelect: ({ children, fill: _fill, ...props }: { children?: ReactNode; fill?: boolean; value?: string; onChange?: (event: Event) => void }) =>
    createElement("select", props, children),
  InputGroup: ({ value, onChange, type }: { value?: string; onChange?: (event: Event) => void; type?: string }) =>
    createElement("input", { onChange, type, value })
}));

vi.mock("../../data-connection/shared/services/dataConnectionClient", () => ({
  createDataConnectionSource: vi.fn(),
  rotateDataConnectionSourceCredential: vi.fn()
}));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

it("switches source types without collapsing the Builder form", () => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => root?.render(
    <PipelineSimpleSourceForm
      i18n={i18n()}
      locationPath="/pipelines"
      projectId="project-1"
      sourceTypes={sourceTypes()}
      onCancel={vi.fn()}
      onCreated={vi.fn()}
    />
  ));

  const select = container.querySelector("select");
  expect(select).not.toBeNull();
  act(() => {
    (select as HTMLSelectElement).value = "windchill-wrs";
    select?.dispatchEvent(new Event("change", { bubbles: true }));
  });

  expect(container.textContent).toContain("Windchill base URL");
  expect(container.textContent).not.toContain("MATLAB connector service URL");
  expect(Array.from(container.querySelectorAll("button")).some((button) => button.textContent === "Create source")).toBe(true);
});

function sourceTypes(): DataConnectionSourceType[] {
  return [
    {
      ...sourceType("matlab-engine", "MATLAB Engine", "MATLAB connector service URL"),
      configuration: configuration("serviceEndpoint", "MATLAB connector service URL")
    },
    {
      ...sourceType("windchill-wrs", "PTC Windchill WRS/OData", "Windchill base URL"),
      configuration: {
        ...configuration("endpoint", "Windchill base URL"),
        fields: [
          { key: "endpoint", label: "Windchill base URL", type: "string", required: true },
          { key: "apiRoot", label: "WRS API root", type: "string", required: true, defaultValue: "/Windchill/servlet/odata" }
        ]
      }
    }
  ] as DataConnectionSourceType[];
}

function sourceType(id: string, name: string, label: string): DataConnectionSourceType {
  return {
    id,
    name,
    family: "test",
    protocol: "REST",
    status: "beta",
    description: "",
    icon: "database",
    capabilities: [],
    workerSupport: ["foundry_worker"],
    setupRequirements: [],
    creationAvailability: "wizard",
    runtimeAvailability: "executable",
    configuration: configuration("endpoint", label)
  } as DataConnectionSourceType;
}

function configuration(key: string, label: string) {
  return {
    version: "2",
    connectionModes: ["direct" as const],
    defaultConnectionMode: "direct" as const,
    fields: [{ key, label, type: "string" as const, required: true }],
    credentialModes: [{ id: "basic", label: "Username and password", fields: [] }]
  };
}

function i18n(): I18nApi {
  const messages: Record<string, string> = {
    "pipeline.sourceConfig.type": "Source type",
    "pipeline.sourceConfig.name": "Source name",
    "pipeline.sourceConfig.required": "Required",
    "pipeline.sourceConfig.create": "Create source",
    "pipeline.sourceConfig.none": "No source type",
    "common.cancel": "Cancel"
  };
  return { locale: "en-US", number: String, status: String, t: (key: string) => messages[key] ?? key } as unknown as I18nApi;
}
