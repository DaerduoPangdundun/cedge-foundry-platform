// @vitest-environment happy-dom

import { act } from "react";
import type {
  ButtonHTMLAttributes,
  ComponentProps,
  HTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { LinkType, OntologyRegistryResponse, ValueType } from "../../../shared/types";
import { OntologyAuxiliaryResourceEditor } from "./OntologyAuxiliaryResourceEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  const Button = ({
    alignText: _alignText,
    children,
    fill: _fill,
    icon: _icon,
    intent: _intent,
    loading: _loading,
    minimal: _minimal,
    outlined: _outlined,
    rightIcon: _rightIcon,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown> & { text?: ReactNode }) =>
    React.createElement("button", props, text ?? children);
  const Callout = ({ children, intent: _intent, ...props }: HTMLAttributes<HTMLDivElement> & { intent?: unknown }) =>
    React.createElement("div", props, children);
  const Checkbox = ({
    children,
    label,
    ...props
  }: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }) =>
    React.createElement("label", null, React.createElement("input", { type: "checkbox", ...props }), label ?? children);
  const FormGroup = ({
    children,
    label,
    labelFor: _labelFor,
    helperText,
    intent: _intent
  }: HTMLAttributes<HTMLDivElement> & { label?: ReactNode; labelFor?: string; helperText?: ReactNode; intent?: unknown }) =>
    React.createElement("label", null, label, children, helperText ? React.createElement("small", { role: "alert" }, helperText) : null);
  const HTMLSelect = ({
    children,
    fill: _fill,
    options,
    ...props
  }: SelectHTMLAttributes<HTMLSelectElement> & {
    fill?: boolean;
    options?: Array<string | { label: string; value: string }>;
  }) => React.createElement("select", props, options?.map((option) => {
    const value = typeof option === "string" ? option : option.value;
    const label = typeof option === "string" ? option : option.label;
    return React.createElement("option", { key: value, value }, label);
  }) ?? children);
  const Icon = ({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) =>
    React.createElement("span", { "data-icon": icon, ...props });
  const InputGroup = ({ fill: _fill, leftIcon: _leftIcon, ...props }: InputHTMLAttributes<HTMLInputElement> & { fill?: boolean; leftIcon?: string }) =>
    React.createElement("input", props);
  const Tag = ({ children }: { children?: ReactNode }) => React.createElement("span", null, children);
  const TextArea = ({ fill: _fill, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { fill?: boolean }) =>
    React.createElement("textarea", props);
  return { Button, Callout, Checkbox, FormGroup, HTMLSelect, Icon, InputGroup, Tag, TextArea };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  vi.unstubAllGlobals();
  root = undefined;
  container = undefined;
});

