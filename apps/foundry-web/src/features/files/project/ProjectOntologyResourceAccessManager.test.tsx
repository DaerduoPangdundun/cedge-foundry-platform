// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OntologyRegistryResponse } from "../../../shared/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { apiGet, apiPut, i18n } = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPut: vi.fn(),
  i18n: { t: (key: string) => key }
}));

vi.mock("../../../shared/api", () => ({ apiGet, apiPut }));
vi.mock("../../../i18n/context", () => ({ useI18n: () => i18n }));
vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({ children, onClick, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) =>
      React.createElement("button", { onClick, disabled: props.disabled }, children),
    Callout: ({ children }: { children?: ReactNode }) => React.createElement("div", null, children),
    Checkbox: ({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }) =>
      React.createElement("label", null, React.createElement("input", { ...props, type: "checkbox" }), label),
    HTMLSelect: ({ children, fill: _fill, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) =>
      React.createElement("select", props, children),
    Icon: ({ icon }: { icon?: string }) => React.createElement("span", null, icon),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", null, children)
  };
});

import {
  ontologyResourceOptions,
  ProjectOntologyResourceAccessManager,
  toggleGrantCapability
} from "./ProjectOntologyResourceAccessManager";

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.clearAllMocks();
});

describe("ProjectOntologyResourceAccessManager", () => {
  it("lists all registry-backed ontology resource kinds in a stable order", () => {
    expect(ontologyResourceOptions(registry, "en-US", actionRegistry).map((resource) => `${resource.resourceKind}:${resource.resourceId}`))
      .toEqual([
        "link_type:AssetOwner",
        "data_source:AssetSource",
        "group:CoreAssets",
        "interface:Identified",
        "action_type:InspectAsset",
        "ontology_code_repository:OntologyRepo",
        "query_pattern:OwnedAssets",
        "value_type:SecurityLevel",
        "object_type:SensitiveAsset",
        "shared_property:shared-property:classification",
        "source_mapping:SourceMapping"
      ]);
  });

  it("keeps view implied when a mutating resource capability is selected", () => {
    const policy = {
      resourceKind: "object_type" as const,
      resourceId: "SensitiveAsset",
      inheritance: "restricted" as const,
      grants: [{ principalId: "analyst", capabilities: ["view" as const] }]
    };
    const withEdit = toggleGrantCapability(policy, "analyst", "ontology.edit");
    expect(withEdit.grants[0]?.capabilities).toEqual(["view", "ontology.edit"]);
    expect(toggleGrantCapability(withEdit, "analyst", "view").grants[0]?.capabilities)
      .toEqual(["view", "ontology.edit"]);
  });

  it("loads and saves a single resource policy through the dedicated endpoint", async () => {
    apiGet.mockImplementation(async (url: string) => {
      if (url.endsWith("/ontology-resource-inventory")) return {
        ok: true,
        kind: "platform_project_ontology_resource_inventory",
        generatedAt: "2026-08-12T00:00:00.000Z",
        projectId: "project-one",
        resources: [{ resourceKind: "link_type", resourceId: "AssetOwner", label: "Asset Owner" }]
      };
      return {
        ok: true,
        kind: "platform_project_ontology_resource_access",
        generatedAt: "2026-08-12T00:00:00.000Z",
        projectId: "project-one",
        projectUpdatedAt: "2026-08-12T00:00:00.000Z",
        policyRevision: null,
        policy: {
          resourceKind: "link_type",
          resourceId: "AssetOwner",
          inheritance: "restricted",
          grants: [{ principalId: "analyst", capabilities: ["view"] }]
        }
      };
    });
    apiPut.mockResolvedValue({
      ok: true,
      kind: "platform_project_ontology_resource_access",
      generatedAt: "2026-08-12T00:00:01.000Z",
      projectId: "project-one",
      projectUpdatedAt: "2026-08-12T00:00:01.000Z",
      policyRevision: 1,
      policy: {
        resourceKind: "link_type",
        resourceId: "AssetOwner",
        inheritance: "restricted",
        grants: [{ principalId: "analyst", capabilities: ["view"] }]
      }
    });

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(<ProjectOntologyResourceAccessManager
        principals={[{ principalId: "analyst", principalType: "user", displayName: "Analyst", status: "active" }]}
        projectId="project-one"
      />);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Asset Owner");
    const saveButton = [...container.querySelectorAll("button")]
      .find((button) => button.textContent === "common.save");
    await act(async () => { saveButton?.click(); await Promise.resolve(); });
    expect(apiPut).toHaveBeenCalledWith(
      "/api/projects/project-one/ontology-resources/link_type/AssetOwner/access-policy",
      {
        inheritance: "restricted",
        grants: [{ principalId: "analyst", capabilities: ["view"] }],
        expectedPolicyRevision: null,
        expectedProjectUpdatedAt: "2026-08-12T00:00:00.000Z"
      }
    );
  });

  it("opens the selected Ontology Manager resource and loads its principal directory", async () => {
    apiGet.mockImplementation(async (url: string) => {
      if (url.startsWith("/api/projects/principals?")) {
        return {
          ok: true,
          kind: "platform_project_principals",
          generatedAt: "2026-08-12T00:00:00.000Z",
          total: 1,
          items: [{
            principalId: "analyst",
            principalType: "user",
            displayName: "Analyst",
            status: "active"
          }], page: { limit: 100, nextCursor: null }
        };
      }
      if (url === "/api/projects/project-one/ontology-resources/object_type/SensitiveAsset/access-policy") {
        return {
          ok: true,
          kind: "platform_project_ontology_resource_access",
          generatedAt: "2026-08-12T00:00:00.000Z",
          projectId: "project-one",
          projectUpdatedAt: "2026-08-12T00:00:00.000Z",
          policyRevision: 3,
          policy: {
            resourceKind: "object_type",
            resourceId: "SensitiveAsset",
            inheritance: "restricted",
            grants: [{ principalId: "analyst", capabilities: ["view"] }]
          }
        };
      }
      throw new Error(`unexpected request ${url}`);
    });

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(<ProjectOntologyResourceAccessManager
        projectId="project-one"
        resourceId="SensitiveAsset"
        resourceKind="object_type"
        resourceLabel="Sensitive Asset"
      />);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(apiGet).not.toHaveBeenCalledWith(expect.stringContaining("/ontology-resource-inventory"));
    expect(apiGet).toHaveBeenCalledWith(
      "/api/projects/project-one/ontology-resources/object_type/SensitiveAsset/access-policy"
    );
    expect(apiGet).toHaveBeenCalledWith(expect.stringContaining("/api/projects/principals?"));
    expect(container.textContent).toContain("Analyst");
  });
});

const registry = {
  objectTypes: [{ id: "SensitiveAsset", name: "Sensitive Asset" }],
  links: [{ id: "AssetOwner", name: "Asset Owner" }],
  dataSources: [{ id: "AssetSource", label: "Asset Source" }],
  sourceMappings: [{ id: "SourceMapping", label: "Source Mapping" }],
  queryPatterns: [{ id: "OwnedAssets", label: "Owned Assets" }],
  sharedProperties: [{ id: "shared-property:classification", label: "Shared Classification" }],
  groups: [{ id: "CoreAssets", label: "Core Assets" }],
  interfaces: [{ id: "Identified", label: "Identified" }],
  valueTypes: [{ id: "SecurityLevel", label: "Security Level" }],
  ontologyCodeRepositories: [{ id: "OntologyRepo", label: "Ontology Repository" }]
} as unknown as OntologyRegistryResponse;

const actionRegistry = {
  actionTypes: [{ id: "InspectAsset", title: "Inspect Asset" }]
} as unknown as import("../../../shared/types").ActionTypeRegistryResponse;
