// @vitest-environment happy-dom

import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { apiGet } from "../../../shared/api";
import type { ObjectType } from "../../../shared/types";
import { ObjectSecurityPolicyEditorDialog } from "./ObjectSecurityPolicyEditorDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  const Button = ({ disabled, onClick, text }: {
    disabled?: boolean;
    onClick?: () => void;
    text?: ReactNode;
  }) => React.createElement("button", { disabled, onClick, type: "button" }, text);
  const Dialog = ({ children, isOpen, title }: {
    children?: ReactNode;
    isOpen?: boolean;
    title?: ReactNode;
  }) => isOpen ? React.createElement("section", null, React.createElement("h1", null, title), children) : null;
  const DialogBody = ({ children }: { children?: ReactNode }) => React.createElement("div", null, children);
  const DialogFooter = ({ actions }: { actions?: ReactNode }) => React.createElement("footer", null, actions);
  const FormGroup = ({ children, label }: { children?: ReactNode; label?: ReactNode }) =>
    React.createElement("label", null, React.createElement("span", null, label), children);
  const Callout = ({ children, title }: { children?: ReactNode; title?: ReactNode }) =>
    React.createElement("div", null, title, children);
  const Checkbox = ({ checked, disabled, label, onChange, title }: {
    checked?: boolean;
    disabled?: boolean;
    label?: ReactNode;
    onChange?: React.ChangeEventHandler<HTMLInputElement>;
    title?: string;
  }) => React.createElement(
    "label",
    { title },
    React.createElement("input", { checked, disabled, onChange, type: "checkbox" }),
    label
  );
  const HTMLSelect = ({ disabled, onChange, options, value }: {
    disabled?: boolean;
    onChange?: React.ChangeEventHandler<HTMLSelectElement>;
    options?: Array<{ label: ReactNode; value: string }>;
    value?: string;
  }) => React.createElement(
    "select",
    { disabled, onChange, value },
    options?.map((option) => React.createElement("option", { key: option.value, value: option.value }, option.label))
  );
  const InputGroup = ({ disabled, onChange, value }: {
    disabled?: boolean;
    onChange?: React.ChangeEventHandler<HTMLInputElement>;
    value?: string;
  }) => React.createElement("input", { disabled, onChange, value });
  const TextArea = ({ disabled, onChange, value }: {
    disabled?: boolean;
    onChange?: React.ChangeEventHandler<HTMLTextAreaElement>;
    value?: string;
  }) => React.createElement("textarea", { disabled, onChange, value });
  return { Button, Callout, Checkbox, Dialog, DialogBody, DialogFooter, FormGroup, HTMLSelect, InputGroup, TextArea };
});

vi.mock("../../../shared/api", () => ({ apiGet: vi.fn() }));

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

function renderEditor(objectType: ObjectType, onSave = vi.fn()) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <ObjectSecurityPolicyEditorDialog
        busy={false}
        i18n={createI18n("en-US")}
        isOpen
        objectType={objectType}
        onClose={() => undefined}
        onSave={onSave}
      />
    );
  });
  return { onSave, view: container };
}

function objectType(security: ObjectType["security"]): ObjectType {
  return {
    id: "Asset",
    name: "Asset",
    primaryKey: "assetId",
    properties: [
      { id: "assetId", name: "Asset ID", type: "string" },
      { id: "ownerId", name: "Owner ID", type: "string" }
    ],
    security
  } as ObjectType;
}

describe("ObjectSecurityPolicyEditorDialog", () => {
  it("adds an object policy and submits authoritative override metadata", () => {
    const { onSave, view } = renderEditor(objectType({
      inheritance: "override",
      objectPolicies: [],
      propertyPolicies: [],
      canTestPolicies: true,
      evaluatedAt: "2026-08-11T00:00:00.000Z"
    }));

    const addButtons = [...view.querySelectorAll("button")].filter((button) => button.textContent === "Add policy");
    act(() => addButtons[0]?.click());
    const saveButton = [...view.querySelectorAll("button")].find((button) => button.textContent === "Save governed draft");
    act(() => saveButton?.click());

    expect(onSave).toHaveBeenCalledWith({
      inheritance: "override",
      objectPolicies: [{ id: "object-policy-1", label: "object-policy-1", status: "ready" }],
      propertyPolicies: []
    });
  });

  it("refuses to submit override mode without a ready object policy", () => {
    const { onSave, view } = renderEditor(objectType({
      inheritance: "override",
      objectPolicies: [],
      propertyPolicies: []
    }));

    const saveButton = [...view.querySelectorAll("button")].find((button) => button.textContent === "Save governed draft");
    act(() => saveButton?.click());

    expect(onSave).not.toHaveBeenCalled();
    expect(view.textContent).toContain("Object-policy mode requires at least one ready object policy.");
  });

  it("loads governed reference choices and saves their stable IDs", async () => {
    vi.mocked(apiGet).mockImplementation(async () => {
      return {
        ok: true,
        kind: "platform_project_principals",
        generatedAt: "2026-08-11T00:00:00.000Z",
        total: 2,
        items: [
          { principalId: "user-one", principalType: "user", displayName: "User One", status: "active" },
          { principalId: "group-one", principalType: "group", displayName: "Group One", status: "active" }
        ], page: { limit: 100, nextCursor: null }
      } as never;
    });
    const target = objectType({
      inheritance: "override",
      objectPolicies: [{ id: "owned", label: "Owned", status: "ready" }],
      propertyPolicies: []
    });
    target.projectId = "project-one";
    const { onSave, view } = renderEditor(target);

    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 10));
    });
    const referenceSelects = [...view.querySelectorAll<HTMLElement>(".object-security-policy-editor__references")];
    expect(referenceSelects).toHaveLength(2);
    expect(referenceSelects[0]?.textContent).toContain("User One (user-one)");
    expect(referenceSelects[1]?.textContent).toContain("Group One (group-one)");

    const groupCheckbox = [...(referenceSelects[1]?.querySelectorAll("label") ?? [])]
      .find((label) => label.textContent?.includes("Group One"))
      ?.querySelector("input");
    act(() => groupCheckbox?.click());
    const saveButton = [...view.querySelectorAll("button")].find((button) => button.textContent === "Save governed draft");
    act(() => saveButton?.click());

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      objectPolicies: [expect.objectContaining({
        principalRequirements: { groupIds: ["group-one"] }
      })]
    }));
  });
});