describe("OntologyAuxiliaryResourceEditor", () => {
  it("edits Link Types in the dedicated four-step wizard and requires authoritative impact", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      ok: true,
      kind: "ontology_link_change_impact",
      status: "no_change",
      baselineDigest: "baseline",
      candidateDigest: "candidate",
      changes: [],
      summary: {
        changeCount: 0,
        highestSeverity: "none",
        breaking: false,
        requiresObjectIndexRematerialization: false,
        requiresRuntimeRelationshipRebuild: false,
        publishable: true,
        blockers: [],
        warnings: []
      }
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    })));
    renderEditor();

    expect(container?.textContent).toContain("Edit link type");
    expect(container?.textContent).toContain("Relationship type");
    expect(container?.textContent).toContain("Link resources");
    expect(container?.textContent).toContain("Link type names");
    expect(container?.textContent).toContain("Save location");

    clickButton("Next");
    clickButton("Next");
    const sideSections = [...(container?.querySelectorAll<HTMLElement>(".ontology-link-side-metadata section") ?? [])];
    expect(sideSections).toHaveLength(2);
    for (const section of sideSections) {
      expect(section.querySelectorAll<HTMLInputElement>("input")[2]?.disabled).toBe(true);
    }
    clickButton("Next");
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const idInput = container?.querySelector<HTMLInputElement>("#ontology-link-wizard-id");
    expect(idInput?.value).toBe("asset-work-order");
    expect(idInput?.disabled).toBe(true);
    expect(container?.querySelector<HTMLInputElement>("#ontology-link-wizard-api-name")?.disabled).toBe(true);
    expect(container?.textContent).toContain("Save draft");
    expect(container?.textContent).toContain("The published link type is not modified directly.");
    expect(container?.textContent).toContain("Published contract impact");
    expect(container?.textContent).toContain("No published Link Type fields have changed.");
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    expect(container?.querySelector<HTMLSelectElement>("#ontology-link-wizard-project")?.disabled).toBe(true);
  });

  it("preserves registry-managed one-to-many links instead of presenting a fabricated dataset join", () => {
    renderEditor(registryNativeLinkType());

    expect(container?.textContent).toContain("Keep existing mapping");
    expect(container?.textContent).toContain("The published cardinality and mapping stay unchanged.");
    const cardinality = container?.querySelector<HTMLSelectElement>("#ontology-link-wizard-cardinality");
    expect(cardinality?.value).toBe("one_to_many");
    expect(cardinality?.disabled).toBe(true);
    expect(cardinality?.selectedOptions[0]?.textContent).toBe("One-to-many");
    expect(buttonByLabel("Next")?.disabled).toBe(false);

    clickButton("Next");
    expect(container?.textContent).toContain("Source and target object types are governed by the existing registry mapping");
    expect(container?.querySelector<HTMLSelectElement>("#ontology-link-wizard-from")?.value).toBe("Asset");
    expect(container?.querySelector<HTMLSelectElement>("#ontology-link-wizard-from")?.disabled).toBe(true);
    expect(container?.querySelector<HTMLSelectElement>("#ontology-link-wizard-to")?.value).toBe("WorkOrder");
    expect(container?.querySelector<HTMLSelectElement>("#ontology-link-wizard-to")?.disabled).toBe(true);
    expect(container?.querySelector("#ontology-link-wizard-datasource")).toBeNull();
    expect(buttonByLabel("Next")?.disabled).toBe(false);

    clickButton("Next");
    expect(container?.textContent).toContain("Set a plural display name for this side because its cardinality is many.");
    expect(container?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')).not.toBeNull();
  });

  it("creates a Link Type draft in the project selected on the save step", async () => {
    const onSubmit = vi.fn(async () => undefined);
    renderCreateEditor(onSubmit);

    clickButton("Next");
    changeSelect("#ontology-link-wizard-to", "WorkOrder");
    changeSelect("#ontology-link-wizard-source-property", "workOrderId");
    clickButton("Next");
    changeInput("#ontology-link-wizard-label", "Asset work orders");
    clickButton("Next");
    changeInput("#ontology-link-wizard-id", "asset-work-orders");
    changeInput("#ontology-link-wizard-api-name", "assetWorkOrders");

    const projectSelect = container?.querySelector<HTMLSelectElement>("#ontology-link-wizard-project");
    expect(projectSelect?.disabled).toBe(false);
    expect(projectSelect?.value).toBe("project-1");

    changeSelect("#ontology-link-wizard-project", "project-2");
    expect(container?.querySelector<HTMLSelectElement>("#ontology-link-wizard-project")?.value).toBe("project-2");
    expect(container?.textContent).toContain("Planning");

    await act(async () => {
      clickButton("Create draft");
      await Promise.resolve();
    });

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      payload: expect.objectContaining({
        projectId: "project-2",
        projectBinding: expect.objectContaining({
          projectId: "project-2",
          resourceName: "Planning",
          source: "ontology-link-wizard"
        }),
        links: [
          expect.objectContaining({
            projectId: "project-2",
            projectBinding: expect.objectContaining({
              projectId: "project-2",
              resourceName: "Planning",
              source: "ontology-link-wizard"
            })
          })
        ]
      })
    }));
  });

  it("creates an unbound Shared Property through the official three-step project-scoped flow", async () => {
    const onSubmit = vi.fn(async () => undefined);
    renderSharedPropertyCreateEditor(onSubmit);

    expect(container?.textContent).toContain("Metadata");
    expect(container?.textContent).toContain("Configure");
    expect(container?.textContent).toContain("Save location");
    expect(container?.querySelector<HTMLInputElement>("#ontology-shared-property-label")?.value).toBe("");
    expect(buttonByLabel("Next")?.disabled).toBe(true);
    changeInput("#ontology-shared-property-label", "Lifecycle status");
    changeInput("#ontology-shared-property-id", "shared-property:lifecycleStatus");
    changeInput("#ontology-shared-property-api-name", "lifecycleStatus");
    clickButton("Next");

    const requiredCheckbox = Array.from(container?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? [])
      .find((input) => input.parentElement?.textContent?.includes("Required"));
    expect(requiredCheckbox).toBeDefined();
    act(() => requiredCheckbox?.click());
    clickButton("Next");

    const projectSelect = container?.querySelector<HTMLSelectElement>("#ontology-shared-property-project");
    expect(projectSelect?.disabled).toBe(false);
    changeSelect("#ontology-shared-property-project", "project-2");
    expect(container?.textContent).toContain("Planning");

    await act(async () => {
      clickButton("Create draft");
      await Promise.resolve();
    });

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      payload: expect.objectContaining({
        projectId: "project-2",
        projectBinding: expect.objectContaining({
          projectId: "project-2",
          resourceName: "Planning",
          source: "ontology-shared-property-wizard"
        }),
        sharedProperties: [
          expect.objectContaining({
            objectTypeIds: [],
            propertyIds: [],
            required: true,
            projectId: "project-2",
            projectBinding: expect.objectContaining({
              projectId: "project-2",
              source: "ontology-shared-property-wizard"
            })
          })
        ]
      })
    }));
  });

  it("filters Shared Property Value Types by the configured base type", () => {
    const testRegistry = {
      ...registry(),
      valueTypes: [{
        id: "value-type:status",
        apiName: "status",
        label: "Status",
        description: "String status",
        baseType: "text",
        version: "1.0.0",
        constraints: [],
        usedByProperties: [],
        status: "ready"
      }, {
        id: "value-type:amount",
        apiName: "amount",
        label: "Amount",
        description: "Numeric amount",
        baseType: "double",
        version: "1.0.0",
        constraints: [],
        usedByProperties: [],
        status: "ready"
      }] as ValueType[]
    };
    renderSharedPropertyCreateEditor(vi.fn(async () => undefined), testRegistry);
    changeInput("#ontology-shared-property-label", "Lifecycle status");
    changeInput("#ontology-shared-property-id", "shared-property:lifecycleStatus");
    changeInput("#ontology-shared-property-api-name", "lifecycleStatus");
    clickButton("Next");

    const valueTypeSelect = container?.querySelector<HTMLSelectElement>("#ontology-shared-property-value-type");
    expect(Array.from(valueTypeSelect?.options ?? []).map((option) => option.value)).toEqual(["", "value-type:status"]);
    changeSelect("#ontology-shared-property-type", "double");
    expect(Array.from(valueTypeSelect?.options ?? []).map((option) => option.value)).toEqual(["", "value-type:amount"]);
  });

  it("creates a Group through metadata, explicit object selection, and project location", async () => {
    const onSubmit = vi.fn(async () => undefined);
    renderGroupCreateEditor(onSubmit);

    expect(container?.textContent).toContain("Object types");
    expect(container?.textContent).toContain("Save location");
    changeInput("#ontology-group-label", "Operations");
    changeInput("#ontology-group-id", "operations");
    changeInput("#ontology-group-api-name", "operations");
    clickButton("Next");

    const objectCheckboxes = Array.from(container?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? [])
      .filter((input) => input.parentElement?.parentElement?.textContent?.includes("Asset")
        || input.parentElement?.parentElement?.textContent?.includes("Work order"));
    expect(objectCheckboxes).toHaveLength(2);
    expect(objectCheckboxes.every((input) => !input.checked)).toBe(true);
    act(() => objectCheckboxes[0]?.click());
    expect(container?.textContent).toContain("1 object types selected");

    clickButton("Next");
    changeSelect("#ontology-group-project", "project-2");
    await act(async () => {
      clickButton("Create draft");
      await Promise.resolve();
    });

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      payload: expect.objectContaining({
        projectId: "project-2",
        projectBinding: expect.objectContaining({
          projectId: "project-2",
          source: "ontology-group-wizard"
        }),
        groups: [expect.objectContaining({
          objectTypeIds: ["Asset"],
          projectId: "project-2"
        })]
      })
    }));
  });

  it("creates a Value Type through the space-scoped four-step flow", async () => {
    const onSubmit = vi.fn(async (
      _draft: Parameters<NonNullable<ComponentProps<typeof OntologyAuxiliaryResourceEditor>["onSubmit"]>>[0]
    ) => undefined);
    renderValueTypeCreateEditor(onSubmit);

    expect(container?.textContent).toContain("Constraints");
    expect(container?.textContent).toContain("Preview");
    expect(container?.textContent).toContain("Save location");
    changeInput("#ontology-value-type-label", "Asset status");
    changeInput("#ontology-value-type-id", "value-type:assetStatus");
    changeInput("#ontology-value-type-api-name", "assetStatus");
    clickButton("Next");
    clickButton("Next");
    clickButton("Next");

    expect(container?.textContent).toContain("space-operations");
    expect(container?.querySelector("#ontology-group-project")).toBeNull();
    await act(async () => {
      clickButton("Create draft");
      await Promise.resolve();
    });

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      payload: expect.objectContaining({
        projectId: "project-1",
        valueTypes: [expect.objectContaining({
          spaceId: "space-operations"
        })]
      })
    }));
    const submittedPayload = onSubmit.mock.calls[0]?.[0].payload as { valueTypes?: Array<Record<string, unknown>> };
    const submittedValueType = submittedPayload.valueTypes?.[0] ?? {};
    expect(submittedValueType.projectId).toBeUndefined();
    expect(submittedValueType.projectBinding).toBeUndefined();
    expect(submittedValueType.visibility).toBeUndefined();
  });

  it("creates Ontology as Code without fabricated repository paths or imports", async () => {
    const onSubmit = vi.fn(async () => undefined);
    renderOntologyCodeCreateEditor(onSubmit);

    expect(container?.querySelector<HTMLInputElement>("#ontology-code-label")?.value).toBe("");
    expect(buttonByLabel("Next")?.disabled).toBe(true);
    changeInput("#ontology-code-label", "Operations ontology code");
    changeInput("#ontology-code-id", "ontology-as-code:operations");
    changeInput("#ontology-code-api-name", "operationsOntologyCode");
    clickButton("Next");
    expect(container?.querySelector<HTMLInputElement>("#ontology-code-repository-id")?.value).toBe("");
    expect(container?.querySelector<HTMLInputElement>("#ontology-code-file-paths")?.value).toBe("");
    expect(buttonByLabel("Next")?.disabled).toBe(true);

    changeInput("#ontology-code-repository-id", "operations-ontology");
    changeInput("#ontology-code-file-paths", "src/ontology/index.ts");
    clickButton("Next");
    expect(container?.querySelector<HTMLInputElement>("#ontology-code-object-types")?.value).toBe("");
    expect(container?.querySelector<HTMLInputElement>("#ontology-code-link-types")?.value).toBe("");
    expect(container?.querySelector<HTMLInputElement>("#ontology-code-interfaces")?.value).toBe("");

    clickButton("Next");
    changeSelect("#ontology-code-project", "project-2");
    await act(async () => {
      clickButton("Create draft");
      await Promise.resolve();
    });

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      payload: expect.objectContaining({
        projectId: "project-2",
        projectBinding: expect.objectContaining({
          projectId: "project-2",
          source: "ontology-code-wizard"
        }),
        ontologyCodeRepositories: [expect.objectContaining({
          repositoryId: "operations-ontology",
          filePaths: ["src/ontology/index.ts"],
          ontologyImports: {
            objectTypeIds: [],
            linkTypeIds: [],
            interfaceIds: []
          }
        })]
      })
    }));
  });
});

