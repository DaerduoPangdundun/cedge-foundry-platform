// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { act, useState } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ActionType,
  LogicBlockDefinition,
  LogicDraftRecord,
  LogicEvalRunRecord,
  LogicFunctionDefinition,
  LogicFunctionVersionRecord,
  LogicFunctionRunRecord,
  OntologyActionTypeCreateRequest,
  OntologyRegistryResponse
} from "../../../shared/types";
import type { LogicDraftBuilderConfig } from "./logic-models";
import { ProductContextActionsProvider } from "../../../components/layout/ProductContextActions";
import { LogicBuilder } from "./LogicBuilder";
import type { LogicInputPatch } from "./canvas/shared/InputInterfaceCard";
import type { LogicRunOptions } from "./logic-run-utils";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const apiPostMock = vi.hoisted(() => vi.fn());
const apiPatchMock = vi.hoisted(() => vi.fn());
const apiGetMock = vi.hoisted(() => vi.fn());

vi.mock("../../../shared/api", () => ({
  apiDelete: vi.fn(),
  apiGet: apiGetMock,
  apiPatch: apiPatchMock,
  apiPost: apiPostMock
}));

interface OfficialHalloweenPreviewRunAsset {
  monsterName: string;
  run: LogicFunctionRunRecord;
}

const officialHalloweenLogicDefinition = readDemoJson<LogicFunctionDefinition>(
  "../../../../public/assets/demo-logic/official-demo-halloween-rag-logic.json"
);
const officialHalloweenPreviewRuns = readDemoJson<{ runs: OfficialHalloweenPreviewRunAsset[] }>(
  "../../../../public/assets/demo-logic/official-demo-halloween-rag-preview-runs.json"
);
const officialHalloweenMonsterRows = parseCsvRows(readDemoText(
  "../../../../public/assets/demo-datasets/hauntology_monsters_attributes.csv"
));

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
    intent,
    loading,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) {
    return React.createElement("button", props, children ?? String(icon ?? rightIcon ?? ""));
  }

  function Callout({ children, intent, ...props }: HTMLAttributes<HTMLDivElement> & Record<string, unknown>) {
    return React.createElement("div", props, children);
  }

  function Icon({ icon }: { icon?: string }) {
    return React.createElement("span", { "data-icon": icon });
  }

  function HTMLSelect({
    children,
    fill,
    ...props
  }: React.SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) {
    return React.createElement("select", props, children);
  }

  function FormGroup({
    children,
    label,
    ...props
  }: HTMLAttributes<HTMLDivElement> & { label?: ReactNode }) {
    return React.createElement(
      "label",
      props,
      label ? React.createElement("span", null, label) : null,
      children
    );
  }

  function NumericInput({
    onChange,
    onValueChange,
    ...props
  }: React.InputHTMLAttributes<HTMLInputElement> & {
    onValueChange?: (valueAsNumber: number, valueAsString: string) => void;
  }) {
    return React.createElement("input", {
      ...props,
      type: "number",
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
        onChange?.(event);
        onValueChange?.(Number(event.currentTarget.value), event.currentTarget.value);
      }
    });
  }

  function Spinner() {
    return React.createElement("span", { "data-spinner": true });
  }

  function Switch({
    checked,
    children,
    label,
    onChange,
    ...props
  }: React.InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }) {
    return React.createElement(
      "label",
      null,
      React.createElement("input", { ...props, type: "checkbox", checked, onChange }),
      children ?? label
    );
  }

  function Tag({
    children,
    icon,
    intent,
    minimal,
    ...props
  }: HTMLAttributes<HTMLSpanElement> & Record<string, unknown>) {
    return React.createElement("span", props, children);
  }

  function TextArea({
    fill,
    ...props
  }: TextareaHTMLAttributes<HTMLTextAreaElement> & Record<string, unknown>) {
    return React.createElement("textarea", props);
  }

  return {
    Button,
    Callout,
    FormGroup,
    HTMLSelect,
    Icon,
    Intent: {
      DANGER: "danger",
      PRIMARY: "primary",
      SUCCESS: "success",
      WARNING: "warning"
    },
    NumericInput,
    Spinner,
    Switch,
    Tag,
    TextArea
  };
});

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => {
      root.unmount();
    });
    container.remove();
  }
  localStorage.clear();
  vi.clearAllMocks();
});

function readDemoText(pathFromTestFile: string): string {
  return readFileSync(new URL(pathFromTestFile, import.meta.url), "utf8");
}

function readDemoJson<T>(pathFromTestFile: string): T {
  return JSON.parse(readDemoText(pathFromTestFile)) as T;
}

function cloneDemoRecord<T>(record: T | undefined): T {
  if (!record) throw new Error("official Halloween Logic demo asset is missing a required record");
  return JSON.parse(JSON.stringify(record)) as T;
}

function parseCsvRows(csvText: string): Array<Record<string, string>> {
  const [headerLine, ...recordLines] = csvText.trim().split(/\r?\n/);
  if (!headerLine) throw new Error("official Halloween monster CSV asset is missing headers");
  const headers = splitCsvLine(headerLine);
  return recordLines.filter((line) => line.trim().length > 0).map((line) => {
    const values = splitCsvLine(line);
    return Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""]));
  });
}

