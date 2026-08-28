// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { ObjectType } from "../../../shared/types";
import { ObjectSecurityTab } from "./ObjectSecurityTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  const Button = ({ children, onClick, text, type }: ButtonHTMLAttributes<HTMLButtonElement> & { text?: ReactNode }) =>
    React.createElement("button", { onClick, type: type ?? "button" }, children ?? text);
  const passthrough = ({ children }: { children?: ReactNode }) => React.createElement("div", null, children);
  const Icon = ({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) =>
    React.createElement("span", { "data-icon": icon, ...props });
  const Tag = ({ children }: { children?: ReactNode }) => React.createElement("span", null, children);
  return {
    Button,
    Callout: passthrough,
    Icon,
    Intent: { DANGER: "danger", NONE: "none", SUCCESS: "success", WARNING: "warning" },
    Tag
  };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

function renderSecurity(
  onTestPolicies?: () => void,
  onEditPolicies?: () => void,
  definitionAccess?: ReactNode
) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <ObjectSecurityTab
        definitionAccess={definitionAccess}
        i18n={createI18n("en-US")}
        objectType={{
          id: "Asset",
          name: "Asset",
          properties: [],
          projectBinding: { projectId: "project-one" },
          security: {
            inheritance: "datasource",
            objectPolicies: [{ id: "asset-view", label: "Asset view", status: "ready" }],
            propertyPolicies: [],
            canTestPolicies: true
          }
        } as unknown as ObjectType}
        onEditPolicies={onEditPolicies}
        onTestPolicies={onTestPolicies}
      />
    );
  });
  return container;
}

describe("ObjectSecurityTab", () => {
  it("does not render a no-op policy test button without a host evaluator", () => {
    const view = renderSecurity();
    expect(view.querySelector("button")).toBeNull();
    expect(view.textContent).toContain("Asset view");
    expect(view.textContent).toContain("ontology.edit");
    expect(view.textContent).toContain("project-one");
    expect(view.textContent).toContain("does not grant access to object instances");
  });

  it("wires the policy test button only when the host provides an evaluator", () => {
    const onTestPolicies = vi.fn();
    const view = renderSecurity(onTestPolicies);
    const button = view.querySelector("button");
    expect(button?.textContent).toBe("Test policies");
    act(() => button?.click());
    expect(onTestPolicies).toHaveBeenCalledOnce();
  });

  it("wires governed policy editing independently from policy testing", () => {
    const onEditPolicies = vi.fn();
    const view = renderSecurity(undefined, onEditPolicies);
    const button = view.querySelector("button");
    expect(button?.textContent).toBe("Edit policies");
    act(() => button?.click());
    expect(onEditPolicies).toHaveBeenCalledOnce();
  });

  it("keeps definition access inside the definition boundary and ahead of data security", () => {
    const view = renderSecurity(undefined, undefined, <div data-testid="definition-access">Definition ACL editor</div>);
    const definitionBoundary = view.querySelector(".object-security-boundary--definition");
    const dataBoundary = view.querySelector(".object-security-boundary--data");
    const editor = view.querySelector('[data-testid="definition-access"]');
    if (!definitionBoundary || !dataBoundary) throw new Error("Security boundaries were not rendered");

    expect(definitionBoundary.contains(editor)).toBe(true);
    expect(dataBoundary.contains(editor)).toBe(false);
    expect(definitionBoundary.compareDocumentPosition(dataBoundary) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();
  });
});