function renderEditor(resource: LinkType = linkType()) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <OntologyAuxiliaryResourceEditor
          kind="linkType"
          open
          projectBinding={{ projectId: "project-1", resourceName: "Operations" }}
          projectOptions={projectOptions()}
          registry={registry()}
          resource={resource}
          saving={false}
          onClose={vi.fn()}
          onSubmit={vi.fn()}
        />
      </I18nProvider>
    );
  });
}

function renderCreateEditor(onSubmit: (draft: Parameters<NonNullable<ComponentProps<typeof OntologyAuxiliaryResourceEditor>["onSubmit"]>>[0]) => Promise<void>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <OntologyAuxiliaryResourceEditor
          initialObjectTypeId="Asset"
          kind="linkType"
          open
          projectBinding={{ projectId: "project-1", resourceName: "Operations" }}
          projectOptions={projectOptions()}
          registry={registry()}
          resource={null}
          saving={false}
          onClose={vi.fn()}
          onSubmit={onSubmit}
        />
      </I18nProvider>
    );
  });
}

function renderSharedPropertyCreateEditor(
  onSubmit: (draft: Parameters<NonNullable<ComponentProps<typeof OntologyAuxiliaryResourceEditor>["onSubmit"]>>[0]) => Promise<void>,
  registryOverride: OntologyRegistryResponse = registry()
) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <OntologyAuxiliaryResourceEditor
          kind="sharedProperty"
          open
          projectBinding={{ projectId: "project-1", resourceName: "Operations" }}
          projectOptions={projectOptions()}
          registry={registryOverride}
          resource={null}
          saving={false}
          onClose={vi.fn()}
          onSubmit={onSubmit}
        />
      </I18nProvider>
    );
  });
}

