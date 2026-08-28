// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { ObjectTypeBackingDatasetDialog } from "./ObjectTypeBackingDatasetDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
    children,
    disabled,
    icon,
    minimal: _minimal,
    rightIcon,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) {
    return React.createElement("button", { disabled, ...props }, children ?? String(icon ?? rightIcon ?? ""));
  }

  function Icon({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) {
    return React.createElement("span", { "data-icon": icon, ...props });
  }

  return { Button, Icon };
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

describe("ObjectTypeBackingDatasetDialog", () => {
  it("shows the official empty-name placeholder and disables Save until a name is entered", () => {
    const onBackingDatasetNameChange = vi.fn();
    renderDialog({ backingDatasetName: "", onBackingDatasetNameChange });

    const input = container?.querySelector("input");
    expect(input?.getAttribute("placeholder")).toBe("Enter a name...");
    expect(saveButton()?.disabled).toBe(true);
  });

  it("enables Save when a backing dataset name is present", () => {
    renderDialog({ backingDatasetName: "Memory Backing Dataset" });

    expect(saveButton()?.disabled).toBe(false);
  });
});

function renderDialog({
  backingDatasetName,
  onBackingDatasetNameChange = vi.fn()
}: {
  backingDatasetName: string;
  onBackingDatasetNameChange?: (value: string) => void;
}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ObjectTypeBackingDatasetDialog
          backingDatasetLocation="[Gena] AIP Agents"
          backingDatasetLocations={["[Gena] AIP Agents", "data"]}
          backingDatasetName={backingDatasetName}
          locationPickerOpen={false}
          open
          onBackingDatasetLocationChange={vi.fn()}
          onBackingDatasetNameChange={onBackingDatasetNameChange}
          onClose={vi.fn()}
          onLocationPickerOpenChange={vi.fn()}
          onSave={vi.fn()}
        />
      </I18nProvider>
    );
  });
}

function saveButton(): HTMLButtonElement | undefined {
  return Array.from(container?.querySelectorAll("button") ?? [])
    .find((button) => button.textContent === "Save") as HTMLButtonElement | undefined;
}
