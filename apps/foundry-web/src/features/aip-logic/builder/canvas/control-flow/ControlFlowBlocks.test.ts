// @vitest-environment happy-dom

import {
  act,
  createElement,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { createI18n } from "../../../../../i18n";
import { I18nProvider } from "../../../../../i18n/context";
import type { ActionType, LogicBlockDefinition, LogicFunctionDefinition, LogicParameterDefinition, OntologyRegistryResponse } from "../../../../../shared/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildConditionExpression,
  ControlFlowBlocks,
  parseConditionExpression
} from "./ControlFlowBlocks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
    active,
    children,
    icon,
    minimal,
    outlined,
    rightIcon,
    small,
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
    intent,
    minimal,
    ...props
  }: HTMLAttributes<HTMLSpanElement> & Record<string, unknown>) {
    return React.createElement("span", props, children ?? String(icon ?? ""));
  }

  function TextArea({
    fill,
    ...props
  }: TextareaHTMLAttributes<HTMLTextAreaElement> & Record<string, unknown>) {
    return React.createElement("textarea", props);
  }

  function FormGroup({ children, label }: HTMLAttributes<HTMLDivElement> & { label?: string }) {
    return React.createElement("label", {}, label, children);
  }

  function HTMLSelect({
    fill,
    ...props
  }: SelectHTMLAttributes<HTMLSelectElement> & Record<string, unknown>) {
    return React.createElement("select", props);
  }

  function InputGroup(props: InputHTMLAttributes<HTMLInputElement>) {
    return React.createElement("input", props);
  }

  function NumericInput(props: InputHTMLAttributes<HTMLInputElement> & Record<string, unknown>) {
    return React.createElement("input", { ...props, type: "number" });
  }

  function Switch({
    label,
    ...props
  }: InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
    return React.createElement("label", {}, React.createElement("input", { ...props, type: "checkbox" }), label);
  }

  return { Button, FormGroup, HTMLSelect, Icon, InputGroup, NumericInput, Switch, Tag, TextArea };
});

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];
const i18n = createI18n("en-US");

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => {
      root.unmount();
    });
    container.remove();
  }
});