function renderGroupCreateEditor(onSubmit: (draft: Parameters<NonNullable<ComponentProps<typeof OntologyAuxiliaryResourceEditor>["onSubmit"]>>[0]) => Promise<void>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <OntologyAuxiliaryResourceEditor
          kind="group"
          open
          projectBinding={{ projectId: "project-1", resourceName: "Operations" }}
          projectOptions={projectOptions()}
          registry={registry()}
          resource={null}
          saving={false}
          onClose={vi.fn()}
          onSubmit={onSubmit}
        />
      </I18nProvider>
    );
  });
}

function renderValueTypeCreateEditor(onSubmit: (draft: Parameters<NonNullable<ComponentProps<typeof OntologyAuxiliaryResourceEditor>["onSubmit"]>>[0]) => Promise<void>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <OntologyAuxiliaryResourceEditor
          kind="valueType"
          open
          projectBinding={{ projectId: "project-1", resourceName: "Operations" }}
          projectOptions={projectOptions()}
          registry={registry()}
          resource={null}
          saving={false}
          spaceId="space-operations"
          onClose={vi.fn()}
          onSubmit={onSubmit}
        />
      </I18nProvider>
    );
  });
}

function renderOntologyCodeCreateEditor(onSubmit: (draft: Parameters<NonNullable<ComponentProps<typeof OntologyAuxiliaryResourceEditor>["onSubmit"]>>[0]) => Promise<void>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <OntologyAuxiliaryResourceEditor
          kind="ontologyCode"
          open
          projectBinding={{ projectId: "project-1", resourceName: "Operations" }}
          projectOptions={projectOptions()}
          registry={registry()}
          resource={null}
          saving={false}
          onClose={vi.fn()}
          onSubmit={onSubmit}
        />
      </I18nProvider>
    );
  });
}

