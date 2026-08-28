// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { OntologyCatalogEntry } from "./OntologyCatalogModel";
import { OntologyAuxiliaryResourceDetail } from "./OntologyAuxiliaryResourceDetail";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  const passthrough = ({ children }: { children?: ReactNode }) => React.createElement("div", null, children);
  return {
    Alert: ({
      cancelButtonText,
      children,
      confirmButtonText,
      isOpen,
      onCancel,
      onConfirm
    }: {
      cancelButtonText?: ReactNode;
      children?: ReactNode;
      confirmButtonText?: ReactNode;
      isOpen?: boolean;
      onCancel?: () => void;
      onConfirm?: () => void;
    }) => isOpen ? React.createElement(
      "div",
      { role: "alertdialog" },
      children,
      React.createElement("button", { onClick: onCancel }, cancelButtonText),
      React.createElement("button", { onClick: onConfirm }, confirmButtonText)
    ) : null,
    Alignment: { LEFT: "left", RIGHT: "right" },
    Button: ({
      disabled,
      onClick,
      text
    }: {
      disabled?: boolean;
      onClick?: () => void;
      text?: ReactNode;
    }) => React.createElement("button", { disabled, onClick }, text),
    ButtonGroup: passthrough,
    Card: passthrough,
    Callout: passthrough,
    Icon: () => null,
    Intent: { DANGER: "danger" },
    Navbar: passthrough,
    NavbarDivider: () => React.createElement("span"),
    NavbarGroup: passthrough,
    Tag: passthrough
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

describe("OntologyAuxiliaryResourceDetail", () => {
  it("requires confirmation before creating a governed delete draft", async () => {
    const onDelete = vi.fn(async () => undefined);
    renderDetail(onDelete);

    await clickButton("Create delete draft");
    expect(onDelete).not.toHaveBeenCalled();
    expect(container?.querySelector('[role="alertdialog"]')?.textContent).toContain(
      "Status remains published until the draft is reviewed and published."
    );

    await clickButton("Cancel");
    expect(container?.querySelector('[role="alertdialog"]')).toBeNull();
    expect(onDelete).not.toHaveBeenCalled();

    await clickButton("Create delete draft");
    const dialog = container?.querySelector('[role="alertdialog"]');
    const confirm = [...(dialog?.querySelectorAll("button") ?? [])]
      .find((button) => button.textContent === "Create delete draft");
    if (!confirm) throw new Error("Missing delete draft confirmation button");
    await act(async () => {
      confirm.click();
    });

    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(container?.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it("keeps the confirmation open and surfaces delete failures", async () => {
    renderDetail(async () => {
      throw new Error("delete draft was rejected");
    });

    await clickButton("Create delete draft");
    const dialog = container?.querySelector('[role="alertdialog"]');
    const confirm = [...(dialog?.querySelectorAll("button") ?? [])]
      .find((button) => button.textContent === "Create delete draft");
    if (!confirm) throw new Error("Missing delete draft confirmation button");
    await act(async () => {
      confirm.click();
    });

    expect(container?.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(container?.textContent).toContain("delete draft was rejected");
  });

  it("opens the owning Object Type from a property detail", async () => {
    const onOpenOwner = vi.fn();
    renderDetail(async () => undefined, onOpenOwner);

    await clickButton("Open owning Object Type");

    expect(onOpenOwner).toHaveBeenCalledTimes(1);
  });

  it("opens a navigable usage target while keeping registry-only rows static", async () => {
    const onOpenUsageTarget = vi.fn();
    renderDetail(async () => undefined, undefined, onOpenUsageTarget);

    await clickButton("Port callReferenced by a shared propertyObject TypesdataClass");

    expect(onOpenUsageTarget).toHaveBeenCalledWith(expect.objectContaining({
      id: "object:port-call",
      target: { type: "objectType", id: "port-call" }
    }));
    expect(container?.textContent).toContain("Registry-only reference");
    expect([...container?.querySelectorAll("button") ?? []].some(
      (button) => button.textContent?.includes("Registry-only reference")
    )).toBe(false);
  });
});

function renderDetail(
  onDelete: () => Promise<void>,
  onOpenOwner?: () => void,
  onOpenUsageTarget?: Parameters<typeof OntologyAuxiliaryResourceDetail>[0]["onOpenUsageTarget"]
) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const entry: OntologyCatalogEntry = {
    id: "shared-property:status",
    title: "Status",
    description: "Shared status contract",
    category: "sharedProperties",
    icon: "property",
    status: "active",
    stats: ["3 object types"],
    selectionType: "sharedProperty",
    payload: {}
  };
  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <OntologyAuxiliaryResourceDetail
          entry={entry}
          saving={false}
          onBack={() => undefined}
          onDelete={onDelete}
          onEdit={() => undefined}
          onOpenOwner={onOpenOwner}
          onOpenUsageTarget={onOpenUsageTarget}
          usage={{
            rows: [
              {
                id: "object:port-call",
                icon: "cube",
                kind: "Object Types",
                label: "Port call",
                detail: "Referenced by a shared property",
                references: ["dataClass"],
                target: { type: "objectType", id: "port-call" }
              },
              {
                id: "file:registry.json",
                icon: "document",
                kind: "Code file",
                label: "Registry-only reference",
                detail: "No in-app destination",
                references: []
              }
            ],
            stats: [],
            summary: "2 registry references"
          }}
        />
      </I18nProvider>
    );
  });
}

async function clickButton(text: string) {
  const button = [...(container?.querySelectorAll("button") ?? [])]
    .find((candidate) => candidate.textContent === text);
  if (!button) throw new Error(`Missing button: ${text}`);
  await act(async () => {
    button.click();
  });
}