describe("ControlFlowBlocks condition expressions", () => {
  it("maps simple boolean expressions into editable condition fields", () => {
    expect(parseConditionExpression("true")).toEqual({
      left: "",
      operator: "==",
      right: "true"
    });
    expect(buildConditionExpression({ left: "", operator: "==", right: "false" })).toBe("false");
  });

  it("round-trips comparison expressions used by the runtime evaluator", () => {
    const parsed = parseConditionExpression("priority != true");

    expect(parsed).toEqual({
      left: "priority",
      operator: "!=",
      right: "true"
    });
    expect(buildConditionExpression(parsed)).toBe("priority != true");
  });

  it("quotes literal values that are not variable paths", () => {
    expect(buildConditionExpression({
      left: "category",
      operator: "==",
      right: "needs review"
    })).toBe("category == \"needs review\"");
  });

  it("keeps numeric-looking string literals quoted when string type is selected", () => {
    expect(buildConditionExpression({
      left: "loyaltyStatus",
      operator: "==",
      right: "0",
      rightLiteralType: "string"
    })).toBe("loyaltyStatus == \"0\"");

    expect(parseConditionExpression("loyaltyStatus == \"0\"")).toEqual({
      left: "loyaltyStatus",
      operator: "==",
      right: "0",
      rightLiteralType: "string"
    });
  });

  it("renders empty control paths with a take-no-action choice", () => {
    const container = renderControlFlowBlocks();
    const noActionButtons = Array.from(container.querySelectorAll<HTMLButtonElement>(".logic-builder-no-action-button"));

    expect(noActionButtons).toHaveLength(2);
    expect(noActionButtons[0]?.textContent).toMatch(/Take no action|ä¸æ‰§è¡Œæ“ä½œ|不执行操作/);
    expect(container.querySelector(".logic-builder-path-row select")).toBeNull();
  });

  it("keeps the literal value menu open while changing value type", () => {
    const container = renderControlFlowBlocks();
    const pickers = container.querySelectorAll<HTMLButtonElement>(".logic-builder-condition-picker");
    const rightValuePicker = pickers[1];
    if (!rightValuePicker) throw new Error("Expected right condition value picker.");

    act(() => {
      rightValuePicker.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const menu = requireElement<HTMLElement>(container, ".logic-builder-condition-value-menu");
    const literalInput = requireElement<HTMLInputElement>(menu, ".logic-builder-condition-literal-input");
    const valueTypeSelect = requireElement<HTMLSelectElement>(menu, "select");
    expect(literalInput.value).toBe("0");

    act(() => {
      literalInput.dispatchEvent(new FocusEvent("blur", { bubbles: true }));
    });
    expect(container.querySelector(".logic-builder-condition-value-menu")).not.toBeNull();

    act(() => {
      valueTypeSelect.value = "string";
      valueTypeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(container.querySelector(".logic-builder-condition-value-menu")).not.toBeNull();
    expect(requireElement<HTMLInputElement>(container, ".logic-builder-condition-literal-input").value).toBe("0");
    act(() => {
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(container.querySelector(".logic-builder-condition-value-menu")).toBeNull();

    const updatedPickers = container.querySelectorAll<HTMLButtonElement>(".logic-builder-condition-picker");
    expect(updatedPickers[1]?.textContent).toContain("\"0\"");
  });

  it("adds ontology-generated action blocks from the searchable catalog", () => {
    const container = renderControlFlowBlocks();
    const definePath = requireElement<HTMLButtonElement>(container, ".logic-builder-path-row button");

    act(() => {
      definePath.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const allBlocks = requireElement<HTMLButtonElement>(container, ".logic-builder-initial-toolbar button");
    const toolbarButtons = Array.from(container.querySelectorAll<HTMLButtonElement>(".logic-builder-initial-toolbar button"));
    expect(toolbarButtons.at(-1)?.getAttribute("aria-label")).toMatch(/Paste block|粘贴块/);
    expect(toolbarButtons.at(-1)?.textContent).toBe("clipboard");
    act(() => {
      allBlocks.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const search = requireElement<HTMLInputElement>(container, ".logic-builder-block-catalog-search input");
    act(() => {
      setNativeInputValue(search, "create support");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const createAction = Array.from(container.querySelectorAll<HTMLButtonElement>(".logic-builder-block-catalog-list button"))
      .find((button) => button.textContent?.includes("Create Support Request"));
    if (!createAction) throw new Error("Expected generated Create Support Request action.");
    act(() => {
      createAction.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });

    const detail = requireElement<HTMLElement>(container, ".logic-builder-block-catalog-detail");
    expect(detail.textContent).toContain("Create Support Request");
    expect(detail.textContent).toMatch(/Ontology edits|本体编辑/);
    expect(detail.textContent).toContain("Request Text");
    expect(detail.textContent).toContain("Category");
    expect(detail.textContent).toMatch(/No documentation provided\.|未提供文档。/);

    const detailSelect = requireElement<HTMLButtonElement>(detail, ".logic-builder-block-catalog-detail-select");
    act(() => {
      detailSelect.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(container.textContent).toContain("Create Support Request");
    expect(container.textContent).toContain("Request Text");
    expect(container.textContent).toContain("createSupportRequestProposal");
    expect(container.textContent).toContain("supportRequestText");
    const pathDesigner = requireElement<HTMLElement>(container, ".logic-builder-path-designer");
    expect(pathDesigner.textContent).toContain("Create Support Request");

    const actionRows = Array.from(container.querySelectorAll<HTMLElement>(".logic-builder-action-parameter-row"));
    expect(actionRows).toHaveLength(6);
    const categoryRow = actionRows.find((row) => row.textContent?.includes("Category"));
    if (!categoryRow) throw new Error("Expected Category parameter row.");
    const categoryTrigger = requireElement<HTMLButtonElement>(categoryRow, ".logic-builder-action-binding-trigger");
    act(() => {
      categoryTrigger.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const categoryChoices = Array.from(container.querySelectorAll<HTMLButtonElement>(".logic-builder-action-binding-list button"));
    const literalChoice = requireElement<HTMLButtonElement>(container, ".logic-builder-action-binding-literal");
    expect(categoryChoices[0]).toBe(literalChoice);
    expect(literalChoice.textContent).toMatch(/Manual|Enter value|手动|输入/);
    const categorySources = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".logic-builder-action-binding-list button:not(.logic-builder-action-binding-literal)")
    );
    expect(categorySources[0]?.textContent).toContain("Categorize and Determine Severity");
    expect(container.querySelector(".logic-builder-action-binding-property-list")).toBeNull();

    act(() => {
      categorySources[0]?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });

    const categoryFields = Array.from(container.querySelectorAll<HTMLButtonElement>(".logic-builder-action-binding-property-list button"));
    expect(categoryFields[0]?.textContent).toContain("category");
    expect(categoryFields[1]?.textContent).toContain("severity");

    const literalInput = requireElement<HTMLInputElement>(container, ".logic-builder-action-binding-search input");
    act(() => {
      setNativeInputValue(literalInput, "Gold");
      literalInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const literalButton = requireElement<HTMLButtonElement>(container, ".logic-builder-action-binding-literal");
    act(() => {
      literalButton.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });

    expect(categoryRow.textContent).toContain("Gold");

    const actionBlock = requireElement<HTMLElement>(container, ".logic-builder-action-block");
    expect(actionBlock.textContent).toMatch(/Ontology edits|本体编辑|æœ¬ä½“ç¼–è¾‘/);
    const actionTitle = requireElement<HTMLButtonElement>(actionBlock, ".logic-builder-block-title-display");
    act(() => {
      actionTitle.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const titleInput = requireElement<HTMLInputElement>(actionBlock, ".logic-builder-block-title-input");
    act(() => {
      setNativeInputValue(titleInput, "Escalate Support Request");
      titleInput.dispatchEvent(new Event("input", { bubbles: true }));
      titleInput.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
    });
    expect(actionBlock.textContent).toContain("Escalate Support Request");
    expect(actionBlock.textContent).toMatch(/Ontology edits|本体编辑|æœ¬ä½“ç¼–è¾‘/);

    const copyAction = requireElement<HTMLButtonElement>(actionBlock, "[data-tool='copy']");
    act(() => {
      copyAction.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const defineElsePath = requireElement<HTMLButtonElement>(container, ".logic-builder-path-row button");
    act(() => {
      defineElsePath.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const pasteInElse = Array.from(container.querySelectorAll<HTMLButtonElement>(".logic-builder-initial-toolbar button"))
      .filter((button) =>
        button.getAttribute("aria-label")?.match(/Paste block|ç²˜è´´å—/) ||
        button.textContent === "clipboard"
      )
      .at(-1);
    if (!pasteInElse) throw new Error("Expected enabled paste button in Else toolbar.");
    expect(pasteInElse.disabled).toBe(false);
    act(() => {
      pasteInElse.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(Array.from(container.querySelectorAll<HTMLElement>(".logic-builder-action-block"))).toHaveLength(2);
  });

  it("offers element and index variables inside loop action bindings", () => {
    const container = renderControlFlowBlocks(loopControlFlowBlocks);
    const actionRow = requireElement<HTMLElement>(container, ".logic-builder-action-parameter-row");
    const trigger = requireElement<HTMLButtonElement>(actionRow, ".logic-builder-action-binding-trigger");

    act(() => {
      trigger.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const options = Array.from(container.querySelectorAll<HTMLButtonElement>(".logic-builder-action-binding-list button"));
    expect(options.some((button) => button.textContent?.includes("element"))).toBe(true);
    expect(options.some((button) => button.textContent?.includes("index"))).toBe(true);
  });

  it("offers structured fields from the loop collection on the element variable", () => {
    const container = renderControlFlowBlocks(loopControlFlowBlocks);
    const actionRow = requireElement<HTMLElement>(container, ".logic-builder-action-parameter-row");
    const trigger = requireElement<HTMLButtonElement>(actionRow, ".logic-builder-action-binding-trigger");

    act(() => {
      trigger.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const sources = Array.from(container.querySelectorAll<HTMLButtonElement>(".logic-builder-action-binding-list button"));
    const elementSource = sources.find((button) => button.textContent?.includes("element"));
    if (!elementSource) throw new Error("Expected loop element source.");
    act(() => {
      elementSource.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });

    const fields = Array.from(container.querySelectorAll<HTMLButtonElement>(".logic-builder-action-binding-property-list button"));
    expect(fields.some((button) => button.textContent?.includes("text"))).toBe(true);
    const textField = fields.find((button) => button.textContent?.includes("text"));
    if (!textField) throw new Error("Expected loop element text field.");
    expect(textField.textContent).toMatch(/String|string|字符串/);
    expect(textField.textContent).toContain("element.text");
    act(() => {
      textField.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });

    expect(actionRow.textContent).toContain("element.text");
  });

  it("keeps loop input list-typed and updates scoped variable names", () => {
    const container = renderControlFlowBlocks(loopControlFlowBlocks);
    const kindSelect = requireElement<HTMLSelectElement>(container, ".logic-builder-loop-source-row select");
    const variableInputs = container.querySelectorAll<HTMLInputElement>(".logic-builder-loop-variable-inputs input");
    const elementInput = variableInputs[0];
    const indexInput = variableInputs[1];
    if (!elementInput || !indexInput) throw new Error("Expected loop variable inputs.");

    act(() => {
      setNativeInputValue(elementInput, "request");
      elementInput.dispatchEvent(new Event("input", { bubbles: true }));
      setNativeInputValue(indexInput, "position");
      indexInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(kindSelect.value).toBe("list");
    expect(kindSelect.options).toHaveLength(1);
    expect(elementInput.value).toBe("request");
    expect(indexInput.value).toBe("position");
    expect(container.textContent).toContain("request");
    expect(container.textContent).toContain("position");
  });

  it("renders Array-to-List as a first-class control block with a source picker", () => {
    const container = renderControlFlowBlocks(arrayToListControlFlowBlocks);

    expect(container.textContent).toMatch(/Array to List|数组转列表/);
    expect(container.textContent).toMatch(/Array source|数组来源/);
    expect(container.textContent).toMatch(/List output|列表输出/);

    const sourcePicker = requireElement<HTMLButtonElement>(container, ".logic-builder-condition-picker");
    act(() => {
      sourcePicker.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const sourceOption = Array.from(container.querySelectorAll<HTMLButtonElement>(".logic-builder-condition-variable-menu button"))
      .find((button) => button.textContent?.includes("supportRequests"));
    if (!sourceOption) throw new Error("Expected supportRequests source option.");
    act(() => {
      sourceOption.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });

    expect(sourcePicker.textContent).toContain("supportRequests");
  });

  it("renders Create Array as a configurable expression list", () => {
    const container = renderControlFlowBlocks(createArrayControlFlowBlocks);

    expect(container.textContent).toMatch(/Create Array|创建数组/);
    expect(container.textContent).toMatch(/Array expressions|数组表达式/);
    expect(container.textContent).toMatch(/Add expression|添加表达式/);

    const pickers = Array.from(container.querySelectorAll<HTMLButtonElement>(".logic-builder-condition-picker"));
    expect(pickers[0]?.textContent).toContain("supportRequestText");
    expect(pickers[1]?.textContent).toContain("loyaltyStatus");
    act(() => {
      pickers[1]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const sourceOption = Array.from(container.querySelectorAll<HTMLButtonElement>(".logic-builder-condition-variable-menu button"))
      .find((button) => button.textContent?.includes("supportRequests"));
    if (!sourceOption) throw new Error("Expected supportRequests source option.");
    act(() => {
      sourceOption.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });

    const updatedPickers = Array.from(container.querySelectorAll<HTMLButtonElement>(".logic-builder-condition-picker"));
    expect(updatedPickers[1]?.textContent).toContain("supportRequests");
  });

  it("renders a runtime embedding function block with an input picker", () => {
    const container = renderControlFlowBlocks(functionControlFlowBlocks);

    expect(container.textContent).toContain("Embedding");
    expect(container.textContent).toMatch(/Function input|函数输入/);
    expect(container.textContent).toMatch(/Embedding|嵌入/);

    const inputPicker = requireElement<HTMLButtonElement>(container, ".logic-builder-condition-picker");
    expect(inputPicker.textContent).toContain("arrayResult");
  });
  it("shows text embedding function metadata and params like the catalog selection flow", () => {
    const container = renderControlFlowBlocks(functionControlFlowBlocks);

    expect(container.textContent).toContain("1.133.0");
    expect(container.textContent).toContain("Required inputs");
    expect(container.textContent).toContain("Parameters");
    expect(container.textContent).toContain("Struct{embeddings: Array<Array<Double>>, usage: Struct{inputTokens: Integer}}");
    expect(container.querySelectorAll(".logic-builder-function-param-row")).toHaveLength(2);
  });

  it("renders metadata and parameter rows from the selected Logic function", () => {
    const container = renderControlFlowBlocks([{
      id: "execute-classify-vessel",
      kind: "execute_function",
      label: "Classify vessel",
      functionId: "logic.classify-vessel",
      outputKey: "classification",
      inputBindings: { vessel: "vesselText" }
    }], [selectedLogicFunction]);

    expect(container.textContent).toContain("2.4.1");
    expect(container.textContent).toContain("Classify vessel");
    expect(container.textContent).toContain("String");
    expect(container.querySelectorAll(".logic-builder-function-param-row")).toHaveLength(1);
  });

  it("groups embedding input picker variables by compatibility", () => {
    const container = renderControlFlowBlocks(functionWithArrayControlFlowBlocks);
    const inputPicker = requireElement<HTMLButtonElement>(container, ".logic-builder-function-param-row .logic-builder-condition-picker");

    act(() => {
      inputPicker.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const menu = requireElement<HTMLElement>(container, ".logic-builder-condition-variable-menu");
    expect(menu.textContent).toMatch(/Compatible variables|兼容变量/);
    expect(menu.textContent).toMatch(/Create Array|Create array|创建数组/);
    expect(menu.textContent).toMatch(/Incompatible variables|不兼容变量/);
    expect(menu.textContent).toContain("supportRequestText");
    expect(menu.textContent).toContain("loyaltyStatus");
  });

  it("edits a deterministic expression inside a Create variable block", () => {
    const container = renderControlFlowBlocks([{
      id: "recommended-speed",
      kind: "create_variable",
      label: "Recommended speed",
      calculationSource: "clamp(input.speed, 2, 30)",
      outputKey: "conditionResult"
    }]);
    const expression = requireElement<HTMLTextAreaElement>(container, ".logic-builder-variable-expression textarea");
    expect(expression.value).toBe("clamp(input.speed, 2, 30)");

    act(() => {
      setNativeTextAreaValue(expression, "clamp(input.speed - input.wind, 2, 30)");
      expression.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(requireElement<HTMLTextAreaElement>(container, ".logic-builder-variable-expression textarea").value)
      .toBe("clamp(input.speed - input.wind, 2, 30)");
  });

  it("switches a Create variable from formula to a system ObjectSet aggregation", () => {
    const container = renderControlFlowBlocks([{
      id: "system-computation",
      kind: "create_variable",
      label: "System computation",
      calculationSource: "0",
      outputKey: "conditionResult"
    }]);
    const mode = requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Create variable computation"]'
    );

    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(mode, "aggregation");
      mode.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(container.textContent).toContain("Source ObjectSet or list");
    expect(container.textContent).toContain("Reducer");
    expect(Array.from(container.querySelectorAll("option")).some((option) =>
      option.textContent?.includes("supportRequests (object_set)"))).toBe(true);
  });

  it("uses the runtime collection operation identifiers in the Builder", () => {
    const container = renderControlFlowBlocks([{
      id: "collection-computation",
      kind: "create_variable",
      label: "Collection computation",
      calculationSource: "0",
      outputKey: "conditionResult"
    }]);
    const mode = requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Create variable computation"]'
    );

    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(mode, "collection");
      mode.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const options = Array.from(container.querySelectorAll<HTMLOptionElement>("option"))
      .map((option) => option.value);
    expect(options).toContain("set_intersect");
    expect(options).toContain("set_subtract");
    expect(options).not.toContain("set_intersection");
    expect(options).not.toContain("set_difference");
  });

  it("configures a versioned text projection instead of implicit formatter behavior", () => {
    const container = renderControlFlowBlocks([{
      id: "project-context",
      kind: "create_variable",
      label: "Project context",
      calculationSource: "0",
      outputKey: "conditionResult"
    }]);
    const mode = requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Create variable computation"]'
    );

    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(mode, "text");
      mode.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(container.textContent).toContain("Source Function value");
    expect(container.textContent).toContain("Item collection paths");
    expect(container.textContent).toContain("Item text paths");
    expect(container.textContent).toContain("Maximum items");
    expect(Array.from(container.querySelectorAll<HTMLInputElement>("input"))
      .some((input) => input.value === "$")).toBe(true);
  });

  it("edits a governed Query objects block including a spatial filter expression", () => {
    const container = renderControlFlowBlocks([{
      id: "query-assets",
      kind: "query_objects",
      label: "Query assets",
      outputKey: "conditionResult",
      objectQuery: {
        objectTypeId: "Asset",
        searchAround: {
          sourceRef: "supportRequests",
          linkTypeId: "request-asset",
          direction: "outgoing",
          sourceLimit: 25
        },
        filterExpression: {
          kind: "spatial_point",
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude",
          operator: "within_distance",
          center: [103.8, 1.3],
          distanceMeters: 5_000
        },
        orderBy: [{
          propertyPath: "properties.updatedAt",
          direction: "descending",
          nulls: "last"
        }],
        limit: 100,
        scanLimit: 1_000,
        resultMode: "records"
      }
    }]);

    const objectType = requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Query objects object type"]'
    );
    expect(objectType.value).toBe("Asset");
    expect(requireElement<HTMLTextAreaElement>(
      container,
      'textarea[aria-label="Query objects filter expression"]'
    ).value).toContain('"kind": "spatial_point"');
    const resultMode = requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Query objects result mode"]'
    );
    expect(resultMode.value).toBe("records");
    expect(Array.from(resultMode.options).map((option) => option.value)).toContain("aggregation");
    expect(requireElement<HTMLInputElement>(
      container,
      'input[aria-label="Query objects Search Around source"]'
    ).value).toBe("supportRequests");
    expect(requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Query objects Search Around link type"]'
    ).value).toBe("request-asset");
    expect(requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Query objects order property 1"]'
    ).value).toBe("properties.updatedAt");

    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(objectType, "Observation");
      objectType.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Query objects object type"]'
    ).value).toBe("Observation");

    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(resultMode, "aggregation");
      resultMode.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Query objects aggregation group property"]'
    ).value).toBe("");
    expect(container.querySelector(
      'input[aria-label="Query objects Search Around source"]'
    )).toBeNull();

    const groupMode = requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Query objects aggregation group mode"]'
    );
    expect(Array.from(groupMode.options).map((option) => option.value)).toEqual([
      "scalar",
      "values",
      "ranges",
      "fixed_width",
      "temporal"
    ]);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(groupMode, "temporal");
      groupMode.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Query objects aggregation group temporal type"]'
    ).value).toBe("timestamp");
    expect(requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Query objects aggregation group temporal unit"]'
    ).value).toBe("day");
    expect(requireElement<HTMLInputElement>(
      container,
      'input[aria-label="Query objects aggregation group temporal size"]'
    ).value).toBe("1");

    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(groupMode, "fixed_width");
      groupMode.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(requireElement<HTMLInputElement>(
      container,
      'input[aria-label="Query objects aggregation group fixed width"]'
    ).value).toBe("1");

    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(groupMode, "ranges");
      groupMode.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(requireElement<HTMLInputElement>(
      container,
      'input[aria-label="Query objects aggregation range 1 minimum"]'
    ).value).toBe("0");
    expect(requireElement<HTMLInputElement>(
      container,
      'input[aria-label="Query objects aggregation range 1 maximum"]'
    ).value).toBe("1");

    const metric = requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Query objects aggregation metric"]'
    );
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(metric, "average");
      metric.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Query objects aggregation metric property"]'
    ).value).toBe("");
    const metricValueType = requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Query objects aggregation metric value type"]'
    );
    expect(Array.from(metricValueType.options).map((option) => option.value)).toEqual([
      "number",
      "date",
      "timestamp"
    ]);

    const segmentToggle = Array.from(container.querySelectorAll("label"))
      .find((label) => label.textContent?.includes("Segment by a second property"))
      ?.querySelector("input");
    expect(segmentToggle).toBeTruthy();
    act(() => {
      segmentToggle?.click();
    });
    expect(requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Query objects aggregation segment property"]'
    ).value).toBe("");
    expect(requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Query objects aggregation segment value selection"]'
    ).value).toBe("top");

    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(groupMode, "scalar");
      groupMode.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelector(
      'select[aria-label="Query objects aggregation group property"]'
    )).toBeNull();
    expect(container.querySelector(
      'select[aria-label="Query objects aggregation segment property"]'
    )).toBeNull();
    expect(container.querySelector(
      'input[aria-label="Query objects result limit"]'
    )).toBeNull();
    expect(requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Query objects aggregation metric property"]'
    ).value).toBe("");
    const scalarValueType = requireElement<HTMLSelectElement>(
      container,
      'select[aria-label="Query objects aggregation metric value type"]'
    );
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")
        ?.set?.call(scalarValueType, "timestamp");
      scalarValueType.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(scalarValueType.value).toBe("timestamp");
  });
});

function renderControlFlowBlocks(initialBlocks = controlFlowBlocks, functionDefinitions: LogicFunctionDefinition[] = []): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ container, root });
  act(() => {
    root.render(createElement(I18nProvider, {
      children: createElement(ControlFlowBlocksHarness, { initialBlocks, functionDefinitions }),
      value: i18n
    }));
  });
  return container;
}

function ControlFlowBlocksHarness({ initialBlocks, functionDefinitions }: { initialBlocks: LogicBlockDefinition[]; functionDefinitions: LogicFunctionDefinition[] }) {
  const [blocks, setBlocks] = useState<LogicBlockDefinition[]>(initialBlocks);
  const [clipboardBlockId, setClipboardBlockId] = useState<string | null>(null);
  return createElement(ControlFlowBlocks, {
    actionTypes: testActionTypes,
    blocks,
    functionDefinitions,
    canPasteBlock: Boolean(clipboardBlockId),
    inputs: controlFlowInputs,
    ontology: controlFlowOntology,
    outputs: controlFlowOutputs,
    onAddAction: (action, placement) => {
      setBlocks((current) => [
        ...current,
        {
          id: "apply-action",
          kind: "apply_action",
          label: action.title,
          actionTypeId: action.id,
          parentBlockId: placement?.parentBlockId,
          parentPath: placement?.parentPath,
          inputRefs: action.parameters?.map((parameter) => parameter.id),
          inputBindings: { requestText: "supportRequestText" },
          outputKey: "createSupportRequestProposal"
        }
      ]);
    },
    onAddControlFlowBlock: (kind) => {
      setBlocks((current) => [
        ...current,
        {
          id: kind,
          kind,
          label: kind === "array_to_list" ? "logic.arrayToList" : kind === "create_array" ? "logic.createArray" : kind === "condition" ? "logic.conditional" : "logic.loop",
          condition: kind === "condition" ? "true" : "supportRequests",
          loop: kind === "loop" ? {
            collectionRef: "supportRequests",
            elementVariable: "element",
            indexVariable: "index",
            inputKind: "list"
          } : undefined,
          outputKey: kind === "array_to_list" ? "arrayListResult" : kind === "create_array" ? "arrayResult" : kind === "condition" ? "conditionResult" : "loopResult"
        }
      ]);
    },
    onCopyBlock: setClipboardBlockId,
    onUpdateBlockLabel: (blockId, label) => {
      setBlocks((current) => current.map((block) => block.id === blockId ? { ...block, label } : block));
    },
    onPasteBlock: (placement) => {
      if (!clipboardBlockId) return;
      setBlocks((current) => {
        const source = current.find((block) => block.id === clipboardBlockId);
        if (!source) return current;
        return [
          ...current,
          {
            ...source,
            id: `${source.id}-copy`,
            outputKey: source.outputKey ? `${source.outputKey}Copy` : undefined,
            parentBlockId: placement?.parentBlockId,
            parentPath: placement?.parentPath
          }
        ];
      });
    },
    onAddSemanticSearch: () => undefined,
    onAddUseLlm: () => undefined,
    onUpdateCondition: (blockId, condition) => {
      setBlocks((current) => current.map((block) =>
        block.id === blockId
          ? block.kind === "create_variable" ? { ...block, calculationSource: condition } : { ...block, condition }
          : block
      ));
    },
    onUpdateBlockConfiguration: (blockId, blockPatch) => {
      setBlocks((current) => current.map((block) =>
        block.id === blockId ? { ...block, ...blockPatch, id: block.id, kind: block.kind } : block
      ));
    },
    onUpdateInputRefs: (blockId, inputRefs) => {
      setBlocks((current) => current.map((block) => block.id === blockId ? { ...block, inputRefs } : block));
    },
    onUpdateLoopConfiguration: (blockId, patch) => {
      setBlocks((current) => current.map((block) =>
        block.id === blockId ? { ...block, loop: { ...(block.loop ?? {}), ...patch } } : block
      ));
    },
    onUpdateActionInputBinding: (blockId, parameterId, valueRef) => {
      setBlocks((current) => current.map((block) =>
        block.id === blockId ? { ...block, inputBindings: { ...(block.inputBindings ?? {}), [parameterId]: valueRef } } : block
      ));
    }
  });
}

const controlFlowInputs: LogicParameterDefinition[] = [
  {
    id: "loyaltyStatus",
    label: "loyaltyStatus",
    required: true,
    type: "string"
  },
  {
    id: "supportRequestText",
    label: "supportRequestText",
    required: true,
    type: "string"
  },
  {
    id: "supportRequests",
    label: "supportRequests",
    required: true,
    type: "object_set",
    structFields: [
      { id: "id", name: "id", type: "string", required: true },
      { id: "text", name: "text", type: "string", required: true },
      { id: "severity", name: "severity", type: "string", required: false }
    ]
  }
];

const controlFlowOntology = {
  objectTypes: [
    {
      id: "Asset",
      label: "Asset",
      properties: [
        { id: "updatedAt", label: "Updated at", type: "timestamp" },
        { id: "longitude", label: "Longitude", type: "double" },
        { id: "latitude", label: "Latitude", type: "double" }
      ]
    },
    {
      id: "Observation",
      label: "Observation",
      properties: [{ id: "observedAt", label: "Observed at", type: "timestamp" }]
    }
  ],
  links: [{
    id: "request-asset",
    label: "Request asset",
    from: "SupportRequest",
    to: "Asset",
    implemented: true
  }]
} as OntologyRegistryResponse;

const controlFlowOutputs: LogicParameterDefinition[] = [
  {
    id: "categorizeSeverity",
    label: "Categorize and Determine Severity",
    required: true,
    type: "object",
    structFields: [
      { id: "category", name: "category", type: "string", required: true },
      { id: "severity", name: "severity", type: "string", required: true }
    ]
  }
];

const controlFlowBlocks: LogicBlockDefinition[] = [
  {
    id: "categorize",
    kind: "use_llm",
    label: "Categorize and Determine Severity",
    outputKey: "categorizeSeverity"
  },
  {
    id: "condition",
    kind: "condition",
    label: "logic.conditional",
    condition: "loyaltyStatus == 0",
    outputKey: "conditionResult"
  }
];

const loopControlFlowBlocks: LogicBlockDefinition[] = [
  {
    id: "loop",
    kind: "loop",
    label: "logic.loop",
    condition: "supportRequests",
    loop: {
      collectionRef: "supportRequests",
      elementVariable: "element",
      indexVariable: "index",
      inputKind: "list"
    },
    outputKey: "loopResult"
  },
  {
    id: "apply-action",
    kind: "apply_action",
    label: "Create Support Request",
    actionTypeId: "ontology:ObjectTypeB71VC2:create",
    parentBlockId: "loop",
    parentPath: "then",
    inputBindings: { requestText: "element" },
    outputKey: "createSupportRequestProposal"
  }
];

const arrayToListControlFlowBlocks: LogicBlockDefinition[] = [
  {
    id: "array-to-list",
    kind: "array_to_list",
    label: "logic.arrayToList",
    condition: "",
    inputRefs: [],
    outputKey: "arrayListResult"
  }
];

const createArrayControlFlowBlocks: LogicBlockDefinition[] = [
  {
    id: "create-array",
    kind: "create_array",
    label: "logic.createArray",
    inputRefs: ["supportRequestText", "loyaltyStatus"],
    outputKey: "arrayResult"
  }
];

const functionControlFlowBlocks: LogicBlockDefinition[] = [
  {
    id: "runtime-default-embedding",
    kind: "execute_function",
    label: "logic.embedding",
    functionId: "runtime-default-embedding",
    inputRefs: ["arrayResult"],
    outputKey: "embedding"
  }
];

const functionWithArrayControlFlowBlocks: LogicBlockDefinition[] = [
  ...createArrayControlFlowBlocks,
  {
    id: "runtime-default-embedding",
    kind: "execute_function",
    label: "logic.embedding",
    functionId: "runtime-default-embedding",
    outputKey: "embedding"
  }
];

const selectedLogicFunction: LogicFunctionDefinition = {
  id: "logic.classify-vessel",
  title: "Classify vessel",
  description: "Classifies a vessel.",
  version: "2.4.1",
  status: "beta",
  inputs: [{ id: "vessel", label: "Vessel", type: "object", required: true }],
  outputs: [{ id: "classification", label: "Classification", type: "string", required: true }],
  blocks: [],
  toolBindings: [],
  actionBindings: [],
  ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
  execution: { defaultMode: "read_only", allowedModes: ["read_only"], reviewPolicy: "none", auditLevel: "summary" },
  evalSuiteIds: [],
  tags: ["triage"],
  updatedAt: "2026-07-01T00:00:00.000Z"
};

const testActionTypes: ActionType[] = [
  {
    id: "ontology:ObjectTypeB71VC2:create",
    version: "ontology-generated-v1",
    title: "Create Support Request",
    description: "Create Support Request from ontology object type Support Request.",
    operation: "unknown",
    objectTypes: ["ObjectTypeB71VC2"],
    ontology: {
      primaryObjectType: "ObjectTypeB71VC2",
      affectedObjectTypes: ["ObjectTypeB71VC2"],
      effectObjectTypes: ["ObjectTypeB71VC2"]
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: false,
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters: [
      { id: "requestText", label: "Request Text", type: "string", required: true },
      { id: "category", label: "Category", type: "string", required: false },
      { id: "severity", label: "Severity", type: "string", required: false },
      { id: "reportingGuest", label: "Reporting Guest", type: "string", required: false },
      { id: "status", label: "Status", type: "string", required: false },
      { id: "assignedQueue", label: "Assigned Queue", type: "string", required: false }
    ],
    validationRules: [],
    effects: [
      { id: "create-ObjectTypeB71VC2", kind: "create", target: "ObjectTypeB71VC2", description: "Create Support Request" }
    ],
    requiredToolboxes: [],
    guardrails: []
  }
];

function requireElement<T extends Element>(container: ParentNode, selector: string): T {
  const element = container.querySelector(selector);
  if (!element) throw new Error(`Expected selector ${selector} to exist.`);
  return element as T;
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