function clickButton(label: string) {
  const button = buttonByLabel(label);
  expect(button).toBeDefined();
  act(() => button?.click());
}

function buttonByLabel(label: string) {
  return Array.from(container?.querySelectorAll("button") ?? [])
    .find((candidate) => candidate.textContent === label);
}

function changeInput(selector: string, value: string) {
  const input = container?.querySelector<HTMLInputElement>(selector);
  expect(input).toBeDefined();
  act(() => {
    if (!input) return;
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    valueSetter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function changeSelect(selector: string, value: string) {
  const select = container?.querySelector<HTMLSelectElement>(selector);
  expect(select).toBeDefined();
  act(() => {
    if (!select) return;
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function projectOptions() {
  return [
    {
      id: "project-1",
      kind: "project" as const,
      name: "Operations",
      portfolio: "Manufacturing",
      role: "owner" as const,
      icon: "folder-close"
    },
    {
      id: "project-2",
      kind: "project" as const,
      name: "Planning",
      portfolio: "Manufacturing",
      role: "member" as const,
      icon: "folder-close"
    }
  ];
}

function linkType(): LinkType {
  return {
    id: "asset-work-order",
    label: "Asset work order",
    description: "Links an asset to its work order",
    from: "Asset",
    to: "WorkOrder",
    fromSide: {
      objectTypeId: "Asset",
      displayName: "Work order",
      pluralDisplayName: "Work orders",
      apiName: "workOrder",
      visibility: "normal"
    },
    toSide: {
      objectTypeId: "WorkOrder",
      displayName: "Asset",
      pluralDisplayName: "Assets",
      apiName: "asset",
      visibility: "normal"
    },
    joinMethod: "foreign_key",
    cardinality: "many_to_one",
    sourceProperty: "workOrderId",
    targetProperty: "id",
    dataSources: [],
    resolverTools: [],
    implemented: true,
    developmentStatus: "active"
  };
}

function registryNativeLinkType(): LinkType {
  return {
    id: "supplier-deliveries",
    label: "Supplier deliveries",
    description: "Resolver-managed supplier deliveries",
    from: "Asset",
    to: "WorkOrder",
    cardinality: "one_to_many",
    dataSources: ["deliveries-runtime"],
    resolverTools: ["deliveries.resolve"],
    implemented: true,
    developmentStatus: "active"
  };
}

function registry(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-07-28T00:00:00.000Z",
    version: "test",
    summary: {} as OntologyRegistryResponse["summary"],
    objectTypes: [
      {
        id: "Asset",
        name: "Asset",
        label: "Asset",
        description: "",
        category: "operations",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        tools: [],
        properties: [
          { id: "id", name: "ID", label: "ID", type: "string" },
          { id: "workOrderId", name: "Work order ID", label: "Work order ID", type: "string" }
        ]
      },
      {
        id: "WorkOrder",
        name: "Work order",
        label: "Work order",
        description: "",
        category: "operations",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        tools: [],
        properties: [{ id: "id", name: "ID", label: "ID", type: "string" }]
      }
    ] as OntologyRegistryResponse["objectTypes"],
    links: [],
    dataSources: [],
    queryPatterns: [],
    sourceMappings: [],
    configuration: {} as OntologyRegistryResponse["configuration"],
    governance: {
      configurable: true,
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}