function splitCsvLine(line: string): string[] {
  const values: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (char === "\"" && inQuotes && next === "\"") {
      current += "\"";
      index += 1;
      continue;
    }
    if (char === "\"") {
      inQuotes = !inQuotes;
      continue;
    }
    if (char === "," && !inQuotes) {
      values.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  values.push(current);
  return values;
}

function officialHalloweenOutput(outputId: string) {
  const output = officialHalloweenLogicDefinition.outputs.find((candidate) => candidate.id === outputId);
  if (!output) throw new Error(`official Halloween Logic demo asset is missing output ${outputId}`);
  return cloneDemoRecord(output);
}

function officialHalloweenSemanticSearchBlock(): LogicBlockDefinition {
  const block = officialHalloweenLogicDefinition.blocks.find((candidate) => candidate.id === "semantic-search");
  if (!block?.semanticSearch) throw new Error("official Halloween Logic demo asset is missing the semantic search block");
  return cloneDemoRecord(block);
}

function officialHalloweenUseLlmBlock(): LogicBlockDefinition {
  const block = officialHalloweenLogicDefinition.blocks.find((candidate) => candidate.kind === "use_llm");
  if (!block) throw new Error("official Halloween Logic demo asset is missing the Use LLM block");
  return cloneDemoRecord(block);
}

function officialHalloweenUseLlmBlockPrompt(): string {
  const prompt = officialHalloweenUseLlmBlock().prompt as unknown;
  if (typeof prompt === "string") return prompt;
  if (prompt && typeof prompt === "object" && "default" in prompt && typeof prompt.default === "string") return prompt.default;
  throw new Error("official Halloween Logic demo asset is missing the Use LLM prompt");
}

function officialHalloweenUseLlmModel(): string {
  const model = officialHalloweenUseLlmBlock().model;
  if (!model) throw new Error("official Halloween Logic demo asset is missing the Use LLM model");
  return model;
}

function officialHalloweenMonsterObjectTypeId(): string {
  const monsterInput = officialHalloweenLogicDefinition.inputs.find((input) => input.id === "monster");
  if (!monsterInput?.objectTypeId) throw new Error("official Halloween Logic demo asset is missing the Monster object type id");
  return monsterInput.objectTypeId;
}

describe("LogicBuilder", () => {
  it("opens the top-level searchable block catalog from the all blocks toolbar", () => {
    const onAddControlFlowBlock = vi.fn();
    const { container } = renderBuilder({ onAddControlFlowBlock });
    const allBlocks = requireElement<HTMLButtonElement>(container, ".logic-builder-initial-toolbar button");

    act(() => {
      allBlocks.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const catalog = requireElement<HTMLElement>(container, ".logic-builder-global-block-catalog");
    expect(catalog.textContent).toMatch(/All ontologies|全部本体/);
    const search = requireElement<HTMLInputElement>(catalog, ".logic-builder-global-block-catalog-search input");
    act(() => {
      setNativeInputValue(search, "create array");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const createArray = catalog.querySelector<HTMLButtonElement>(".logic-builder-global-block-catalog-list button");
    if (!createArray) throw new Error("Expected Create Array in the top-level catalog.");
    act(() => {
      createArray.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(onAddControlFlowBlock).toHaveBeenCalledWith("create_array");
  });

  it("adds Create variable from the official block catalog", () => {
    const onAddControlFlowBlock = vi.fn();
    const { container } = renderBuilder({ onAddControlFlowBlock });
    const allBlocks = requireElement<HTMLButtonElement>(container, ".logic-builder-initial-toolbar button");

    act(() => {
      allBlocks.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const catalog = requireElement<HTMLElement>(container, ".logic-builder-global-block-catalog");
    const search = requireElement<HTMLInputElement>(catalog, ".logic-builder-global-block-catalog-search input");
    act(() => {
      setNativeInputValue(search, "create variable");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const createVariable = catalog.querySelector<HTMLButtonElement>(".logic-builder-global-block-catalog-list button");
    if (!createVariable) throw new Error("Expected Create variable in the top-level catalog.");
    act(() => {
      createVariable.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(onAddControlFlowBlock).toHaveBeenCalledWith("create_variable");
  });

  it("adds Query objects as a first-class system block", () => {
    const onAddControlFlowBlock = vi.fn();
    const { container } = renderBuilder({ onAddControlFlowBlock });
    const allBlocks = requireElement<HTMLButtonElement>(container, ".logic-builder-initial-toolbar button");

    act(() => {
      allBlocks.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const catalog = requireElement<HTMLElement>(container, ".logic-builder-global-block-catalog");
    const search = requireElement<HTMLInputElement>(catalog, ".logic-builder-global-block-catalog-search input");
    act(() => {
      setNativeInputValue(search, "query objects");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const queryObjects = catalog.querySelector<HTMLButtonElement>(".logic-builder-global-block-catalog-list button");
    if (!queryObjects) throw new Error("Expected Query objects in the top-level catalog.");
    act(() => {
      queryObjects.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(onAddControlFlowBlock).toHaveBeenCalledWith("query_objects");
  });

  it("keeps the initial canvas on regular Logic editing controls for the Halloween demo draft", () => {
    const { container } = renderBuilder({
      definition: {
        ...halloweenMonsterAssignmentDefinition(),
        inputs: [],
        outputs: [],
        blocks: [officialHalloweenSemanticSearchBlock()]
      }
    });

    expect(container.textContent).not.toContain("Retrieval augmented generation (RAG)");
    expect(container.textContent).not.toContain("Entity Extraction");
    expect(container.textContent).toContain("Run preview");
    expect(container.textContent).toContain("Add function inputs");
    expect(container.textContent).toContain("Semantic search");
    expect(container.textContent).toContain("Use LLM");
  });

  it("uses project Monster records for the Halloween preview object picker", async () => {
    mockHalloweenObjectRecords();
    const onRun = vi.fn(async () => testRun({}));
    const { container } = renderBuilder({
      definition: halloweenMonsterAssignmentDefinition(),
      ontology: halloweenOntology(),
      onRun
    });
    await act(async () => {
      await flushPromises();
    });

    const typeButton = requireElement<HTMLButtonElement>(container, ".logic-builder-input-type-button");
    expect(typeButton.textContent).toContain("Monster");

    const objectPicker = requireElement<HTMLButtonElement>(container, ".logic-run-object-trigger");
    expect(objectPicker.textContent).toContain("Select a Monster");
    act(() => {
      objectPicker.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const objectMenu = requireElement<HTMLElement>(container, ".logic-run-object-menu");
    expect(objectMenu.textContent).toContain("Ghost of Mildred");
    expect(objectMenu.textContent).toContain("The Mummy");
    expect(objectMenu.textContent).toContain("Pumpkin Jean");
    expect(objectMenu.textContent).toContain("Sea Hag");

    await act(async () => {
      findButton(container, "Run preview").dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });

    expect(container.textContent).toContain("monster is required.");
    expect(onRun).not.toHaveBeenCalled();
  });

  it("shows the official-style Semantic search hover preview from the regular block toolbar", () => {
    const onAddControlFlowBlock = vi.fn();
    const onAddSemanticSearch = vi.fn();
    const { container } = renderBuilder({
      definition: halloweenMonsterAssignmentDefinition(),
      ontology: halloweenOntology(),
      onAddControlFlowBlock,
      onAddSemanticSearch
    });
    const semanticButton = Array.from(container.querySelectorAll<HTMLButtonElement>(".logic-builder-initial-toolbar button"))
      .find((button) => button.textContent?.includes("Semantic search"));
    if (!semanticButton) throw new Error("Expected Semantic search toolbar button.");

    act(() => {
      semanticButton.parentElement?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });

    const preview = requireElement<HTMLElement>(container, ".logic-builder-semantic-preview-card");
    expect(preview.textContent).toContain("Semantic search");
    expect(preview.textContent).toContain("Reviews about Delay");
    expect(preview.textContent).toContain("328 objects");
    expect(container.textContent).not.toContain("Retrieval augmented generation (RAG)");

    act(() => {
      semanticButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(onAddSemanticSearch).toHaveBeenCalledTimes(1);
    expect(onAddControlFlowBlock).not.toHaveBeenCalled();
  });

  it("opens the Halloween RAG semantic search template with unconfigured search fields", async () => {
    const onRun = vi.fn(async () => testRun({}));
    const { container } = renderBuilder({
      definition: halloweenSemanticSearchDefinition(),
      ontology: halloweenOntology(),
      onRun,
      semanticSearch: true
    });

    expect(requireElement<HTMLButtonElement>(container, ".logic-builder-input-type-button").textContent).toContain("Monster");
    const semanticBlock = requireElement<HTMLElement>(container, ".logic-builder-semantic-block");
    expect(semanticBlock.textContent).toContain("Semantic search");
    expect(semanticBlock.textContent).toContain("Object set");
    expect(semanticBlock.textContent).toContain("Select a variable...");
    expect(semanticBlock.textContent).toContain("Property to search");
    expect(semanticBlock.textContent).toContain("Select an object set");
    expect(semanticBlock.textContent).toContain("Number of returned objects");
    expect(semanticBlock.textContent).toContain("Query");
    expect(semanticBlock.textContent).not.toContain("[Gena] FAA Chunk");

    const outputCard = requireElement<HTMLElement>(container, ".logic-builder-output-card.is-semantic");
    expect(outputCard.textContent).toContain("Logic functions only support one output.");
    expect(outputCard.textContent).toContain("Semantic search");

    await act(async () => {
      findButton(container, "Run preview").dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });

    expect(container.textContent).toContain("monster is required.");
    expect(onRun).not.toHaveBeenCalled();
  });

  it("configures the Halloween semantic search object set and opens the property picker", () => {
    const { container } = renderBuilder({
      definition: halloweenSemanticSearchDefinition({ blockLabel: "Find Best Haunted House for Monster" }),
      ontology: halloweenOntology(),
      semanticSearch: true
    });

    expect(container.textContent).toContain("Find Best Haunted House for Monster");
    expect(container.textContent).toContain("Function output(x) Find Best Haunted House for Monster");

    const objectSetTrigger = requireElement<HTMLButtonElement>(container, ".logic-builder-semantic-object-trigger");
    act(() => {
      objectSetTrigger.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const objectMenu = requireElement<HTMLElement>(container, ".logic-builder-semantic-object-menu");
    expect(objectMenu.textContent).toContain("Available object sets");
    expect(objectMenu.textContent).toContain("Create new object set");
    expect(objectMenu.textContent).toContain("monster");
    expect(requireElement<HTMLInputElement>(objectMenu, "section + section input").placeholder).toBe("Search object types...");
    expect(objectMenu.textContent).toContain("Haunted Houses");

    const hauntedHouses = Array.from(objectMenu.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent?.includes("Haunted Houses"));
    if (!hauntedHouses) throw new Error("Expected Haunted Houses option.");
    act(() => {
      hauntedHouses.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });

    expect(objectSetTrigger.textContent).toContain("Haunted Houses");
    const propertyButton = Array.from(container.querySelectorAll<HTMLButtonElement>(".logic-builder-semantic-property-field > button"))
      .find((button) => button.textContent?.includes("Select object property"));
    if (!propertyButton) throw new Error("Expected property picker trigger.");
    act(() => {
      propertyButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const propertyMenu = requireElement<HTMLElement>(container, ".logic-builder-semantic-property-menu");
    expect(propertyMenu.textContent).toContain("House Id");
    expect(propertyMenu.textContent).toContain("Capacity");
    expect(propertyMenu.textContent).toContain("Description");
    expect(propertyMenu.textContent).toContain("Embedding");
    expect(propertyMenu.textContent).toContain("Location");
    expect(propertyMenu.textContent).toContain("Name");
    expect(propertyMenu.textContent).toContain("Scare Aura");
    expect(propertyMenu.textContent).toContain("Vibe");

    const embedding = Array.from(propertyMenu.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent?.includes("Embedding"));
    if (!embedding) throw new Error("Expected Embedding property option.");
    act(() => {
      embedding.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(propertyButton.textContent).toContain("Embedding");

    const returnedObjectsButton = requireElement<HTMLButtonElement>(container, ".logic-builder-semantic-returned-field > button");
    act(() => {
      returnedObjectsButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const valueMenu = requireElement<HTMLElement>(container, ".logic-builder-semantic-value-menu");
    expect(valueMenu.textContent).toContain("Manually enter value");
    expect(valueMenu.textContent).toContain("monster");
    const manualValue = Array.from(valueMenu.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent?.includes("Manually enter value"));
    if (!manualValue) throw new Error("Expected manual value option.");
    act(() => {
      manualValue.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    const numberField = requireElement<HTMLElement>(container, ".logic-builder-semantic-number-field");
    expect(numberField.textContent).toContain("Integer");
    expect(requireElement<HTMLInputElement>(numberField, "input").value).toBe("2");
    expect(container.textContent).toContain("QuerySelect a variable or enter a value");
  });

  it("continues the Halloween RAG flow into Use LLM with the configured semantic query and editable system prompt", () => {
    const onDraftConfigChange = vi.fn();
    const { container } = renderBuilder({
      definition: halloweenUseLlmDefinition(),
      ontology: halloweenOntology(),
      onDraftConfigChange,
      useLlm: true
    });

    const semanticBlock = requireElement<HTMLElement>(container, ".logic-builder-semantic-block.is-configured");
    expect(semanticBlock.textContent).toContain("Find Best Haunted House for Monster");
    expect(semanticBlock.textContent).toContain("All Haunted Houses");
    expect(semanticBlock.textContent).toContain("Embedding");
    expect(semanticBlock.textContent).toContain("Integer");
    expect(requireElement<HTMLInputElement>(semanticBlock, ".logic-builder-semantic-number-field input").value).toBe("2");
    expect(semanticBlock.textContent).toContain("Querymonster.Profile Text");

    const llmBlock = requireElement<HTMLElement>(container, ".logic-builder-llm-block");
    expect(llmBlock.textContent).toContain("Recommend Haunted House");
    const systemPrompt = requireElement<HTMLTextAreaElement>(llmBlock, ".logic-builder-llm-section textarea");
    act(() => {
      setNativeInputValue(systemPrompt, "You are an expert at matching");
      systemPrompt.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(systemPrompt.value).toBe("You are an expert at matching");
    expect(onDraftConfigChange).toHaveBeenCalledWith(expect.objectContaining({
      systemPrompt: "You are an expert at matching"
    }));
    expect(container.textContent).toContain("Function output(x) Recommend Haunted House");
  });

  it("runs the Halloween preview with Swamp Thing and opens debugger results", async () => {
    mockHalloweenObjectRecords();
    const onRun = vi.fn(async (options?: LogicRunOptions) => halloweenRagPreviewRun(monsterNameFromRunOptions(options)));
    const { container } = renderBuilder({
      definition: halloweenUseLlmDefinition(),
      initialDraftConfig: halloweenRagFrame0709Config(),
      ontology: halloweenOntology(),
      onRun,
      useLlm: true
    });
    await act(async () => {
      await flushPromises();
    });

    const formattedBlock = requireElement<HTMLElement>(container, ".logic-builder-formatted-block");
    expect(formattedBlock.textContent).toContain("Find Best Haunted House for Monster - formatted");
    const llmBlock = requireElement<HTMLElement>(container, ".logic-builder-llm-block");
    const textareas = Array.from(llmBlock.querySelectorAll<HTMLTextAreaElement>("textarea"));
    expect(textareas[0]?.value).toBe(officialHalloweenUseLlmBlockPrompt());
    expect(textareas[1]?.value).toBe(halloweenTaskPromptFrame0709());
    const richPrompt = requireElement<HTMLElement>(llmBlock, ".logic-builder-task-prompt-rich");
    expect(richPrompt.textContent).toContain("Monster details:");
    expect(richPrompt.textContent).toContain("monster.Name");
    expect(richPrompt.textContent).toContain("monster.Mobility");
    expect(richPrompt.textContent).toContain("monster.Preferred Vibe");
    expect(richPrompt.textContent).toContain("Find Best Haunted House for Monster - formatted");
    expect(hasSelectValue(llmBlock, "deepseek-v4-pro")).toBe(true);
    expect(llmBlock.textContent).toContain("Prompting strategyRecommended: Single CompletionChain of thought");
    expect(llmBlock.textContent).toContain("Output typeString");
    expect(llmBlock.textContent).not.toContain("search.evidence");

    const objectPicker = requireElement<HTMLButtonElement>(container, ".logic-run-object-trigger");
    act(() => {
      objectPicker.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const objectMenu = requireElement<HTMLElement>(container, ".logic-run-object-menu");
    expect(objectMenu.textContent).toContain("Ghost of Mildred");
    expect(objectMenu.textContent).toContain("The Mummy");
    expect(objectMenu.textContent).toContain("Pumpkin Jean");
    expect(objectMenu.textContent).toContain("Swamp Thing");
    const swampThing = Array.from(objectMenu.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent?.includes("Swamp Thing"));
    if (!swampThing) throw new Error("Expected Swamp Thing option.");
    act(() => {
      swampThing.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(objectPicker.textContent).toContain("Swamp Thing");

    await act(async () => {
      findButton(container, "Run preview").dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });
    expect(onRun).toHaveBeenCalledWith(expect.objectContaining({
      input: expect.objectContaining({
        monster: expect.objectContaining({
          objectId: "M4",
          objectTypeId: officialHalloweenMonsterObjectTypeId()
        })
      })
    }));
    expect(container.querySelector(".logic-builder-debugger.is-draft-run")).not.toBeNull();
    expect(container.querySelector(".logic-builder-formatted-block")).not.toBeNull();
    const postRunLlmBlock = requireElement<HTMLElement>(container, ".logic-builder-llm-block");
    const postRunTextareas = Array.from(postRunLlmBlock.querySelectorAll<HTMLTextAreaElement>("textarea"));
    expect(postRunTextareas[0]?.value).toBe(officialHalloweenUseLlmBlockPrompt());
    expect(postRunTextareas[1]?.value).toBe(halloweenTaskPromptFrame0709());
    expect(requireElement<HTMLElement>(postRunLlmBlock, ".logic-builder-task-prompt-rich").textContent).toContain("monster.Profile Text");
    expect(hasSelectValue(postRunLlmBlock, "deepseek-v4-pro")).toBe(true);
    expect(container.textContent).toContain("Find Best Haunted House for Monster");
    expect(container.textContent).toContain("Find Best Haunted House for Monster - formatted");
    expect(container.textContent).toContain("Recommend Haunted House");
    expect(container.textContent).toContain("Successfully ran");
    expect(container.textContent).toContain("The Soggy Bog");
    expect(container.textContent).toContain("Louisiana Bayou");
    expect(container.textContent).toContain(createI18n("en-US").t("logic.tokenUsageByModel"));

    await act(async () => {
      findButton(container, "Run preview").dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });
    expect(onRun).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("2 completed runs");

    const postRunObjectPicker = requireElement<HTMLButtonElement>(container, ".logic-run-object-trigger");
    act(() => {
      postRunObjectPicker.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const postRunObjectMenu = requireElement<HTMLElement>(container, ".logic-run-object-menu");
    expect(postRunObjectMenu.textContent).toContain("Ghost of Mildred");
    expect(postRunObjectMenu.textContent).toContain("Swamp Thing");
    expect(postRunObjectMenu.textContent).toContain("Frankenstein's Monster");

    const dracula = Array.from(postRunObjectMenu.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent?.includes("Dracula"));
    if (!dracula) throw new Error("Expected Dracula option.");
    act(() => {
      dracula.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(postRunObjectPicker.textContent).toContain("Dracula");

    await act(async () => {
      findButton(container, "Run preview").dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });
    expect(onRun).toHaveBeenCalledTimes(3);
    expect(onRun).toHaveBeenLastCalledWith(expect.objectContaining({
      input: expect.objectContaining({
        monster: expect.objectContaining({
          objectId: "M8",
          objectTypeId: officialHalloweenMonsterObjectTypeId()
        })
      })
    }));
    expect(container.textContent).toContain("Blood Manor");
    expect(container.textContent).toContain("Transylvanian manor");
    expect(container.textContent).toContain("3 completed runs");
  });

  it("opens the Foundry-style input type picker and maps object sets to the runtime type", () => {
    const onUpdateInput = vi.fn();
    const { container } = renderBuilder({ onUpdateInput });
    const typeButton = requireElement<HTMLButtonElement>(container, ".logic-builder-input-type-button");

    act(() => {
      typeButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const menu = requireElement<HTMLElement>(container, ".logic-builder-input-type-menu");
    expect(menu.textContent).toContain("Array");
    expect(menu.textContent).toContain("Boolean");
    expect(menu.textContent).toContain("Date");
    expect(menu.textContent).toContain("Double");
    expect(menu.textContent).toContain("Float");
    expect(menu.textContent).toContain("Integer");
    expect(menu.textContent).toContain("Long");
    expect(menu.textContent).toContain("Media reference");
    expect(menu.textContent).toContain("Model");
    expect(menu.textContent).toContain("Object");
    expect(menu.textContent).toContain("Object list");
    expect(menu.textContent).toContain("Object set");
    expect(menu.textContent).toContain("Short");
    expect(menu.textContent).toContain("String");

    const objectSet = Array.from(menu.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent?.includes("Object set"));
    if (!objectSet) throw new Error("Expected Object set in the type picker.");
    act(() => {
      objectSet.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(onUpdateInput).toHaveBeenCalledWith(0, { type: "object_set" });
  });

  it("adds the runtime embedding function from the searchable block catalog", () => {
    const onAddControlFlowBlock = vi.fn();
    const { container } = renderBuilder({ onAddControlFlowBlock });
    const allBlocks = requireElement<HTMLButtonElement>(container, ".logic-builder-initial-toolbar button");

    act(() => {
      allBlocks.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const catalog = requireElement<HTMLElement>(container, ".logic-builder-global-block-catalog");
    const search = requireElement<HTMLInputElement>(catalog, ".logic-builder-global-block-catalog-search input");
    act(() => {
      setNativeInputValue(search, "embedding");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const embeddingFunction = Array.from(catalog.querySelectorAll<HTMLButtonElement>(".logic-builder-global-block-catalog-list button"))
      .find((button) => button.textContent?.includes("Embedding"));
    if (!embeddingFunction) throw new Error("Expected runtime embedding in the top-level catalog.");
    expect(catalog.textContent).toMatch(/Published 1 hour ago|1 小时前发布/);
    expect(catalog.textContent).toMatch(/No ontology bindings|无本体绑定/);
    expect(catalog.textContent).toContain("FunctionsGenericEmbeddingsResponse");
    act(() => {
      embeddingFunction.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(onAddControlFlowBlock).toHaveBeenCalledWith("execute_function");
  });

  it("adds a project Logic function from the searchable block catalog", () => {
    const onAddFunction = vi.fn();
    const selectedFunction: LogicFunctionDefinition = {
      ...testDefinition(),
      id: "logic.classify-vessel",
      title: "Classify vessel",
      description: "Classifies a vessel.",
      version: "2.4.1",
      status: "beta"
    };
    const { container } = renderBuilder({ functionDefinitions: [selectedFunction], onAddFunction });
    const allBlocks = requireElement<HTMLButtonElement>(container, ".logic-builder-initial-toolbar button");

    act(() => {
      allBlocks.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const catalog = requireElement<HTMLElement>(container, ".logic-builder-global-block-catalog");
    const search = requireElement<HTMLInputElement>(catalog, ".logic-builder-global-block-catalog-search input");
    act(() => {
      setNativeInputValue(search, "classify vessel");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const functionButton = Array.from(catalog.querySelectorAll<HTMLButtonElement>(".logic-builder-global-block-catalog-list button"))
      .find((button) => button.textContent?.includes("Classify vessel"));
    if (!functionButton) throw new Error("Expected project Logic function in the top-level catalog.");
    expect(catalog.textContent).toContain("2.4.1");
    expect(catalog.textContent).toContain("string");
    act(() => {
      functionButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(onAddFunction).toHaveBeenCalledWith(selectedFunction);
  });

  it("shows block configuration details in the preview side panel", () => {
    const { container } = renderBuilder({ definition: useLlmDefinition() });

    expect(container.textContent).toMatch(/Block configuration|块配置/);
    expect(container.textContent).toContain("Categorize and Determine Severity");
    expect(container.textContent).toContain("Support Request Text");
    expect(container.textContent).toContain("Severity");
    expect(container.textContent).toMatch(/2 issues|2 个问题/);
  });

  it("saves right-panel input drafts after a successful preview run", async () => {
    const definition = testDefinition();
    const onRun = vi.fn(async () => testRun({
      supportRequestText: "the shower wont turn on"
    }));
    apiPostMock.mockImplementation(async (_url: string, payload: Partial<LogicDraftRecord>) => ({
      ok: true,
      generatedAt: "2026-05-26T00:00:01.000Z",
      draft: testDraft({
        definition: payload.definition ?? definition,
        inputDrafts: payload.inputDrafts,
        lastPreviewRunId: payload.lastPreviewRunId,
        validationProblems: payload.validationProblems ?? []
      })
    }));

    const { container } = renderBuilder({ definition, onRun });
    const input = requireElement<HTMLInputElement>(container, "input[aria-label='Support Request Text']");

    await act(async () => {
      setNativeInputValue(input, "the shower wont turn on");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await flushPromises();
    });

    await act(async () => {
      const runButton = requireElement<HTMLButtonElement>(container, ".logic-run-footer button");
      runButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });

    expect(onRun).toHaveBeenCalledWith({
      input: { supportRequestText: "the shower wont turn on" }
    });
    expect(apiPostMock).toHaveBeenCalledWith("/api/projects/demo-manufacturing-ops/logic", expect.objectContaining({
      inputDrafts: { supportRequestText: "the shower wont turn on" },
      lastPreviewRunId: "run-1"
    }));
  });

  it("keeps the Use LLM canvas editable after a preview run opens debugger details", async () => {
    const onRun = vi.fn(async () => testRun({
      supportRequestText: "the shower wont turn on"
    }));
    apiPostMock.mockImplementation(async (_url: string, payload: Partial<LogicDraftRecord>) => ({
      ok: true,
      generatedAt: "2026-05-26T00:00:01.000Z",
      draft: testDraft({
        definition: payload.definition ?? useLlmDefinition(),
        inputDrafts: payload.inputDrafts,
        lastPreviewRunId: payload.lastPreviewRunId,
        validationProblems: payload.validationProblems ?? []
      })
    }));

    const { container } = renderBuilder({
      definition: useLlmDefinition(),
      initial: false,
      useLlm: true,
      onRun
    });
    const input = requireElement<HTMLInputElement>(container, "input[aria-label='Support Request Text']");
    const runButton = requireElement<HTMLButtonElement>(container, ".logic-run-footer button");

    await act(async () => {
      setNativeInputValue(input, "the shower wont turn on");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      runButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });

    expect(container.querySelector(".logic-builder-debugger.is-draft-run")).not.toBeNull();
    expect(container.querySelector(".logic-builder-input-card")).not.toBeNull();
    expect(container.querySelector(".logic-builder-initial-blocks")).not.toBeNull();
    expect(container.querySelector(".logic-builder-output-card.is-use-llm")).not.toBeNull();
  });

  it("keeps preview results open when preview auto-save refreshes the loaded draft", async () => {
    const definition = supportRequestLogicDefinition();
    const onRun = vi.fn(async () => testRun({
      supportRequestText: "the shower wont turn on"
    }));
    apiPostMock.mockImplementation(async (_url: string, payload: Partial<LogicDraftRecord>) => ({
      ok: true,
      generatedAt: "2026-05-26T00:00:02.000Z",
      draft: testDraft({
        definition: payload.definition ?? definition,
        inputDrafts: payload.inputDrafts,
        lastPreviewRunId: payload.lastPreviewRunId,
        updatedAt: "2026-05-26T00:00:02.000Z",
        validationProblems: payload.validationProblems ?? []
      })
    }));

    const { container } = renderBuilder({
      definition,
      initial: false,
      initialLoadedDraft: testDraft({
        definition,
        inputDrafts: { supportRequestText: "the shower wont turn on" },
        updatedAt: "2026-05-26T00:00:01.000Z"
      }),
      updateLoadedDraftOnSave: true,
      useLlm: true,
      onRun
    });
    const runButton = findButton(container, "Run preview");

    await act(async () => {
      runButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });

    expect(apiPostMock).toHaveBeenCalledWith("/api/projects/demo-manufacturing-ops/logic", expect.objectContaining({
      draftId: "draft-1",
      inputDrafts: { supportRequestText: "the shower wont turn on" },
      lastPreviewRunId: "run-1"
    }));
    expect(container.querySelector(".logic-builder-run-panel .logic-run-result-card")).not.toBeNull();
    expect(container.querySelector<HTMLInputElement>("input[aria-label='Support Request Text']")?.value).toBe("the shower wont turn on");
  });

  it("runs the loop tutorial draft from the preview panel and renders loop results", async () => {
    const definition = loopTutorialDefinition();
    const onRun = vi.fn(async () => loopTutorialRun());
    apiPostMock.mockImplementation(async (_url: string, payload: Partial<LogicDraftRecord>) => ({
      ok: true,
      generatedAt: "2026-06-14T00:00:02.000Z",
      draft: testDraft({
        definition: payload.definition ?? definition,
        inputDrafts: payload.inputDrafts,
        lastPreviewRunId: payload.lastPreviewRunId,
        validationProblems: payload.validationProblems ?? []
      })
    }));

    const { container } = renderBuilder({
      definition,
      initialLoadedDraft: testDraft({
        definition,
        inputDrafts: {
          supportRequests: JSON.stringify([
            { id: "req-1", text: "broken shower", priority: "high" },
            { id: "req-2", text: "late checkout", priority: "medium" }
          ])
        }
      }),
      updateLoadedDraftOnSave: true,
      onRun
    });
    const runButton = requireElement<HTMLButtonElement>(container, ".logic-run-footer button");

    await act(async () => {
      runButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });

    expect(onRun).toHaveBeenCalledWith({
      input: {
        supportRequests: [
          { id: "req-1", text: "broken shower", priority: "high" },
          { id: "req-2", text: "late checkout", priority: "medium" }
        ]
      }
    });
    expect(container.querySelector(".logic-builder-run-panel .logic-run-result-card")).not.toBeNull();
    expect(container.textContent).toContain("Loop over requests");
    expect(container.textContent).toContain("Create Support Request");
    expect(container.textContent).toContain("broken shower");
    expect(container.textContent).toContain("late checkout");
    expect(container.textContent).toMatch(/2 iterations|2 次迭代/);
    expect(container.textContent).toContain("severityRank");
  });

  it("opens the publish configuration panel instead of publishing immediately", async () => {
    const { container } = renderBuilder({ definition: useLlmDefinition(), ontology: testOntology() });
    const publishButton = requireElement<HTMLButtonElement>(container, ".logic-builder-publish-action");
    expect(container.querySelector(".logic-builder.is-debugger-collapsed")).not.toBeNull();

    await act(async () => {
      publishButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });

    expect(container.querySelector(".logic-publish-config-panel")).not.toBeNull();
    expect(container.querySelector(".logic-builder.is-publish-config-open")).not.toBeNull();
    expect(container.querySelector(".logic-builder.is-debugger-collapsed")).not.toBeNull();
    expect(container.querySelector(".logic-builder.is-debugger-open")).toBeNull();
    expect(apiPostMock).not.toHaveBeenCalled();
  });

  it("shows the unpublished usage panel from the usage rail item", async () => {
    const { container } = renderBuilder({
      definition: useLlmDefinition(),
      initial: false,
      ontology: testOntology(),
      useLlm: true
    });

    await act(async () => {
      findButton(container, "Usage").dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });
    await waitForSelector(container, ".logic-usage-state.is-unpublished");

    expect(container.querySelector(".logic-builder-run-panel.is-usage")).not.toBeNull();
    expect(container.querySelector(".logic-usage-state.is-unpublished")).not.toBeNull();
    expect(container.textContent).toContain("Function is not published");

    await act(async () => {
      requireElement<HTMLButtonElement>(container, ".logic-usage-publish-button")
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });

    expect(container.querySelector(".logic-publish-config-panel")).not.toBeNull();
  });

  it("shows published function usage details from the editable builder", async () => {
    const { container } = renderBuilder({
      definition: publishedFunctionDefinition(),
      initial: false,
      ontology: testOntology(),
      useLlm: true
    });

    await act(async () => {
      findButton(container, "Usage").dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });

    expect(container.querySelector(".logic-builder-run-panel.is-usage")).not.toBeNull();
    expect(container.querySelector(".logic-usage-state.is-published")).not.toBeNull();
    expect(container.querySelector(".logic-usage-function-card")).not.toBeNull();
    expect(container.querySelector(".logic-usage-runtime-note")).not.toBeNull();
    expect(container.querySelector(".logic-usage-secondary-action")).toBeNull();
    expect(container.querySelector(".logic-usage-app-list")).toBeNull();
    expect(container.textContent).toContain("API function");
  });

  it("dedicates the Evals rail to the evaluation panel", async () => {
    const { container } = renderBuilder({ definition: publishedFunctionDefinition(), initial: false });

    await act(async () => {
      findButton(container, "Evals").dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });

    expect(container.querySelector(".logic-eval-panel")).not.toBeNull();
    expect(container.querySelector(".logic-run-section")).toBeNull();
    expect(container.textContent).toContain("Eval suites");
  });

  it("loads project-scoped immutable version history from the Versions rail", async () => {
    const definition = publishedFunctionDefinition();
    const version: LogicFunctionVersionRecord = {
      functionId: definition.id,
      familyId: definition.familyId ?? "logic-family-test",
      version: definition.version,
      definition,
      compatibility: { compatible: true, problems: [] },
      release: { kind: "publish", buildId: "build-1", artifactSha256: "sha-1" },
      publishedAt: "2026-05-26T00:00:02.000Z",
      publishedBy: "test-user"
    };
    apiGetMock.mockResolvedValue({
      ok: true,
      generatedAt: "2026-05-26T00:00:03.000Z",
      functionId: definition.id,
      versions: [version]
    });
    const { container } = renderBuilder({ definition, initial: false });

    await act(async () => {
      findButton(container, "Versions").dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });
    await waitForSelector(container, ".logic-version-card");

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/logic/functions/logic.published.draft-1/versions?projectId=demo-manufacturing-ops"
    );
    expect(container.querySelector(".logic-builder-run-panel.is-versions")).not.toBeNull();
    expect(container.textContent).toContain("Version history");
    expect(container.textContent).toContain("v1.0.0");
    expect(container.textContent).toContain("Published by test-user");
    expect(container.textContent).toContain("Published versions are immutable.");
  });

  it("compares persisted block definitions between two published versions", async () => {
    const definition = publishedFunctionDefinition();
    const baselineBlock = definition.blocks[0];
    if (!baselineBlock) throw new Error("Expected the published test function to contain a block");
    const baselineDefinition = cloneDemoRecord(definition);
    baselineDefinition.version = "0.9.0";
    const targetDefinition = cloneDemoRecord(definition);
    targetDefinition.blocks = [
      { ...baselineBlock, label: "Changed severity block" },
      { id: "added-array", kind: "create_array", label: "Added array block" }
    ];
    const baseline: LogicFunctionVersionRecord = {
      functionId: definition.id,
      familyId: definition.familyId ?? "logic-family-test",
      version: "0.9.0",
      definition: baselineDefinition,
      publishedAt: "2026-05-25T00:00:02.000Z",
      publishedBy: "previous-user"
    };
    const target: LogicFunctionVersionRecord = {
      functionId: definition.id,
      familyId: definition.familyId ?? "logic-family-test",
      version: definition.version,
      definition: targetDefinition,
      publishedAt: "2026-05-26T00:00:02.000Z",
      publishedBy: "test-user"
    };
    apiGetMock.mockResolvedValue({ ok: true, generatedAt: "2026-05-26T00:00:03.000Z", functionId: definition.id, versions: [target, baseline] });
    const { container } = renderBuilder({ definition, initial: false });

    await act(async () => {
      findButton(container, "Versions").dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });

    expect(container.querySelector(".logic-version-comparison")).not.toBeNull();
    expect(container.textContent).toContain("Compare versions");
    expect(container.textContent).toContain("1 added");
    expect(container.textContent).toContain("1 modified");
    expect(container.textContent).toContain("Added array block");
    expect(container.textContent).toContain("Changed severity block");
  });

  it("renders published functions through the editable Use LLM canvas", async () => {
    const { container } = renderBuilder({
      definition: publishedFunctionDefinition(),
      initial: false,
      useLlm: true
    });

    expect(container.querySelector(".logic-builder.is-use-llm")).not.toBeNull();
    expect(container.querySelector(".logic-builder-output-card.is-use-llm")).not.toBeNull();
    expect(container.querySelector(".logic-builder-run-panel.is-preview")).toBeNull();
    expect(container.querySelector(".logic-builder-run-panel .logic-run-recent")).not.toBeNull();
    expect(container.querySelector(".logic-builder.is-debugger-collapsed")).not.toBeNull();
  });

  it("routes published function runs through the configured execution callback", async () => {
    const onRun = vi.fn(async () => testRun({}));
    const onRunConfigured = vi.fn(async () => testRun({ supportRequestText: "late checkout" }));
    const { container } = renderBuilder({
      definition: publishedFunctionDefinition(),
      initial: false,
      onRun,
      onRunConfigured,
      useLlm: true
    });
    const input = requireElement<HTMLInputElement>(container, "input[aria-label='Support Request Text']");

    await act(async () => {
      setNativeInputValue(input, "late checkout");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      requireElement<HTMLButtonElement>(container, ".logic-run-footer button")
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });

    expect(onRunConfigured).toHaveBeenCalledWith({
      dryRun: false,
      input: { supportRequestText: "late checkout" },
      mode: "proposal"
    });
    expect(onRun).not.toHaveBeenCalled();
  });

  it("shows function-scoped recent runs from the runtime history", () => {
    const definition = publishedFunctionDefinition();
    const matchingRun = { ...testRun({ supportRequestText: "late checkout" }), functionId: definition.id, runId: "published-run-1" };
    const unrelatedRun = { ...testRun({ supportRequestText: "other function" }), functionId: "logic.other", runId: "other-run-1" };
    const { container } = renderBuilder({
      definition,
      executionHistory: {
        evalRuns: [],
        functionId: definition.id,
        loadingEvalRuns: false,
        loadingRuns: false,
        runs: [matchingRun, unrelatedRun]
      },
      initial: false,
      useLlm: true
    });

    expect(container.querySelector(".logic-run-recent")?.textContent).toContain("1 completed runs");
    expect(container.querySelectorAll(".logic-run-recent > button")).toHaveLength(1);
    expect(container.textContent).toContain("late checkout");
  });

  it("publishes draft metadata from the publish panel", async () => {
    const definition = supportRequestLogicDefinition();
    const onDraftPublished = vi.fn();
    apiPostMock.mockImplementation(async (_url: string, payload: Partial<LogicDraftRecord>) => ({
      ok: true,
      generatedAt: "2026-05-26T00:00:02.000Z",
      draft: testDraft({
        definition: payload.definition ?? definition,
        inputDrafts: payload.inputDrafts,
        status: payload.status ?? "publish_ready",
        updatedAt: "2026-05-26T00:00:02.000Z",
        validationProblems: payload.validationProblems ?? []
      })
    }));
    const { container } = renderBuilder({
      definition,
      onDraftPublished,
      ontology: testOntology()
    });

    await act(async () => {
      requireElement<HTMLButtonElement>(container, ".logic-builder-publish-action")
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });
    expect(container.querySelector(".logic-publish-object-type-options")).toBeNull();
    const objectBindings = requireElement<HTMLElement>(container, ".logic-publish-object-bindings");
    expect(objectBindings.textContent).toContain("Support Request");
    expect(objectBindings.textContent).toContain("SupportRequest");
    const objectActionSummary = requireElement<HTMLElement>(container, ".logic-publish-object-action-summary");
    expect(objectActionSummary.textContent).toContain("Support Request");
    expect(objectActionSummary.textContent).toContain("Create Support Request");
    expect(objectActionSummary.textContent).toContain("Edit Support Request");
    expect(objectActionSummary.textContent).toContain("Delete Support Request");
    expect(objectActionSummary.textContent).toContain("Support Request Text: string");
    expect(objectActionSummary.textContent).toContain("Severity: string");

    await act(async () => {
      requireElement<HTMLButtonElement>(container, ".logic-publish-config-submit")
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });
    await waitForSelector(container, ".logic-publish-success-dialog");

    expect(apiPostMock).toHaveBeenCalledWith("/api/projects/demo-manufacturing-ops/logic", expect.objectContaining({
      status: "publish_ready",
      definition: expect.objectContaining({
        id: "supportTriage",
        publication: expect.objectContaining({
          ontologySpaceId: "test",
          objectTypeIds: ["SupportRequest"],
          surfaces: expect.arrayContaining(["api", "agent_tool", "automate", "workshop", "mcp_server"])
        }),
        ontologyBinding: expect.objectContaining({ objectTypeIds: ["SupportRequest"] }),
        execution: expect.objectContaining({ scope: "user_scoped" }),
        tags: expect.arrayContaining(["ontology:test", "publish-surface:api"])
      })
    }));
    const publishedDefinition = apiPostMock.mock.calls.at(-1)?.[1]?.definition as LogicFunctionDefinition;
    expect(publishedDefinition.tags.some((tag) => tag.startsWith("security:"))).toBe(false);
    expect(onDraftPublished).toHaveBeenCalled();
    expect(container.querySelector(".logic-publish-success-dialog")).not.toBeNull();
    expect(container.querySelector(".logic-publish-success-runtime-note")).not.toBeNull();
    expect(container.querySelector(".logic-publish-success-apps")).toBeNull();
    expect(container.querySelector(".logic-publish-config-panel")).toBeNull();
  });

  it("routes publish success action creation to the ontology action type wizard", async () => {
    const definition = supportRequestLogicDefinition();
    const onCreateActionType = vi.fn();
    apiPostMock.mockImplementation(async (_url: string, payload: Partial<LogicDraftRecord>) => ({
      ok: true,
      generatedAt: "2026-05-26T00:00:02.000Z",
      draft: testDraft({
        definition: payload.definition ?? definition,
        inputDrafts: payload.inputDrafts,
        publishedAt: "2026-05-26T00:00:02.000Z",
        publishedFunctionId: "logic.published.draft-1",
        status: "publish_ready",
        updatedAt: "2026-05-26T00:00:02.000Z",
        validationProblems: payload.validationProblems ?? []
      })
    }));
    const { container } = renderBuilder({
      definition,
      onCreateActionType,
      ontology: testOntology()
    });

    await act(async () => {
      requireElement<HTMLButtonElement>(container, ".logic-builder-publish-action")
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });

    await act(async () => {
      requireElement<HTMLButtonElement>(container, ".logic-publish-config-submit")
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });

    await act(async () => {
      requireElement<HTMLButtonElement>(container, ".logic-publish-success-create-action")
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await flushPromises();
    });

    expect(onCreateActionType).toHaveBeenCalledWith(expect.objectContaining({
      kind: "actionType",
      source: "aipLogicPublishedFunction",
      title: "Support triage",
      publishedFunction: expect.objectContaining({
        functionId: "logic.published.draft-1",
        title: "Support triage",
        version: "0.1.0",
        publishedAt: "2026-05-26T00:00:02.000Z"
      }),
      returnTo: expect.objectContaining({
        section: "aipLogic",
        functionId: "logic.published.draft-1"
      })
    }));
    expect(container.querySelector(".logic-publish-success-dialog")).toBeNull();
  });
});

function renderBuilder({
  draftLoadRevision = 0,
  definition = testDefinition(),
  initial = true,
  initialDraftConfig = testConfig,
  initialLoadedDraft = null,
  ontology = null,
  actionTypes = [],
  functionDefinitions = [],
  onAddControlFlowBlock = () => undefined,
  onAddFunction,
  onDraftPublished = vi.fn(),
  onDraftConfigChange = vi.fn(),
  onCreateActionType = vi.fn(),
  onAddSemanticSearch = () => undefined,
  onAddUseLlm = () => undefined,
  onUpdateInput = () => undefined,
  semanticSearch = false,
  updateLoadedDraftOnSave = false,
  useLlm = false,
  onRun = vi.fn(async () => testRun({})),
  executionHistory,
  onRunConfigured
}: {
  draftLoadRevision?: number;
  definition?: LogicFunctionDefinition;
  initial?: boolean;
  initialDraftConfig?: LogicDraftBuilderConfig;
  initialLoadedDraft?: LogicDraftRecord | null;
  ontology?: OntologyRegistryResponse | null;
  actionTypes?: ActionType[];
  functionDefinitions?: LogicFunctionDefinition[];
  onAddControlFlowBlock?: (kind: "condition" | "loop" | "array_to_list" | "create_array" | "create_variable" | "query_objects" | "execute_function") => void;
  onAddFunction?: (definition: LogicFunctionDefinition) => void;
  onDraftPublished?: (draft: LogicDraftRecord) => void | Promise<void>;
  onDraftConfigChange?: (patch: Partial<LogicDraftBuilderConfig>) => void;
  onCreateActionType?: (request: OntologyActionTypeCreateRequest) => void;
  onAddSemanticSearch?: () => void;
  onAddUseLlm?: () => void;
  onUpdateInput?: (index: number, patch: LogicInputPatch) => void;
  semanticSearch?: boolean;
  updateLoadedDraftOnSave?: boolean;
  useLlm?: boolean;
  onRun?: (options?: { input?: Record<string, unknown> }) => Promise<LogicFunctionRunRecord | null>;
  executionHistory?: {
    functionId: string | null;
    runs: LogicFunctionRunRecord[];
    evalRuns: LogicEvalRunRecord[];
    loadingRuns: boolean;
    loadingEvalRuns: boolean;
  };
  onRunConfigured?: (options?: LogicRunOptions) => Promise<LogicFunctionRunRecord | null>;
} = {}): { container: HTMLDivElement } {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const i18n = createI18n("en-US");
  mountedRoots.push({ root, container });
  function TestHost() {
    const [contextActions, setContextActions] = useState<ReactNode | null>(null);
    const [contextCrumb, setContextCrumb] = useState<ReactNode | null>(null);
    const [contextMenu, setContextMenu] = useState<ReactNode | null>(null);
    const [loadedDraft, setLoadedDraft] = useState<LogicDraftRecord | null>(initialLoadedDraft);
    const [draftConfig, setDraftConfig] = useState<LogicDraftBuilderConfig>(initialDraftConfig);
    return (
      <I18nProvider value={i18n}>
        <ProductContextActionsProvider
          setActions={setContextActions}
          setCrumb={setContextCrumb}
          setMenu={setContextMenu}
        >
          <div className="test-product-context-crumb">{contextCrumb}</div>
          <div className="test-product-context-menu">{contextMenu}</div>
          <div className="test-product-context-actions">{contextActions}</div>
          <LogicBuilder
            actionTypes={actionTypes}
            canPasteBlock={false}
            functionDefinitions={functionDefinitions}
            definition={definition}
            draftConfig={draftConfig}
            draftLoadRevision={draftLoadRevision}
            evalSuites={[]}
            initial={initial}
            loadedDraft={loadedDraft}
            modelOptions={["deepseek-v4-flash", "deepseek-v4-pro", "runtime-default", "registered-chat-model"]}
            ontology={ontology}
            projectId="demo-manufacturing-ops"
            projectName="Test project"
            running={false}
            runningEvalSuiteId={null}
            semanticSearch={semanticSearch}
            useLlm={useLlm}
            onAddAction={() => undefined}
            onAddControlFlowBlock={onAddControlFlowBlock}
            onAddFunction={onAddFunction}
            onAddInput={() => undefined}
            onAddSemanticSearch={onAddSemanticSearch}
            onAddUseLlm={onAddUseLlm}
            onCopyBlock={() => undefined}
            onDraftConfigChange={(patch) => {
              setDraftConfig((current) => ({ ...current, ...patch }));
              onDraftConfigChange(patch);
            }}
            onDraftDefinitionChange={() => undefined}
            onDraftDeleted={() => undefined}
            onDraftPublished={onDraftPublished}
            onDraftSaved={(draft) => {
              if (updateLoadedDraftOnSave) setLoadedDraft(draft);
            }}
            onLoadDraft={() => undefined}
            onCreateActionType={onCreateActionType}
            onOpenAipControl={() => undefined}
            onPasteBlock={() => undefined}
            onProjectHome={() => undefined}
            onRemoveInput={() => undefined}
            onReorderInput={() => undefined}
            onRun={onRun}
            onRunConfigured={onRunConfigured}
            executionHistory={executionHistory}
            onRunEvalSuite={async () => null}
            onUpdateActionInputBinding={() => undefined}
            onUpdateBlockCondition={() => undefined}
            onUpdateBlockInputRefs={() => undefined}
            onUpdateBlockLoopConfiguration={() => undefined}
            onUpdateBlockLabel={() => undefined}
            onUpdateInput={onUpdateInput}
          />
        </ProductContextActionsProvider>
      </I18nProvider>
    );
  }
  act(() => {
    root.render(<TestHost />);
  });
  return { container };
}

const testConfig: LogicDraftBuilderConfig = {
  evidenceToolEnabled: false,
  model: "registered-chat-model",
  outputType: "string",
  systemPrompt: "",
  taskPrompt: ""
};

function testDefinition(): LogicFunctionDefinition {
  return {
    id: "logic-1",
    title: "Support triage",
    description: "",
    version: "0.1.0",
    status: "draft",
    inputs: [
      { id: "supportRequestText", label: "Support Request Text", type: "string", required: true }
    ],
    outputs: [
      { id: "severity", label: "Severity", type: "string", required: true }
    ],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: [],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "proposal",
      allowedModes: ["read_only", "proposal"],
      reviewPolicy: "proposal_required",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-05-26T00:00:00.000Z"
  };
}

function useLlmDefinition(): LogicFunctionDefinition {
  return {
    ...testDefinition(),
    blocks: [
      {
        id: "use-llm",
        kind: "use_llm",
        label: "Categorize and Determine Severity",
        inputRefs: ["supportRequestText"],
        outputKey: "severity",
        prompt: "Categorize the request.",
        model: "registered-chat-model"
      }
    ]
  };
}

function supportRequestLogicDefinition(): LogicFunctionDefinition {
  const definition = useLlmDefinition();
  return {
    ...definition,
    ontologyBinding: {
      ...definition.ontologyBinding,
      objectTypeIds: ["SupportRequest"]
    }
  };
}

function halloweenMonsterAssignmentDefinition(): LogicFunctionDefinition {
  const definition = cloneDemoRecord(officialHalloweenLogicDefinition);
  return {
    ...definition,
    publication: undefined,
    status: "draft",
    outputs: [],
    blocks: []
  };
}

function halloweenSemanticSearchDefinition({
  blockLabel = "logic.semanticSearch"
}: { blockLabel?: string } = {}): LogicFunctionDefinition {
  const definition = cloneDemoRecord(officialHalloweenLogicDefinition);
  const semanticBlock = officialHalloweenSemanticSearchBlock();
  const semanticOutput = officialHalloweenOutput("hauntedHouseCandidates");
  return {
    ...definition,
    publication: undefined,
    status: "draft",
    outputs: [semanticOutput],
    blocks: [
      {
        ...semanticBlock,
        label: blockLabel,
        outputKey: semanticOutput.id
      }
    ]
  };
}

function halloweenUseLlmDefinition(): LogicFunctionDefinition {
  return {
    ...cloneDemoRecord(officialHalloweenLogicDefinition),
    publication: undefined,
    status: "draft"
  };
}

function halloweenSemanticSearchConfig(): NonNullable<LogicBlockDefinition["semanticSearch"]> {
  return cloneDemoRecord(officialHalloweenSemanticSearchBlock().semanticSearch);
}

function halloweenRagFrame0709Config(): LogicDraftBuilderConfig {
  return {
    ...testConfig,
    model: officialHalloweenUseLlmModel(),
    systemPrompt: officialHalloweenUseLlmBlockPrompt(),
    taskPrompt: halloweenTaskPromptFrame0709()
  };
}

function halloweenTaskPromptFrame0709(): string {
  const description = officialHalloweenLogicDefinition.description;
  if (typeof description === "string") return description;
  const prompt = description?.default;
  if (!prompt) throw new Error("official Halloween Logic demo asset is missing the task prompt");
  return prompt;
}

function halloweenRagPreviewRun(monsterName: string): LogicFunctionRunRecord {
  const assetRun = officialHalloweenPreviewRuns.runs.find((entry) => entry.monsterName === monsterName);
  if (!assetRun) throw new Error(`official Halloween Logic demo asset is missing preview run for ${monsterName}`);
  return cloneDemoRecord(assetRun.run);
}

function monsterNameFromRunOptions(options?: LogicRunOptions): string {
  const monster = options?.input?.monster;
  if (monster && typeof monster === "object" && "properties" in monster) {
    const properties = monster.properties;
    if (properties && typeof properties === "object" && "Name" in properties && typeof properties.Name === "string") {
      return properties.Name;
    }
  }
  if (monster && typeof monster === "object" && "objectId" in monster && typeof monster.objectId === "string") {
    const row = officialHalloweenMonsterRows.find((candidate) => candidate.monster_id === monster.objectId);
    return row?.monster_name ?? monster.objectId;
  }
  throw new Error("official Halloween Logic preview requires an explicit Monster object");
}

function mockHalloweenObjectRecords() {
  const records = officialHalloweenMonsterRows.map(halloweenMonsterRecord);
  apiGetMock.mockImplementation(async (url: string) => {
    if (!url.startsWith("/api/objects?")) return {};
    return {
      ok: true,
      kind: "platform_object_query",
      generatedAt: "2026-06-21T00:00:00.000Z",
      objectTypeId: officialHalloweenMonsterObjectTypeId(),
      items: records,
      page: { limit: 30, nextCursor: null },
      total: { lowerBound: records.length, exact: records.length }
    };
  });
}

function halloweenMonsterRecord(row: Record<string, string>) {
  return {
    objectTypeId: officialHalloweenMonsterObjectTypeId(),
    objectId: row.monster_id,
    displayName: row.monster_name,
    properties: {
      "Monster Id": row.monster_id,
      Name: row.monster_name,
      Type: row.monster_type,
      "Scare Level": row.scare_level,
      Mobility: row.mobility,
      "Preferred Vibe": row.preferred_vibe,
      Notes: row.notes,
      "Profile Text": row.profile_text
    }
  };
}

function loopTutorialDefinition(): LogicFunctionDefinition {
  return {
    ...testDefinition(),
    id: "draft-loop-video-verification",
    title: "Loop video verification",
    inputs: [
      {
        id: "supportRequests",
        label: "Support Requests",
        type: "object_set",
        required: true,
        structFields: [
          { id: "text", name: "Text", type: "string", required: true },
          { id: "priority", name: "Priority", type: "string", required: false }
        ]
      }
    ],
    outputs: [
      { id: "supportRequestList", label: "Support request list", type: "object_set", required: true },
      { id: "loopResult", label: "Loop result", type: "object_set", required: true }
    ],
    blocks: [
      {
        id: "array-to-list",
        kind: "array_to_list",
        label: "Array to List",
        inputRefs: ["supportRequests"],
        condition: "supportRequests",
        outputKey: "supportRequestList"
      },
      {
        id: "loop",
        kind: "loop",
        label: "Loop over requests",
        inputRefs: ["supportRequestList"],
        outputKey: "loopResult",
        loop: {
          collectionRef: "supportRequestList",
          elementVariable: "element",
          indexVariable: "index"
        }
      },
      {
        id: "create-support-request",
        kind: "apply_action",
        label: "Create Support Request",
        parentBlockId: "loop",
        parentPath: "body",
        inputBindings: {
          requestText: "element.text",
          severityRank: "index"
        },
        actionTypeId: "create-support-request"
      }
    ]
  };
}

function publishedFunctionDefinition(): LogicFunctionDefinition {
  return {
    ...useLlmDefinition(),
    id: "logic.published.draft-1",
    version: "1.0.0",
    status: "beta",
    ontologyBinding: {
      objectTypeIds: ["SupportRequest"],
      readPolicy: "current_user"
    },
    publication: {
      ontologySpaceId: "test",
      objectTypeIds: ["SupportRequest"],
      surfaces: ["object_action", "automate", "workshop", "api", "agent_tool", "mcp_server"]
    },
    tags: ["published-draft", "ontology:test", "publish-surface:api"],
    updatedAt: "2026-05-26T00:00:02.000Z"
  };
}

function testDraft(patch: Partial<LogicDraftRecord> = {}): LogicDraftRecord {
  const definition = testDefinition();
  return {
    draftId: "draft-1",
    status: "validated",
    title: definition.title,
    definition,
    inputDrafts: {},
    validationProblems: [],
    createdAt: "2026-05-26T00:00:00.000Z",
    updatedAt: "2026-05-26T00:00:01.000Z",
    ...patch
  };
}

function halloweenOntology(): OntologyRegistryResponse {
  const ontology = testOntology();
  return {
    ...ontology,
    objectTypes: [
      {
        id: "bdb3dd9c-302c-4290-8789-b565e9b6190c",
        name: "Haunted House",
        pluralName: "Haunted Houses",
        label: "Haunted House",
        description: "Haunted house objects from the demo hauntology pipeline.",
        category: "project-output",
        primaryKey: "House Id",
        displayField: "Name",
        dataSources: ["dataset:official-demo:ri.foundry.main.dataset.haunted-houses"],
        properties: [
          { id: "House Id", label: "House Id", type: "string", required: true },
          { id: "Capacity", label: "Capacity", type: "number" },
          { id: "Description", label: "Description", type: "string" },
          { id: "Embedding", label: "Embedding", type: "vector" },
          { id: "Lat", label: "Lat", type: "number" },
          { id: "Lng", label: "Lng", type: "number" },
          { id: "Location", label: "Location", type: "string" },
          { id: "Name", label: "Name", type: "string" },
          { id: "Scare Aura", label: "Scare Aura", type: "number" },
          { id: "Vibe", label: "Vibe", type: "string" }
        ],
        tools: [],
        sampleCount: 5
      },
      {
        id: "b19ea211-5a73-4733-b02a-106a35e00b33",
        name: "Monster",
        label: "Monster",
        description: "Monster objects from the demo hauntology pipeline.",
        category: "project-output",
        primaryKey: "Monster Id",
        displayField: "Name",
        dataSources: ["dataset:official-demo:ri.foundry.main.dataset.monsters"],
        properties: [
          { id: "Monster Id", label: "Monster Id", type: "string", required: true },
          { id: "Name", label: "Name", type: "string" },
          { id: "Mobility", label: "Mobility", type: "string" },
          { id: "Notes", label: "Notes", type: "string" },
          { id: "Preferred Vibe", label: "Preferred Vibe", type: "string" },
          { id: "Profile Text", label: "Profile Text", type: "string" },
          { id: "Scare Level", label: "Scare Level", type: "number" }
        ],
        tools: [],
        sampleCount: 9
      }
    ]
  };
}

function testOntology(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-05-26T00:00:00.000Z",
    version: "test",
    summary: {
      nodeTypes: 1,
      linkTypes: 0,
      dataSources: 0,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 0
    },
    objectTypes: [
      {
        id: "SupportRequest",
        label: "Support Request",
        description: "Support request object",
        category: "support",
        primaryKey: "id",
        displayField: "title",
        dataSources: [],
        properties: [],
        tools: []
      }
    ],
    links: [],
    dataSources: [],
    sourceMappings: [],
    queryPatterns: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: {
        ok: true,
        errors: [],
        warnings: []
      }
    },
    governance: {
      configurable: false,
      graphDatabase: false,
      versionedDefinitions: false,
      approvalRequiredForChanges: false,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}

function loopTutorialRun(): LogicFunctionRunRecord {
  return {
    runId: "run-loop-video",
    functionId: "draft-loop-video-verification",
    status: "completed",
    mode: "proposal",
    actor: "foundry-web",
    startedAt: "2026-06-14T00:00:00.000Z",
    completedAt: "2026-06-14T00:00:01.000Z",
    input: {
      supportRequests: [
        { id: "req-1", text: "broken shower", priority: "high" },
        { id: "req-2", text: "late checkout", priority: "medium" }
      ]
    },
    outputs: {
      supportRequestList: [
        { id: "req-1", text: "broken shower", priority: "high" },
        { id: "req-2", text: "late checkout", priority: "medium" }
      ],
      loopResult: {
        itemCount: 2,
        proposals: [
          { requestText: "broken shower", severityRank: 0 },
          { requestText: "late checkout", severityRank: 1 }
        ]
      }
    },
    blocks: [
      {
        blockId: "array-to-list",
        kind: "array_to_list",
        label: "Array to List",
        status: "completed",
        summary: "Converted 2 records to a list",
        outputPreview: [
          { id: "req-1", text: "broken shower", priority: "high" },
          { id: "req-2", text: "late checkout", priority: "medium" }
        ]
      },
      {
        blockId: "loop",
        kind: "loop",
        label: "Loop over requests",
        status: "completed",
        summary: "Looped over 2 requests",
        outputPreview: {
          iterations: [
            {
              index: 0,
              element: { id: "req-1", text: "broken shower", priority: "high" },
              transformedValue: { actionTypeId: "create-support-request", requestText: "broken shower", severityRank: 0 }
            },
            {
              index: 1,
              element: { id: "req-2", text: "late checkout", priority: "medium" },
              transformedValue: { actionTypeId: "create-support-request", requestText: "late checkout", severityRank: 1 }
            }
          ]
        }
      }
    ],
    trace: [],
    problems: [],
    proposalRequired: true,
    audit: {
      actionProposals: 2,
      llmBlocks: 0,
      toolCalls: 0
    }
  };
}

function testRun(input: Record<string, unknown>): LogicFunctionRunRecord {
  return {
    runId: "run-1",
    functionId: "logic-1",
    status: "completed",
    mode: "proposal",
    actor: "foundry-web",
    startedAt: "2026-05-26T00:00:00.000Z",
    completedAt: "2026-05-26T00:00:01.000Z",
    input,
    outputs: { severity: "low" },
    blocks: [],
    trace: [],
    problems: [],
    proposalRequired: false,
    audit: {
      toolCalls: 0,
      actionProposals: 0,
      llmBlocks: 0
    }
  };
}

function requireElement<T extends Element>(container: ParentNode, selector: string): T {
  const element = container.querySelector(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element as T;
}

function hasSelectValue(container: ParentNode, value: string): boolean {
  return Array.from(container.querySelectorAll<HTMLSelectElement>("select"))
    .some((select) => select.value === value);
}

function findButton(container: ParentNode, text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find((candidate) =>
    candidate.textContent?.includes(text)
  );
  if (!button) throw new Error(`Missing button: ${text}`);
  return button;
}

function setNativeInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const valueSetter = Object.getOwnPropertyDescriptor(input.constructor.prototype, "value")?.set;
  valueSetter?.call(input, value);
}

async function flushPromises(): Promise<void> {
  await new Promise((resolve) => globalThis.setTimeout(resolve, 25));
  await new Promise((resolve) => globalThis.setTimeout(resolve, 25));
}

async function waitForSelector(container: ParentNode, selector: string): Promise<void> {
  await vi.waitFor(() => {
    expect(container.querySelector(selector)).not.toBeNull();
  }, { timeout: 5_000 });
}
