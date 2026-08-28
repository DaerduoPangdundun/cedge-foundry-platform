// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { OntologyInterface } from "../../../shared/types";
import { CreateObjectTypePropertiesInterfaceStrip } from "./CreateObjectTypePropertiesInterfaceStrip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({ children, icon: _icon, minimal: _minimal, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) {
    return React.createElement("button", props, children);
  }

  function Checkbox({ children, checked, onChange, ...props }: HTMLAttributes<HTMLLabelElement> & { checked?: boolean; onChange?: () => void; children?: ReactNode }) {
    return React.createElement(
      "label",
      props,
      React.createElement("input", { type: "checkbox", checked, onChange }),
      children
    );
  }

  function Icon({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) {
    return React.createElement("span", { "data-icon": icon, ...props });
  }

  function Tag({ children }: { children?: ReactNode }) {
    return React.createElement("span", {}, children);
  }

  return { Button, Checkbox, Icon, Tag };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("CreateObjectTypePropertiesInterfaceStrip", () => {
  it("opens the real interface picker and reports the selected interface", () => {
    const onInterfaceToggle = vi.fn();
    renderStrip([], onInterfaceToggle);

    const openButton = button("Implement interface");
    expect(openButton.getAttribute("aria-expanded")).toBe("false");
    act(() => openButton.click());

    expect(container?.querySelector('[role="group"]')).not.toBeNull();
    const checkbox = container?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(checkbox).not.toBeNull();
    act(() => checkbox?.click());
    expect(onInterfaceToggle).toHaveBeenCalledWith("demoInterface");
  });
});

function renderStrip(interfaceIds: string[], onInterfaceToggle: (interfaceId: string) => void) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <CreateObjectTypePropertiesInterfaceStrip
          interfaceIds={interfaceIds}
          interfaces={[demoInterface]}
          onInterfaceToggle={onInterfaceToggle}
        />
      </I18nProvider>
    );
  });
}

function button(label: string): HTMLButtonElement {
  const match = Array.from(container?.querySelectorAll("button") ?? []).find((candidate) => candidate.textContent?.includes(label));
  if (!(match instanceof HTMLButtonElement)) throw new Error(`Button not found: ${label}`);
  return match;
}

const demoInterface = {
  id: "demoInterface",
  label: "Demo Resource",
  description: "",
  propertyIds: [],
  actionTypeIds: [],
  implementedBy: [],
  status: "ready"
} as OntologyInterface;
