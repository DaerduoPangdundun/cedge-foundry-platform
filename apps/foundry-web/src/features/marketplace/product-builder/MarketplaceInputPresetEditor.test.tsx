// @vitest-environment happy-dom

import {
  act,
  type ChangeEventHandler,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes
} from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { MarketplaceProductInput } from "../../../shared/types";
import { MarketplaceInputPresetEditor } from "./MarketplaceInputPresetEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({ disabled, onClick, text, type }: {
    disabled?: boolean;
    onClick?: () => void;
    text?: string;
    type?: "button" | "submit";
  }) => <button disabled={disabled} onClick={onClick} type={type}>{text}</button>,
  Checkbox: ({ checked, label, onChange }: {
    checked?: boolean;
    label?: ReactNode;
    onChange?: ChangeEventHandler<HTMLInputElement>;
  }) => <label>{label}<input checked={checked} onChange={onChange} type="checkbox" /></label>,
  HTMLSelect: (props: SelectHTMLAttributes<HTMLSelectElement>) => <select {...props} />,
  InputGroup: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>
}));

it("edits a cohesive override preset policy", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const onChange = vi.fn();
  const input: MarketplaceProductInput = {
    id: "warehouse",
    label: "Warehouse",
    type: "string",
    required: true,
    presetPolicy: {
      method: "overrides",
      presets: [{ id: "primary", label: "Primary", value: "warehouse-a" }],
      defaultPresetId: "primary",
      allowCustomValues: false
    }
  };

  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MarketplaceInputPresetEditor inputs={[input]} onChange={onChange} />
      </I18nProvider>
    );
  });

  const addButton = [...container.querySelectorAll("button")]
    .find((button) => button.textContent === "Add preset");
  act(() => addButton?.click());
  expect(onChange).toHaveBeenLastCalledWith({
    ...input,
    presetPolicy: {
      ...input.presetPolicy!,
      presets: [
        ...input.presetPolicy!.presets,
        { id: "preset-2", label: "Preset 2", value: "" }
      ]
    }
  });

  const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
  act(() => checkbox?.click());
  expect(onChange).toHaveBeenLastCalledWith({
    ...input,
    presetPolicy: { ...input.presetPolicy!, allowCustomValues: true }
  });

  act(() => root.unmount());
});
