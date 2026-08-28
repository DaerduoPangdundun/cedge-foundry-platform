// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../../i18n";
import { I18nProvider } from "../../../../../i18n/context";
import type { ActionType, LogicBlockDefinition } from "../../../../../shared/types";
import { ActionBlock } from "./ActionBlocks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({ children, icon, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: unknown }) =>
      React.createElement("button", props, children ?? String(icon ?? "")),
    Icon: ({ icon }: { icon?: string }) => React.createElement("span", { "data-icon": icon }),
    Tag: ({ children, minimal: _minimal, ...props }: HTMLAttributes<HTMLSpanElement> & { minimal?: boolean }) =>
      React.createElement("span", props, children),
    Switch: ({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label?: string }) =>
      React.createElement("label", null, React.createElement("input", { ...props, type: "checkbox" }), label)
  };
});

describe("ActionBlock governed proposal persistence", () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = null;
    container = null;
  });

  it("emits an explicit persist configuration from the Blueprint switch", () => {
    const update = vi.fn();
    const block: LogicBlockDefinition & { kind: "apply_action" } = {
      id: "apply-update",
      kind: "apply_action",
      label: "Submit update",
      actionTypeId: "action.update",
      inputBindings: {},
      outputKey: "proposal"
    };
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ActionBlock
          actionTypes={[{
            id: "action.update",
            version: "1.0.0",
            title: "Update record",
            description: "Update one record",
            operation: "update",
            objectTypes: ["Record"],
            ontology: {
              primaryObjectType: "Record",
              affectedObjectTypes: ["Record"],
              effectObjectTypes: ["Record"]
            },
            riskLevel: "high",
            executionMode: "proposal_only",
            parameters: [],
            approvalRequired: true,
            realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
            validationRules: [],
            effects: [],
            requiredToolboxes: [],
            guardrails: []
          } satisfies ActionType]}
          block={block}
          blocks={[block]}
          inputs={[]}
          outputs={[]}
          onUpdateActionInputBinding={() => undefined}
          onUpdateBlockConfiguration={update}
        />
      </I18nProvider>
    ));

    const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(checkbox).not.toBeNull();
    act(() => checkbox?.click());
    expect(update).toHaveBeenCalledWith("apply-update", { actionProposalPersistence: "persist" });
  });
});
