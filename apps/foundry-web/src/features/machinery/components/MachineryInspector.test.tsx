// @vitest-environment happy-dom

import { act, type InputHTMLAttributes, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMachinerySampleProcess } from "../domain/MachinerySampleProcess";
import { MachineryInspector } from "./MachineryInspector";

const testI18n = vi.hoisted(() => ({ locale: "en-US" as "en-US" | "zh-CN" }));

vi.mock("../../../i18n/context", async () => {
  const { createI18n } = await import("../../../i18n");
  return { useI18n: () => createI18n(testI18n.locale) };
});

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({ children, icon: _icon, intent: _intent, minimal: _minimal, small: _small, ...props }: Record<string, unknown>) =>
      React.createElement("button", { ...props, type: "button" }, children as ReactNode),
    ButtonGroup: ({ children, minimal: _minimal, ...props }: { children?: ReactNode; minimal?: boolean } & Record<string, unknown>) =>
      React.createElement("div", props, children),
    Callout: ({ children }: { children?: ReactNode }) => React.createElement("div", null, children),
    Checkbox: ({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }) =>
      React.createElement("label", null, React.createElement("input", { ...props, type: "checkbox" }), label),
    FormGroup: ({ children, label }: { children?: ReactNode; label?: ReactNode }) =>
      React.createElement("label", null, label, children),
    HTMLSelect: ({ children, fill: _fill, ...props }: Record<string, unknown>) =>
      React.createElement("select", props, children as ReactNode),
    Icon: ({ icon, ...props }: { icon?: string } & Record<string, unknown>) =>
      React.createElement("span", { ...props, "data-icon": icon }),
    InputGroup: ({ rightElement, ...props }: Record<string, unknown>) => React.createElement(
      React.Fragment,
      null,
      React.createElement("input", props),
      rightElement as ReactNode,
    ),
    NumericInput: ({ onValueChange: _onValueChange, rightElement: _rightElement, ...props }: Record<string, unknown>) =>
      React.createElement("input", { ...props, type: "number" }),
    Switch: ({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }) =>
      React.createElement("label", null, React.createElement("input", { ...props, type: "checkbox" }), label),
    Tag: ({
      children,
      icon,
      intent: _intent,
      minimal: _minimal,
      ...props
    }: { children?: ReactNode; icon?: string } & Record<string, unknown>) =>
      React.createElement("span", { ...props, "data-icon": icon }, children),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  testI18n.locale = "en-US";
});

