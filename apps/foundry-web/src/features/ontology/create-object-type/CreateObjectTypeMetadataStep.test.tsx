// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, Ref, SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { CreateObjectTypeMetadataStep } from "./CreateObjectTypeMetadataStep";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
    children,
    icon,
    minimal: _minimal,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) {
    return React.createElement("button", props, children ?? String(icon ?? ""));
  }

  function Icon({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) {
    return React.createElement("span", { "data-icon": icon, ...props });
  }

  function HTMLSelect({
    children,
    fill: _fill,
    ...props
  }: SelectHTMLAttributes<HTMLSelectElement> & Record<string, unknown>) {
    return React.createElement("select", props, children);
  }

  function InputGroup({ inputRef, leftIcon: _leftIcon, ...props }: InputHTMLAttributes<HTMLInputElement> & { inputRef?: Ref<HTMLInputElement> } & Record<string, unknown>) {
    return React.createElement("input", { ...props, ref: inputRef });
  }

  return { Button, HTMLSelect, Icon, InputGroup };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
  }
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("CreateObjectTypeMetadataStep", () => {
  it("renders the metadata groups selector shown after datasource selection", () => {
    renderStep();

    const inputs = Array.from(container?.querySelectorAll("input") ?? []);
    expect(inputs.map((input) => input.value)).toContain("Memory Backing Dataset");
    expect(inputs.map((input) => input.value)).toContain("Memory Backing Datasets");
    expect(inputs.map((input) => input.value)).toContain("MemoryBackingDataset");
    expect(Array.from(container?.querySelectorAll("select") ?? []).map((select) => select.value)).toEqual([
      "experimental",
      "normal"
    ]);
    expect(textContent()).toContain("Groups");
    expect(textContent()).not.toContain("No group selected");
    expect(textContent()).toContain("Add to group");
    expect(textContent()).toContain("API name");
    expect(textContent()).toContain("Lifecycle status");
    expect(textContent()).toContain("Visibility");

    const addGroup = Array.from(container?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent?.includes("Add to group"));
    act(() => addGroup?.click());
    expect(textContent()).toContain("Maritime");
  });

  it("lets the memory icon search find the learning icon with the brain query", () => {
    renderStep();

    act(() => {
      iconButton().click();
    });
    const searchInput = searchIconInput();
    act(() => {
      searchInput.value = "brain";
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(container?.querySelector('button[aria-label="Learning"]')).not.toBeNull();
  });
});

function renderStep() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <CreateObjectTypeMetadataStep
          description=""
          developmentStatus="experimental"
          displayVisibility="normal"
          groups={[{
            id: "maritime",
            label: "Maritime",
            description: "",
            objectTypeIds: [],
            status: "ready"
          }]}
          groupIds={[]}
          icon="cube"
          iconColor="#2d72d2"
          id="MemoryBackingDataset"
          name="Memory Backing Dataset"
          pluralName="Memory Backing Datasets"
          onDescriptionChange={vi.fn()}
          onDevelopmentStatusChange={vi.fn()}
          onDisplayVisibilityChange={vi.fn()}
          onApiNameChange={vi.fn()}
          onApiNameClear={vi.fn()}
          onGroupToggle={vi.fn()}
          onIconChange={vi.fn()}
          onIconColorChange={vi.fn()}
          onNameChange={vi.fn()}
          onNameClear={vi.fn()}
          onPluralNameChange={vi.fn()}
          onPluralNameClear={vi.fn()}
        />
      </I18nProvider>
    );
  });
}

function textContent(): string {
  return container?.textContent ?? "";
}

function iconButton(): HTMLButtonElement {
  const button = container?.querySelector('button[aria-label="Icon"]');
  if (!(button instanceof HTMLButtonElement)) throw new Error("Icon button not found");
  return button;
}

function searchIconInput(): HTMLInputElement {
  const input = container?.querySelector('input[aria-label="Search for an icon..."]');
  if (!(input instanceof HTMLInputElement)) throw new Error("Search icon input not found");
  return input;
}
