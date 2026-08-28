// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, Ref } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { CreateObjectTypeDatasourceStep } from "./CreateObjectTypeDatasourceStep";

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

  function Callout({ children }: HTMLAttributes<HTMLDivElement>) {
    return React.createElement("div", null, children);
  }

  function InputGroup({ inputRef, leftIcon: _leftIcon, ...props }: InputHTMLAttributes<HTMLInputElement> & { inputRef?: Ref<HTMLInputElement> } & Record<string, unknown>) {
    return React.createElement("input", { ...props, ref: inputRef });
  }

  return { Button, Callout, Icon, InputGroup, Intent: { DANGER: "danger", PRIMARY: "primary", WARNING: "warning" } };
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

describe("CreateObjectTypeDatasourceStep", () => {
  it("renders the generated backing dataset folder as name plus parent path", () => {
    renderStep();

    expect(textContent()).toContain("[Gena] AIP Agents");
    expect(textContent()).toContain("/Ontologize Public-33fd9b");
    expect(textContent()).not.toContain("Memory Backing Dataset");
  });

  it("uses a searchable resource picker instead of an unreadable native select", () => {
    const onDatasourceIdChange = vi.fn();
    renderExistingStep(onDatasourceIdChange);

    expect(container?.querySelector("select")).toBeNull();
    clickButton("Choose datasource");

    expect(textContent()).toContain("Windchill parts");
    expect(textContent()).toContain("Coffee OSDK example");
    expect(textContent()).toContain("source.parts");

    const search = container?.querySelector<HTMLInputElement>('input[type="search"]');
    expect(search).toBeTruthy();
    act(() => {
      if (!search) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(search, "coffee");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(textContent()).not.toContain("Windchill parts");
    clickButton("Coffee OSDK example");
    expect(onDatasourceIdChange).toHaveBeenCalledWith("source.coffee");
    expect(container?.querySelector('[role="listbox"]')).toBeNull();
  });
});

function renderStep() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <CreateObjectTypeDatasourceStep
          backingDatasetLocation="/Ontologize Public-33fd9b/[Gena] AIP Agents"
          backingMode="generated"
          dataSources={[]}
          datasourceId=""
          hasBackingDataset
          permissionRowOpen={false}
          selectedDatasourceSchema={{ fields: [], unsupportedFields: [] }}
          selectedDatasourceColumnCount={0}
          selectedDatasourceHasKnownSchema={false}
          onBackingModeChange={vi.fn()}
          onDatasourceIdChange={vi.fn()}
          onOpenBackingDatasetDialog={vi.fn()}
          onPermissionRowOpenChange={vi.fn()}
        />
      </I18nProvider>
    );
  });
}

function renderExistingStep(onDatasourceIdChange: (id: string) => void) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <CreateObjectTypeDatasourceStep
          backingDatasetLocation=""
          backingMode="existing"
          dataSources={[
            {
              id: "source.parts",
              label: "Windchill parts",
              kind: "dataset",
              status: "ready",
              description: "Production parts",
              evidence: []
            },
            {
              id: "source.coffee",
              label: "Coffee OSDK example",
              kind: "pipeline",
              status: "partial",
              description: "Example pipeline output",
              evidence: []
            }
          ]}
          datasourceId=""
          hasBackingDataset={false}
          permissionRowOpen={false}
          selectedDatasourceSchema={{ fields: [], unsupportedFields: [] }}
          selectedDatasourceColumnCount={0}
          selectedDatasourceHasKnownSchema={false}
          onBackingModeChange={vi.fn()}
          onDatasourceIdChange={onDatasourceIdChange}
          onOpenBackingDatasetDialog={vi.fn()}
          onPermissionRowOpenChange={vi.fn()}
        />
      </I18nProvider>
    );
  });
}

function clickButton(text: string) {
  const button = Array.from(container?.querySelectorAll("button") ?? [])
    .find((candidate) => candidate.textContent?.includes(text));
  expect(button).toBeTruthy();
  act(() => button?.click());
}

function textContent(): string {
  return container?.textContent ?? "";
}
