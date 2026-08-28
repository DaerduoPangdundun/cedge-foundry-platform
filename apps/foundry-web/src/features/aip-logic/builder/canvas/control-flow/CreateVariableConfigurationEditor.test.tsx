// @vitest-environment happy-dom

import { act, type HTMLAttributes, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LogicBlockDefinition } from "../../../../../shared/types";
import { CreateVariableConfigurationEditor } from "./CreateVariableConfigurationEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  const FormGroup = ({ children, label, ...props }: HTMLAttributes<HTMLLabelElement> & { label?: string }) =>
    React.createElement("label", props, label, children);
  const HTMLSelect = ({ fill, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) =>
    React.createElement("select", props);
  const InputGroup = ({ fill, ...props }: InputHTMLAttributes<HTMLInputElement> & { fill?: boolean }) =>
    React.createElement("input", props);
  const NumericInput = ({ fill, onValueChange, value, ...props }: InputHTMLAttributes<HTMLInputElement> & { fill?: boolean; onValueChange?: (value: number) => void }) =>
    React.createElement("input", { ...props, type: "number", value, onChange: (event: Event) => onValueChange?.(Number((event.currentTarget as HTMLInputElement).value)) });
  const TextArea = ({ fill, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { fill?: boolean }) =>
    React.createElement("textarea", props);
  return { FormGroup, HTMLSelect, InputGroup, NumericInput, TextArea };
});

const roots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("CreateVariableConfigurationEditor identity resolution", () => {
  it("creates an empty configuration-driven identity contract", () => {
    const onUpdate = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push({ root, container });
    const block: LogicBlockDefinition = {
      id: "create-variable",
      kind: "create_variable",
      label: "Create variable",
      outputKey: "result",
      calculationSource: "0"
    };
    act(() => {
      root.render(
        <CreateVariableConfigurationEditor
          availableValues={[{ id: "senderEmail", label: "Sender email", type: "string", required: false }]}
          block={block}
          disabled={false}
          onUpdate={onUpdate}
        />
      );
    });
    const mode = container.querySelector<HTMLSelectElement>('select[aria-label="Create variable computation"]');
    if (!mode) throw new Error("Expected computation selector.");
    act(() => {
      mode.value = "identity";
      mode.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const patch = onUpdate.mock.calls[0]?.[1] as Partial<LogicBlockDefinition>;
    expect(patch.identityResolution).toEqual({
      objectTypeId: "",
      signals: [{
        id: "signal-1",
        sourceRef: "senderEmail",
        targetPropertyId: "",
        normalizer: "exact",
        weight: 1
      }],
      candidateMinimumScore: 0.5,
      matchedMinimumScore: 0.85,
      uniqueMatchMargin: 0.15,
      minimumMatchedSignals: 1,
      maxCandidates: 5,
      scanLimit: 500
    });
    expect(JSON.stringify(patch)).not.toMatch(/family|student|openapply/i);
  });

  it("creates a source-neutral, non-writing governed proposal contract", () => {
    const onUpdate = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push({ root, container });
    const block: LogicBlockDefinition = {
      id: "create-variable",
      kind: "create_variable",
      label: "Create variable",
      outputKey: "result",
      calculationSource: "0"
    };
    act(() => {
      root.render(
        <CreateVariableConfigurationEditor
          availableValues={[
            { id: "resolved", label: "Resolved", type: "object", required: true },
            { id: "changes", label: "Changes", type: "list", required: true },
            { id: "evidenceId", label: "Evidence ID", type: "string", required: true },
            { id: "evidenceDigest", label: "Evidence digest", type: "string", required: true },
            { id: "sourceUri", label: "Source URI", type: "string", required: true }
          ]}
          block={block}
          disabled={false}
          onUpdate={onUpdate}
        />
      );
    });
    const mode = container.querySelector<HTMLSelectElement>('select[aria-label="Create variable computation"]');
    if (!mode) throw new Error("Expected computation selector.");
    act(() => {
      mode.value = "proposal";
      mode.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const patch = onUpdate.mock.calls[0]?.[1] as Partial<LogicBlockDefinition>;
    expect(patch.governedMutationProposal).toEqual({
      identityRef: "resolved",
      changesRef: "changes",
      evidenceIdRef: "evidenceId",
      evidenceDigestRef: "evidenceDigest",
      sourceUriRef: "sourceUri",
      allowedTargetFieldIds: [],
      minimumChangeConfidence: 0.8,
      maximumChanges: 20,
      requireMatchedIdentity: true
    });
    expect(JSON.stringify(patch)).not.toMatch(/family|student|openapply|writebackFields/i);
  });
});
