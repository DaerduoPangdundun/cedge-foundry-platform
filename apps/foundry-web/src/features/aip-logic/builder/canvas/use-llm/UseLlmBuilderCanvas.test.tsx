// @vitest-environment happy-dom

import { act, useState } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../../i18n";
import { I18nProvider } from "../../../../../i18n/context";
import type { LogicBlockDefinition, LogicParameterDefinition, OntologyRegistryResponse } from "../../../../../shared/types";
import { FORMATTED_HANDBOOK_CONTEXT_BLOCK_ID, FORMATTED_HANDBOOK_CONTEXT_OUTPUT_ID } from "../../../AipLogicModel";
import type { LogicDraftBuilderConfig } from "../../logic-models";
import { UseLlmBuilderCanvas } from "./UseLlmBuilderCanvas";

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
    intent,
    loading,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) {
    return React.createElement("button", props, children ?? String(icon ?? rightIcon ?? ""));
  }

  function Icon({ icon }: { icon?: string }) {
    return React.createElement("span", { "data-icon": icon });
  }

  function FormGroup({ children, label }: { children?: React.ReactNode; label?: React.ReactNode }) {
    return React.createElement("label", null, label, children);
  }

  function HTMLSelect({ options, ...props }: SelectHTMLAttributes<HTMLSelectElement> & {
    options?: Array<{ value: string; label: string }>;
  }) {
    return React.createElement("select", props, options?.map((option) => React.createElement(
      "option", { key: option.value, value: option.value }, option.label
    )));
  }

  function NumericInput({ onValueChange, ...props }: InputHTMLAttributes<HTMLInputElement> & {
    onValueChange?: (value: number, text: string) => void;
  }) {
    return React.createElement("input", {
      ...props,
      type: "number",
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => onValueChange?.(
        Number(event.currentTarget.value), event.currentTarget.value
      )
    });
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

  function Switch({
    checked,
    children,
    label,
    onChange,
    ...props
  }: React.InputHTMLAttributes<HTMLInputElement> & { label?: React.ReactNode }) {
    return React.createElement(
      "label",
      null,
      React.createElement("input", { ...props, type: "checkbox", checked, onChange }),
      children ?? label
    );
  }

  return {
    Button,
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
    Switch,
    Tag
  };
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

describe("UseLlmBuilderCanvas", () => {
  it("edits the block title inline, preserves spaces, and returns to display mode", () => {
    const { container } = renderCanvas();

    expect(container.querySelector(".logic-builder-llm-title-input")).toBeNull();
    const display = requireElement<HTMLButtonElement>(container, ".logic-builder-llm-title-display");
    expect(display.textContent).toBe("Categorize");

    act(() => {
      display.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const input = requireElement<HTMLInputElement>(container, ".logic-builder-llm-title-input");
    const spaceEvent = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: " " });
    act(() => {
      input.dispatchEvent(spaceEvent);
    });
    expect(spaceEvent.defaultPrevented).toBe(false);

    act(() => {
      setNativeInputValue(input, "Categorize and determine Severity");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
    });

    expect(container.querySelector(".logic-builder-llm-title-input")).toBeNull();
    expect(requireElement<HTMLButtonElement>(container, ".logic-builder-llm-title-display").textContent)
      .toBe("Categorize and determine Severity");
    expect(requireElement<HTMLElement>(container, ".logic-builder-output-card").textContent)
      .toContain("Categorize and determine Severity");
  });

  it("shows the control-flow block as output when it contains ontology edits", () => {
    const { container } = renderCanvas({ blocks: testBlocksWithCondition, outputs: testOutputsWithCondition });

    const outputCard = requireElement<HTMLElement>(container, ".logic-builder-output-card");

    expect(outputCard.textContent).toContain("Conditional");
    expect(outputCard.textContent).not.toContain("Create Support Request");
  });

  it("shows a floating copy toast instead of an inline block status", () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    const { container } = renderCanvas();
    const copyButton = requireElement<HTMLButtonElement>(container, "[data-tool='copy']");

    act(() => {
      copyButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(writeText).toHaveBeenCalled();
    expect(requireElement<HTMLElement>(container, ".logic-builder-block-toast").textContent)
      .toMatch(/Successfully copied block to clipboard|已将块复制到剪贴板/);
    expect(container.querySelector(".logic-builder-block-status")).toBeNull();
  });

  it("keeps task prompt variables as real editable text", () => {
    const { container } = renderCanvas({
      config: {
        ...testConfig,
        taskPrompt: "客户名称: customerName，客户等级: customerPriority, 投诉内容: complaintText."
      },
      inputs: [
        { id: "customerName", label: "customerName", required: true, type: "string" },
        { id: "customerPriority", label: "customerPriority", required: true, type: "string" },
        { id: "complaintText", label: "complaintText", required: true, type: "string" }
      ]
    });

    const textarea = requireElement<HTMLTextAreaElement>(container, ".logic-builder-task-prompt-input");

    expect(textarea.value).toBe("客户名称: customerName，客户等级: customerPriority, 投诉内容: complaintText.");
    expect(container.querySelector(".logic-builder-task-prompt-token-layer")).toBeNull();
    expect(container.querySelector(".logic-builder-task-variable-token")).toBeNull();
  });

  it("renders semantic search formatting before the LLM and exposes it as a prompt variable", () => {
    const { container } = renderCanvas({
      blocks: testBlocksWithFormattedContext,
      outputs: testOutputsWithFormattedContext
    });

    const pageText = container.textContent ?? "";
    expect(pageText.indexOf("Semantic search")).toBeGreaterThanOrEqual(0);
    expect(pageText.indexOf("Format semantic search results")).toBeGreaterThan(pageText.indexOf("Semantic search"));
    expect(pageText.indexOf("Categorize")).toBeGreaterThan(pageText.indexOf("Format semantic search results"));

    const textarea = requireElement<HTMLTextAreaElement>(container, ".logic-builder-task-prompt-input");
    act(() => {
      setNativeTextAreaValue(textarea, "/");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(requireElement<HTMLElement>(container, ".logic-builder-variable-menu").textContent)
      .toContain("Format semantic search results");
  });

  it("uses ontology metadata to preselect object properties and insert them into the task prompt", () => {
    const { container } = renderCanvas({
      blocks: testBlocksWithFormattedContext,
      inputs: [{
        id: "monster",
        label: "monster",
        objectTypeId: "Monster",
        required: true,
        type: "object"
      }],
      ontology: testOntology
    });

    const textarea = requireElement<HTMLTextAreaElement>(container, ".logic-builder-task-prompt-input");
    act(() => {
      setNativeTextAreaValue(textarea, "Monster details: /");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const variableMenu = requireElement<HTMLElement>(container, ".logic-builder-variable-menu");
    const monsterOption = buttonWithText(variableMenu, "monster");
    act(() => {
      monsterOption.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true, cancelable: true }));
      monsterOption.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });

    const propertyPanel = requireElement<HTMLElement>(container, ".logic-builder-variable-properties");
    expect(propertyPanel.textContent).toContain("Name");
    expect(propertyPanel.textContent).toContain("Mobility");
    expect(propertyPanel.querySelectorAll("button.is-selected")).toHaveLength(2);
    const addButton = buttonWithText(propertyPanel, "Add 2 properties");

    act(() => {
      addButton.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });

    expect(requireElement<HTMLTextAreaElement>(container, ".logic-builder-task-prompt-input").value)
      .toBe("Monster details:\nName: monster.Name\nMobility: monster.Mobility");
  });

  it("surfaces ontology action tools inside the Use LLM card", () => {
    const { container } = renderCanvas({ blocks: testBlocksWithActionTool });

    const llmBlock = requireElement<HTMLElement>(container, ".logic-builder-llm-block");
    expect(llmBlock.textContent).toContain("Create Flight Training Incident Report");
    expect(llmBlock.textContent).toContain("Ontology edits");
  });

  it("restores saved multiline task prompts with enough initial rows", () => {
    const { container } = renderCanvas({
      config: {
        ...testConfig,
        taskPrompt: [
          "客户名称: customerName",
          "客户投诉内容: complaintText",
          "客户等级或合同优先级: assigned queue"
        ].join("\n")
      },
      inputs: [
        { id: "customerName", label: "customerName", required: true, type: "string" },
        { id: "complaintText", label: "complaintText", required: true, type: "string" },
        { id: "assignedQueue", label: "assigned queue", required: true, type: "string" }
      ]
    });

    const wrapper = requireElement<HTMLElement>(container, ".logic-builder-task-prompt-wrap");
    const textarea = requireElement<HTMLTextAreaElement>(container, ".logic-builder-task-prompt-input");

    expect(wrapper.classList.contains("is-filled")).toBe(true);
    expect(textarea.classList.contains("is-filled")).toBe(true);
    expect(Number(textarea.getAttribute("rows"))).toBeGreaterThanOrEqual(4);
    expect(textarea.value).toContain("assigned queue");
    expect(container.querySelector(".logic-builder-task-prompt-token-layer")).toBeNull();
  });

  it("renders persisted per-block model parameters", () => {
    const { container } = renderCanvas({
      config: {
        ...testConfig,
        llmTemperature: 0.4,
        llmMaxTokens: 2048,
        llmThinkingMode: "disabled"
      }
    });
    const section = requireElement<HTMLElement>(container, ".logic-builder-llm-parameters");
    const numbers = Array.from(section.querySelectorAll<HTMLInputElement>('input[type="number"]'));
    expect(numbers.map((input) => input.value)).toEqual(["0.4", "2048"]);
    expect(requireElement<HTMLSelectElement>(section, "select").value).toBe("disabled");
  });
});

function renderCanvas(options: Partial<UseLlmCanvasHarnessProps> = {}): { container: HTMLDivElement } {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });
  act(() => {
    root.render(
      <I18nProvider value={i18n}>
        <UseLlmCanvasHarness {...options} />
      </I18nProvider>
    );
  });
  return { container };
}

type UseLlmCanvasHarnessProps = {
  blocks: LogicBlockDefinition[];
  config: LogicDraftBuilderConfig;
  inputs: LogicParameterDefinition[];
  ontology: OntologyRegistryResponse | null;
  outputs: LogicParameterDefinition[];
};

function UseLlmCanvasHarness({
  blocks = testBlocks,
  config = testConfig,
  inputs = testInputs,
  ontology = null,
  outputs = []
}: Partial<UseLlmCanvasHarnessProps>) {
  const [blockName, setBlockName] = useState("Categorize");
  const [draftConfig, setDraftConfig] = useState(config);
  return (
    <UseLlmBuilderCanvas
      blocks={blocks}
      actionTypes={[]}
      blockName={blockName}
      canPasteBlock={false}
      config={draftConfig}
      debuggerOpen={false}
      inputs={inputs}
      outputs={outputs}
      modelOptions={["registered-chat-model"]}
      ontology={ontology}
      onAddInput={() => undefined}
      onAddAction={() => undefined}
      onAddControlFlowBlock={() => undefined}
      onAddSemanticSearch={() => undefined}
      onAddUseLlm={() => undefined}
      onBlockNameChange={setBlockName}
      onConfigChange={(patch) => setDraftConfig((current) => ({ ...current, ...patch }))}
      onCopyBlock={() => undefined}
      onOpenAipControl={() => undefined}
      onPasteBlock={() => undefined}
      onRemoveInput={() => undefined}
      onReorderInput={() => undefined}
      onRunPreview={() => undefined}
      onUpdateBlockLabel={() => undefined}
      onUpdateBlockCondition={() => undefined}
      onUpdateBlockInputRefs={() => undefined}
      onUpdateBlockLoopConfiguration={() => undefined}
      onUpdateActionInputBinding={() => undefined}
      onUpdateInput={() => undefined}
    />
  );
}

const testConfig: LogicDraftBuilderConfig = {
  evidenceToolEnabled: false,
  model: "registered-chat-model",
  outputType: "string",
  systemPrompt: "",
  taskPrompt: ""
};

const testInputs: LogicParameterDefinition[] = [
  {
    id: "reportText",
    label: "reportText",
    required: true,
    type: "string"
  }
];

const testBlocks: LogicBlockDefinition[] = [
  {
    id: "use-llm",
    kind: "use_llm",
    label: "Use LLM",
    inputRefs: ["reportText"],
    outputKey: "llmAnswer",
    prompt: "",
    model: "registered-chat-model"
  }
];

const testBlocksWithFormattedContext: LogicBlockDefinition[] = [
  {
    id: "semantic-search",
    kind: "execute_function",
    label: "logic.semanticSearch",
    outputKey: "semanticSearch",
    toolName: "search.evidence"
  },
  {
    id: FORMATTED_HANDBOOK_CONTEXT_BLOCK_ID,
    kind: "create_variable",
    label: "logic.findRelevantPartsFormatted",
    inputRefs: ["semanticSearch"],
    outputKey: FORMATTED_HANDBOOK_CONTEXT_OUTPUT_ID
  },
  ...testBlocks
];

const testOutputsWithFormattedContext: LogicParameterDefinition[] = [
  {
    id: "semanticSearch",
    label: "logic.semanticSearch",
    required: true,
    type: "object_set"
  },
  {
    id: FORMATTED_HANDBOOK_CONTEXT_OUTPUT_ID,
    label: "logic.findRelevantPartsFormatted",
    required: true,
    type: "string"
  },
  {
    id: "llmAnswer",
    label: "Use LLM",
    required: true,
    type: "string"
  }
];

const testOntology: OntologyRegistryResponse = {
  ok: true,
  kind: "ontology_registry",
  generatedAt: "2026-06-22T00:00:00.000Z",
  version: "test",
  summary: {
    nodeTypes: 1,
    linkTypes: 0,
    dataSources: 0,
    queryPatterns: 0,
    implementedLinks: 0,
    sampleNodes: 0
  },
  dataSources: [],
  objectTypes: [{
    id: "Monster",
    label: "Monster",
    description: "Monster object type",
    category: "project-output",
    primaryKey: "Monster Id",
    displayField: "Name",
    dataSources: [],
    properties: [
      { id: "Monster Id", label: "Monster Id", required: true, type: "string" },
      { id: "Name", label: "Name", type: "string" },
      { id: "Mobility", label: "Mobility", type: "string" },
      { id: "Profile Text", label: "Profile Text", type: "string" }
    ],
    tools: []
  }],
  links: [],
  sourceMappings: [],
  queryPatterns: [],
  configuration: {
    configured: true,
    root: "test://ontology",
    mode: "configured_overlay",
    files: [],
    validation: {
      ok: true,
      errors: [],
      warnings: []
    }
  },
  governance: {
    configurable: true,
    graphDatabase: false,
    versionedDefinitions: false,
    approvalRequiredForChanges: false,
    notes: []
  },
  gaps: [],
  nextActions: []
};

const testBlocksWithCondition: LogicBlockDefinition[] = [
  ...testBlocks,
  {
    id: "condition",
    kind: "condition",
    label: "Conditional",
    condition: "loyaltyStatus == \"Gold\"",
    outputKey: "conditionResult"
  },
  {
    id: "apply-action",
    kind: "apply_action",
    label: "Create Support Request",
    parentBlockId: "condition",
    parentPath: "then",
    actionTypeId: "ontology:SupportRequest:create",
    outputKey: "createSupportRequestProposal"
  }
];

const testBlocksWithActionTool: LogicBlockDefinition[] = [
  ...testBlocks,
  {
    id: "create-flight-training-incident-report",
    kind: "apply_action",
    label: "Create Flight Training Incident Report",
    actionTypeId: "ontology:FlightTrainingIncidentReport:create",
    outputKey: "incidentReportProposal"
  }
];

const testOutputsWithCondition: LogicParameterDefinition[] = [
  {
    id: "llmAnswer",
    label: "Categorize",
    required: true,
    type: "string"
  },
  {
    id: "conditionResult",
    label: "Conditional",
    required: true,
    type: "string"
  },
  {
    id: "createSupportRequestProposal",
    label: "Create Support Request proposal",
    required: true,
    type: "action_proposal"
  }
];

function requireElement<T extends Element>(container: ParentNode, selector: string): T {
  const element = container.querySelector(selector);
  if (!element) throw new Error(`Expected selector ${selector} to exist.`);
  return element as T;
}

function buttonWithText(container: ParentNode, text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button"))
    .find((item) => item.textContent?.trim() === text);
  if (!button) throw new Error(`Expected button with text ${text} to exist.`);
  return button as HTMLButtonElement;
}

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  if (!setter) throw new Error("HTMLInputElement value setter is unavailable.");
  setter.call(input, value);
}

function setNativeTextAreaValue(input: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  if (!setter) throw new Error("HTMLTextAreaElement value setter is unavailable.");
  setter.call(input, value);
}
