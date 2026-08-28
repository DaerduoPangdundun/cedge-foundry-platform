// @vitest-environment happy-dom

import { act, useState, type ButtonHTMLAttributes, type HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../../i18n";
import { I18nProvider } from "../../../../../i18n/context";
import type { LogicBlockDefinition, OntologyRegistryResponse } from "../../../../../shared/types";
import { buildSemanticObjectSetOptions, SemanticSearchBlock } from "./SemanticSearchBlocks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
    children,
    icon,
    rightIcon,
    small,
    minimal,
    outlined,
    active,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) {
    return React.createElement("button", props, children ?? String(icon ?? rightIcon ?? ""));
  }

  function Icon({ icon }: { icon?: string }) {
    return React.createElement("span", { "data-icon": icon });
  }

  function Tag({
    children,
    icon,
    minimal,
    ...props
  }: HTMLAttributes<HTMLSpanElement> & Record<string, unknown>) {
    return React.createElement("span", props, children ?? String(icon ?? ""));
  }

  return { Button, Icon, Tag };
});

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];
const i18n = createI18n("en-US");

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => {
      root.unmount();
    });
    container.remove();
  }
});

describe("SemanticSearchBlock", () => {
  it("renders runtime ontology object sets with variable compatibility groups", () => {
    const container = renderBlock();

    expect(container.textContent).toContain("Runtime Manual Chunk");
    expect(container.textContent).toContain("Embedding Vector");
    expect(container.textContent).toContain("reportText");
    expect(container.textContent).not.toContain("[Gena] FAA Chunk");

    const objectSetTrigger = requireElement<HTMLButtonElement>(container, ".logic-builder-semantic-object-trigger");
    act(() => {
      objectSetTrigger.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const menu = requireElement<HTMLElement>(container, ".logic-builder-semantic-object-menu");
    expect(menu.textContent).toContain("Available object sets");
    expect(menu.textContent).toContain("Create new object set");
    expect(menu.textContent).toContain("chunkResults");
    expect(menu.textContent).toContain("reportText");
    expect(requireElement<HTMLInputElement>(menu, "section + section input").placeholder).toBe("Search object types...");
    expect(menu.textContent).toContain("Runtime Manual Chunk");
    expect(menu.textContent).not.toContain("Flight Training Incident Report");
  });

  it("uses runtime ontology object types as the object set source", () => {
    const options = buildSemanticObjectSetOptions(testOntology, i18n);

    expect(options.map((option) => option.label)).not.toContain("[Gena] FAA Chunk");
    expect(options).toContainEqual(expect.objectContaining({
      id: "RuntimeManualChunk",
      label: "Runtime Manual Chunk",
      property: "embeddingVector",
      source: "ontology"
    }));
  });

  it("does not invent object sets without ontology object types", () => {
    const options = buildSemanticObjectSetOptions(null, i18n);

    expect(options).toEqual([]);
  });

  it("publishes semantic search selections back to the draft model", () => {
    const onConfigurationChange = vi.fn();
    const container = renderBlock(onConfigurationChange);
    const objectSetTrigger = requireElement<HTMLButtonElement>(container, ".logic-builder-semantic-object-trigger");

    act(() => {
      objectSetTrigger.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const menuSections = container.querySelectorAll(".logic-builder-semantic-object-menu section");
    const ontologyObjectSet = requireElement<HTMLButtonElement>(menuSections[1]!, "button");
    act(() => {
      ontologyObjectSet.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });

    expect(onConfigurationChange).toHaveBeenCalledWith(expect.objectContaining({
      objectSetId: "RuntimeManualChunk",
      objectSetDisplayLabel: "Runtime Manual Chunk",
      propertyId: "embeddingVector"
    }));
  });

  it("configures governed citation mappings from ontology properties without domain defaults", () => {
    const onConfigurationChange = vi.fn();
    const container = renderStatefulCitationBlock(onConfigurationChange);
    const toggle = requireElement<HTMLInputElement>(container, ".logic-builder-citation-contract input[type=checkbox]");

    act(() => {
      toggle.click();
    });

    const mappings = container.querySelectorAll<HTMLSelectElement>(".logic-builder-citation-property select");
    expect(mappings).toHaveLength(10);
    expect(Array.from(mappings[0]!.options).map((option) => option.value)).toContain("primaryKey");
    expect(onConfigurationChange).toHaveBeenLastCalledWith(expect.objectContaining({
      citations: {
        documentIdPropertyId: "",
        chunkIdPropertyId: "",
        titlePropertyId: "",
        versionPropertyId: "",
        sourceUriPropertyId: "",
        citationLabelPropertyId: "",
        allowedSourceUriSchemes: ["https"]
      }
    }));

    act(() => {
      mappings[0]!.value = "primaryKey";
      mappings[0]!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onConfigurationChange).toHaveBeenLastCalledWith(expect.objectContaining({
      citations: expect.objectContaining({ documentIdPropertyId: "primaryKey" })
    }));
  });
});

function renderBlock(onConfigurationChange?: (configuration: unknown) => void): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });
  act(() => {
    root.render(
      <I18nProvider value={i18n}>
        <SemanticSearchBlock
          configured
          inputs={[
            { id: "reportText", label: "reportText", required: true, type: "string" },
            { id: "chunkResults", label: "chunkResults", required: false, type: "object_set" }
          ]}
          ontology={testOntology}
          onConfigurationChange={onConfigurationChange}
        />
      </I18nProvider>
    );
  });
  return container;
}

function renderStatefulCitationBlock(onConfigurationChange: (configuration: unknown) => void): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });

  function Harness() {
    const [semanticSearch, setSemanticSearch] = useState<NonNullable<LogicBlockDefinition["semanticSearch"]>>({
      objectSetId: "RuntimeManualChunk",
      propertyId: "embeddingVector",
      queryRef: "reportText"
    });
    return (
      <I18nProvider value={i18n}>
        <SemanticSearchBlock
          configured
          inputs={[{ id: "reportText", label: "reportText", required: true, type: "string" }]}
          ontology={testOntology}
          semanticSearch={semanticSearch}
          onConfigurationChange={(configuration) => {
            setSemanticSearch(configuration);
            onConfigurationChange(configuration);
          }}
        />
      </I18nProvider>
    );
  }

  act(() => root.render(<Harness />));
  return container;
}

const testOntology = {
  dataSources: [],
  links: [],
  objectTypes: [
    {
      id: "RuntimeManualChunk",
      label: "Runtime Manual Chunk",
      description: "Runtime chunk registry entry.",
      properties: [
        { id: "primaryKey", label: "Primary Key", required: true, type: "string" },
        { id: "embeddingVector", label: "Embedding Vector", required: false, type: "vector" }
      ]
    }
  ],
  queryPatterns: [],
  version: "test"
} as unknown as OntologyRegistryResponse;

function requireElement<T extends Element>(container: ParentNode, selector: string): T {
  const element = container.querySelector(selector);
  if (!element) throw new Error(`Expected selector ${selector} to exist.`);
  return element as T;
}