describe("MachineryInspector official transition semantics", () => {
  it("uses the shared entity icon contract in every inspector heading", () => {
    const definition = createMachinerySampleProcess();
    const rootContainer = definition.containers.find((item) => !item.parentContainerId)!;
    const subprocess = definition.containers.find((item) => item.parentContainerId)!;
    const state = definition.states[0]!;
    const action = definition.transitions.find((item) => item.kind === "action")!;
    const automation = definition.transitions.find((item) => item.kind === "automation")!;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const render = (
      mode: "design" | "mine",
      selection: Parameters<typeof MachineryInspector>[0]["selection"],
    ) => act(() => root?.render(
      <MachineryInspector
        definition={definition}
        issueCount={0}
        mode={mode}
        onChange={() => undefined}
        onDelete={() => undefined}
        onOpenDataSetup={() => undefined}
        projectMetadata={null}
        selection={selection}
      />,
    ));
    const headingIcon = () => container?.querySelector(
      ".machinery-inspector-entity-icon [data-icon]",
    )?.getAttribute("data-icon");

    render("design", null);
    expect(headingIcon()).toBe("cube");
    expect(container.querySelector(
      '[data-machinery-inspector-section="process-mining"] [data-icon="heat-grid"][size="14"]',
    )).not.toBeNull();
    expect(container.querySelector(
      '[data-machinery-inspector-section="analysis-monitor"] [data-icon="pulse"][size="14"]',
    )).not.toBeNull();
    render("design", { kind: "container", id: rootContainer.id });
    expect(headingIcon()).toBe("cube");
    expect(container.querySelector(
      '[data-machinery-inspector-section="process-log"] [data-icon="database"][size="14"]',
    )).not.toBeNull();
    expect(container.querySelector(
      '.machinery-root-process-note [data-icon="filter-list"][size="12"]',
    )).not.toBeNull();
    render("design", { kind: "container", id: subprocess.id });
    expect(headingIcon()).toBe("inheritance");
    expect(container.querySelector(
      '[data-machinery-inspector-section="parent-link"] [data-icon="link"][size="14"]',
    )).not.toBeNull();
    render("design", { kind: "state", id: state.id });
    expect(headingIcon()).toBe("new-object");
    expect(container.querySelector(".machinery-inspector-entity-icon.is-state")).not.toBeNull();
    render("design", { kind: "transition", id: action.id });
    expect(headingIcon()).toBe("play");
    expect(container.querySelector(
      '.machinery-transition-state-section-title.is-input [data-icon="log-in"]',
    )).not.toBeNull();
    expect(container.querySelector(
      '.machinery-transition-state-section-title.is-output [data-icon="log-out"]',
    )).not.toBeNull();
    expect(container.querySelector(
      `.machinery-transition-state-groups input[title="${definition.states[0]!.label}"]`,
    )).not.toBeNull();
    render("design", { kind: "transition", id: automation.id });
    expect(headingIcon()).toBe("lightning");
    expect(container.querySelector(".machinery-inspector-entity-icon.is-automation")).not.toBeNull();
    expect(container.querySelector(
      '[data-machinery-inspector-section="automation-effects"] [data-icon="lightning"][size="14"]',
    )).not.toBeNull();
    render("mine", null);
    expect(headingIcon()).toBe("heat-grid");
    expect(container.querySelector(".machinery-inspector-validation")?.getAttribute("data-icon")).toBe("tick-circle");
  });

  it("returns to the top when the selected graph element changes", () => {
    const definition = createMachinerySampleProcess();
    const rootContainer = definition.containers.find((item) => !item.parentContainerId)!;
    const subprocess = definition.containers.find((item) => item.parentContainerId)!;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const render = (id: string) => act(() => root?.render(
      <MachineryInspector
        definition={definition}
        issueCount={0}
        mode="design"
        onChange={() => undefined}
        onDelete={() => undefined}
        onOpenDataSetup={() => undefined}
        projectMetadata={null}
        selection={{ kind: "container", id }}
      />,
    ));

    render(rootContainer.id);
    const inspector = container.querySelector<HTMLElement>(".machinery-inspector")!;
    inspector.scrollTop = 420;
    render(subprocess.id);
    expect(inspector.scrollTop).toBe(0);
  });

  it("provides an explicit close action for the responsive details overlay", () => {
    const definition = createMachinerySampleProcess();
    const onClose = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryInspector
        definition={definition}
        issueCount={0}
        mode="design"
        onChange={() => undefined}
        onClose={onClose}
        onDelete={() => undefined}
        onOpenDataSetup={() => undefined}
        projectMetadata={null}
        selection={null}
      />,
    ));

    const closeButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Close process details"]',
    );
    expect(closeButton?.classList.contains("machinery-inspector-close")).toBe(true);
    act(() => closeButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("keeps process-log and parent-link fields localized in Chinese", () => {
    testI18n.locale = "zh-CN";
    const definition = createMachinerySampleProcess();
    const rootContainer = definition.containers.find((item) => !item.parentContainerId)!;
    const subprocess = definition.containers.find((item) => item.parentContainerId)!;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryInspector
        definition={definition}
        issueCount={0}
        mode="design"
        onChange={() => undefined}
        onDelete={() => undefined}
        onOpenDataSetup={() => undefined}
        projectMetadata={null}
        selection={{ kind: "container", id: rootContainer.id }}
      />,
    ));
    expect(container.textContent).toContain("日志对象类型");
    expect(container.textContent).toContain("日志 ID");
    expect(container.textContent).toContain("旧状态");
    const requiredFields = container.querySelector(
      ".machinery-log-field-group--required",
    );
    const optionalFields = container.querySelector<HTMLDetailsElement>(
      ".machinery-log-field-group--optional",
    );
    expect(requiredFields?.querySelectorAll("select")).toHaveLength(5);
    expect(optionalFields?.open).toBe(false);
    expect(optionalFields?.querySelectorAll("select")).toHaveLength(5);
    expect(optionalFields?.querySelector('[data-icon="chevron-right"]')).not.toBeNull();
    expect(container.textContent).toContain("5 个字段");

    act(() => root?.render(
      <MachineryInspector
        definition={definition}
        issueCount={0}
        mode="design"
        onChange={() => undefined}
        onDelete={() => undefined}
        onOpenDataSetup={() => undefined}
        projectMetadata={null}
        selection={{ kind: "container", id: subprocess.id }}
      />,
    ));
    expect(container.textContent).toContain("父流程链接");
    expect(container.textContent).toContain("相对父流程的方向");
    expect(container.textContent).toContain("父流程输入状态");
    expect(container.textContent).not.toContain("Parent process link");
  });

  it("exposes the official cumulative mining coverage slider", () => {
    const definition = createMachinerySampleProcess();
    const onChange = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryInspector
        definition={definition}
        issueCount={0}
        mode="mine"
        onChange={onChange}
        onDelete={() => undefined}
        onOpenDataSetup={() => undefined}
        projectMetadata={null}
        selection={null}
      />,
    ));

    const slider = container.querySelector<HTMLInputElement>(
      'input[type="range"][aria-label="Transition coverage"]',
    );
    expect(slider?.value).toBe(String(definition.mining.threshold));
    act(() => {
      if (!slider) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")
        ?.set?.call(slider, "72");
      slider.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange.mock.calls.at(-1)?.[0].mining).toMatchObject({
      threshold: 72,
      thresholdMode: "cumulative",
    });
  });

  it("keeps conditional-color controls in a compact two-row action layout", () => {
    const definition = createMachinerySampleProcess();
    const onChange = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const render = (nextDefinition = definition) => act(() => root?.render(
      <MachineryInspector
        definition={nextDefinition}
        issueCount={0}
        mode="design"
        onChange={onChange}
        onDelete={() => undefined}
        onOpenDataSetup={() => undefined}
        projectMetadata={null}
        selection={null}
      />,
    ));
    render();
    const addExcludedElement = container.querySelector(
      '[aria-label="Add excluded element"]',
    );
    expect(addExcludedElement?.getAttribute("title")).toBe("Add excluded element");
    const addRule = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.includes("Add rule"),
    );
    expect(addRule).toBeDefined();
    act(() => addRule?.click());
    const updated = onChange.mock.calls.at(-1)?.[0] as typeof definition;
    expect(updated.analysis.metricViews.find(
      (view) => view.id === updated.analysis.activeMetricViewId,
    )?.conditionalColoring).toHaveLength(1);
    render(updated);

    const actions = container.querySelector(".machinery-color-rule-actions");
    expect(actions).not.toBeNull();
    expect(actions?.querySelector('[aria-label="Move color rule up"]')?.getAttribute("title"))
      .toBe("Move color rule up");
    expect(actions?.querySelector('[aria-label="Move color rule down"]')?.getAttribute("title"))
      .toBe("Move color rule down");
    expect(actions?.querySelector('[aria-label="Delete color rule"]')?.getAttribute("title"))
      .toBe("Delete color rule");
    expect(container.querySelector(".machinery-metric-view-icon-actions")).not.toBeNull();
  });

  it("keeps long selection headings compact and groups state and delete actions", () => {
    const definition = createMachinerySampleProcess();
    const longTransition = definition.transitions.find(
      (transition) => transition.label === "Clear departure without cargo handling",
    )!;
    const initialState = definition.states.find((state) => state.initial)!;
    const onDelete = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const render = (selection: { kind: "state" | "transition"; id: string }) => act(() => root?.render(
      <MachineryInspector
        definition={definition}
        issueCount={0}
        mode="design"
        onChange={() => undefined}
        onDelete={onDelete}
        onOpenDataSetup={() => undefined}
        projectMetadata={null}
        selection={selection}
      />,
    ));
    render({ kind: "transition", id: longTransition.id });

    expect(container.querySelector(".machinery-inspector-heading strong")?.getAttribute("title"))
      .toBe(longTransition.label);
    const deleteSelected = container.querySelector<HTMLButtonElement>(
      ".machinery-selection-actions button",
    );
    expect(deleteSelected?.title).toBe("Delete selected element");
    act(() => deleteSelected?.click());
    expect(onDelete).toHaveBeenCalledOnce();

    render({ kind: "state", id: initialState.id });
    expect(container.querySelectorAll(".machinery-state-flags label")).toHaveLength(2);
    expect(container.querySelector<HTMLInputElement>(
      ".machinery-state-flags input",
    )?.checked).toBe(true);
  });

  it("creates and edits a custom process-log mapping from its process container", () => {
    const base = createMachinerySampleProcess();
    const targetContainer = base.containers[0]!;
    const definition = {
      ...base,
      logBindings: base.logBindings.filter(
        (binding) => binding.processObjectId !== targetContainer.processObjectId,
      ),
    };
    const onChange = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryInspector
        definition={definition}
        issueCount={0}
        mode="design"
        onChange={onChange}
        onDelete={() => undefined}
        onOpenDataSetup={() => undefined}
        projectMetadata={null}
        selection={{ kind: "container", id: targetContainer.id }}
      />,
    ));
    expect(container.querySelector(".machinery-root-process-note")?.textContent)
      .toBe("Root ObjectSet inputs");
    const configure = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.includes("Configure log object"),
    );
    act(() => configure?.click());
    const configured = onChange.mock.calls.at(-1)?.[0];
    expect(configured.logBindings).toEqual([
      expect.objectContaining({
        processObjectId: targetContainer.processObjectId,
        fields: {
          logId: "",
          processId: "",
          oldState: "",
          newState: "",
          timestamp: "",
        },
      }),
    ]);

    onChange.mockClear();
    act(() => root?.render(
      <MachineryInspector
        definition={configured}
        issueCount={0}
        mode="design"
        onChange={onChange}
        onDelete={() => undefined}
        onOpenDataSetup={() => undefined}
        projectMetadata={{
          catalog: {
            actionTypes: [],
            links: [],
            objectTypes: [{
              id: "InvoiceEvent",
              label: "Invoice event",
              editHistoryEnabled: false,
              properties: [],
            }],
          },
          bindings: {
            processBindings: [],
            logBindings: [],
            linkBindings: [],
            actionBindings: [],
            dataBindingsReady: false,
            actionBindingsReady: true,
            issues: [],
          },
        }}
        selection={{ kind: "container", id: targetContainer.id }}
      />,
    ));
    expect(container.textContent).toContain("Required fields");
    expect(container.textContent).toContain("Optional fields");
    const logObjectTypeLabel = [...container.querySelectorAll("label")].find(
      (label) => label.textContent?.startsWith("Log object type"),
    );
    const logObjectType = logObjectTypeLabel?.querySelector<HTMLSelectElement>("select");
    act(() => {
      if (!logObjectType) return;
      Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        "value",
      )?.set?.call(logObjectType, "InvoiceEvent");
      logObjectType.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange.mock.calls.at(-1)?.[0].logBindings[0].logObjectTypeId).toBe(
      "InvoiceEvent",
    );
  });

  it("edits explicit input and cross-process output states instead of guessing graph edges", () => {
    const definition = createMachinerySampleProcess();
    const transition = definition.transitions[0]!;
    const outputCandidate = definition.states.find(
      (state) =>
        !transition.outputStateIds.includes(state.id)
        && state.containerId !== transition.containerId,
    )!;
    const onChange = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryInspector
        definition={definition}
        issueCount={0}
        mode="design"
        onChange={onChange}
        onDelete={() => undefined}
        onOpenDataSetup={() => undefined}
        projectMetadata={null}
        selection={{ kind: "transition", id: transition.id }}
      />,
    ));

    expect(container.textContent).toContain("Input states");
    expect(container.textContent).toContain("Output states");
    const outputSection = container.querySelectorAll(
      ".machinery-transition-state-bindings",
    )[1]!;
    const candidateLabel = [...outputSection.querySelectorAll("label")].find(
      (label) => label.textContent === outputCandidate.label,
    );
    const checkbox = candidateLabel?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    act(() => checkbox?.click());

    const changed = onChange.mock.calls.at(-1)?.[0];
    const changedTransition = changed.transitions.find(
      (candidate: { id: string }) => candidate.id === transition.id,
    );
    expect(changedTransition.outputStateIds).toContain(outputCandidate.id);
  });

  it("edits a governed automation notification effect", () => {
    const definition = createMachinerySampleProcess();
    const transition = definition.transitions.find(
      (candidate) => candidate.kind === "automation",
    )!;
    const onChange = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryInspector
        definition={definition}
        issueCount={0}
        mode="design"
        onChange={onChange}
        onDelete={() => undefined}
        onOpenDataSetup={() => undefined}
        projectMetadata={null}
        selection={{ kind: "transition", id: transition.id }}
      />,
    ));

    expect(container.textContent).toContain("Automation effects");
    expect(container.querySelector(
      '.machinery-automation-effect-icon [data-icon="notifications"][size="12"]',
    )).not.toBeNull();
    const recipientLabel = [...container.querySelectorAll("label")].find(
      (label) => label.textContent?.startsWith("Recipient"),
    );
    const targetInput = recipientLabel?.querySelector<HTMLInputElement>("input");
    expect(targetInput?.value).toBe("Singapore Port Call Coordination Cell");
    act(() => {
      if (!targetInput) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")
        ?.set?.call(targetInput, "maritime-ops@example.com");
      targetInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const changed = onChange.mock.calls.at(-1)?.[0];
    expect(changed.transitions.find(
      (candidate: { id: string }) => candidate.id === transition.id,
    ).automation.effects).toEqual([
      expect.objectContaining({
        kind: "notification",
        target: "maritime-ops@example.com",
      }),
    ]);
  });

  it("adds a typed Function effect without weakening the automation contract", () => {
    const definition = createMachinerySampleProcess();
    const transition = definition.transitions.find(
      (candidate) => candidate.kind === "automation",
    )!;
    const onChange = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryInspector
        definition={definition}
        issueCount={0}
        mode="design"
        onChange={onChange}
        onDelete={() => undefined}
        onOpenDataSetup={() => undefined}
        projectMetadata={null}
        selection={{ kind: "transition", id: transition.id }}
      />,
    ));

    const effectKind = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Effect kind"]',
    );
    act(() => {
      if (!effectKind) return;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")
        ?.set?.call(effectKind, "function");
      effectKind.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() => {
      [...container!.querySelectorAll("button")]
        .find((button) => button.textContent === "Add")
        ?.click();
    });
    const changed = onChange.mock.calls.at(-1)?.[0];
    expect(changed.transitions.find(
      (candidate: { id: string }) => candidate.id === transition.id,
    ).automation.effects).toEqual([
      expect.objectContaining({ kind: "notification" }),
      expect.objectContaining({ kind: "function", functionId: "" }),
    ]);
  });

  it("normalizes Action to Automation changes without carrying a stale Action RID", () => {
    const definition = createMachinerySampleProcess();
    const transition = definition.transitions.find(
      (candidate) => candidate.kind === "action",
    )!;
    const actionDefinition = {
      ...definition,
      transitions: definition.transitions.map((candidate) => candidate.id === transition.id
        ? { ...candidate, actionTypeRid: "sg.maritime.port_call.confirm-plan" }
        : candidate),
    };
    const onChange = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryInspector
        definition={actionDefinition}
        issueCount={0}
        mode="design"
        onChange={onChange}
        onDelete={() => undefined}
        onOpenDataSetup={() => undefined}
        projectMetadata={null}
        selection={{ kind: "transition", id: transition.id }}
      />,
    ));

    const kindSelect = [...container.querySelectorAll("select")].find((select) =>
      [...select.options].some((option) => option.value === "automation")
      && [...select.options].some((option) => option.value === "action"),
    );
    act(() => {
      if (!kindSelect) return;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")
        ?.set?.call(kindSelect, "automation");
      kindSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const changedTransition = onChange.mock.calls.at(-1)?.[0].transitions.find(
      (candidate: { id: string }) => candidate.id === transition.id,
    );
    expect(changedTransition).toMatchObject({
      kind: "automation",
      automation: { trigger: "object-change" },
    });
    expect(changedTransition.actionTypeRid).toBeUndefined();
  });

  it("shows published Action details and submission criteria in the node panel", () => {
    const definition = createMachinerySampleProcess();
    const transition = definition.transitions.find(
      (candidate) => candidate.kind === "action",
    )!;
    const actionTypeRid = transition.actionTypeRid!;
    const onChange = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryInspector
        definition={definition}
        issueCount={0}
        mode="design"
        onChange={onChange}
        onDelete={() => undefined}
        onOpenDataSetup={() => undefined}
        projectMetadata={{
          catalog: {
            actionTypes: [{
              id: actionTypeRid,
              label: "Confirm port call plan",
              objectTypeIds: [],
              description: "Confirm the port call plan before approach.",
              executionMode: "proposal_only",
              approvalRequired: true,
              riskLevel: "high",
              parameters: [{ id: "reason", label: "Confirmation reason" }],
              effects: [{
                id: "confirm-port-call-update",
                kind: "update",
                target: "PortCall",
                description: "Writes the confirmed plan state.",
              }],
              submissionCriteria: {
                logic: "all",
                conditions: [{
                  id: "reason-present",
                  left: { source: "parameter", parameterId: "reason" },
                  operator: "is_not",
                  right: { source: "static", value: "" },
                }],
                failureMessage: "A confirmation reason is required.",
              },
            }],
            links: [],
            objectTypes: [],
          },
          bindings: {
            processBindings: [],
            logBindings: [],
            linkBindings: [],
            actionBindings: [],
            dataBindingsReady: true,
            actionBindingsReady: true,
            issues: [],
          },
        }}
        selection={{ kind: "transition", id: transition.id }}
      />,
    ));

    expect(container.textContent).toContain("Confirm port call plan");
    expect(container.textContent).toContain("Proposal only");
    expect(container.textContent).toContain("Approval required");
    expect(container.querySelectorAll(".machinery-action-fact")).toHaveLength(3);
    expect([...container.querySelectorAll(".machinery-action-fact-icon [data-icon]")]
      .map((icon) => icon.getAttribute("data-icon"))).toEqual([
        "play",
        "endorsed",
        "properties",
      ]);
    expect(container.querySelector(
      '.machinery-action-details-section-heading [data-icon="properties"]',
    )).not.toBeNull();
    expect(container.querySelector(
      '.machinery-action-details-section-heading [data-icon="filter-list"]',
    )).not.toBeNull();
    expect(container.textContent).toContain("Effects1");
    expect(container.textContent).toContain("confirm-port-call-update");
    expect(container.textContent).toContain("Writes the confirmed plan state.");
    expect(container.textContent).toContain("Submission criteria");
    expect(container.textContent).toContain("Confirmation reason is not");
    expect(container.textContent).toContain("A confirmation reason is required.");
  });

  it("selects governed enum state values from the connected Ontology property", () => {
    const definition = createMachinerySampleProcess();
    const state = definition.states[0]!;
    const stateContainer = definition.containers.find(
      (candidate) => candidate.id === state.containerId,
    )!;
    const stateProcessObject = definition.processObjects.find(
      (candidate) => candidate.id === stateContainer.processObjectId,
    )!;
    const onChange = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryInspector
        definition={definition}
        issueCount={0}
        mode="design"
        onChange={onChange}
        onDelete={() => undefined}
        onOpenDataSetup={() => undefined}
        projectMetadata={{
          catalog: {
            actionTypes: [],
            links: [],
            objectTypes: [{
              id: stateProcessObject.objectTypeId,
              label: stateProcessObject.objectTypeId,
              editHistoryEnabled: false,
              properties: [{
                id: stateProcessObject.statePropertyId,
                label: "Status",
                type: "string",
                enumValues: [state.value, "GOVERNED_STATE"],
              }],
            }],
          },
          bindings: {
            processBindings: [],
            logBindings: [],
            linkBindings: [],
            actionBindings: [],
            dataBindingsReady: true,
            actionBindingsReady: true,
            issues: [],
          },
        }}
        selection={{ kind: "state", id: state.id }}
      />,
    ));

    const valueSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Ontology value"]',
    );
    expect(valueSelect?.textContent).toContain("GOVERNED_STATE");
    act(() => {
      if (!valueSelect) return;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")
        ?.set?.call(valueSelect, "GOVERNED_STATE");
      valueSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange.mock.calls.at(-1)?.[0].states[0].value).toBe("GOVERNED_STATE");
  });
});
