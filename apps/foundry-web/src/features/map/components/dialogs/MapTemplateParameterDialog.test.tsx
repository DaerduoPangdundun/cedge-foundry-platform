// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  SelectHTMLAttributes
} from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import { MapTemplateParameterDialog } from "./MapTemplateParameterDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({ text, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
    text?: ReactNode;
  }) => <button {...props}>{text ?? props.children}</button>,
  Callout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Dialog: ({
    children,
    isOpen,
    title
  }: {
    children: ReactNode;
    isOpen: boolean;
    title: ReactNode;
  }) => isOpen ? <section><h1>{title}</h1>{children}</section> : null,
  HTMLSelect: ({
    options,
    ...props
  }: SelectHTMLAttributes<HTMLSelectElement> & {
    options: Array<{ label: string; value: string }>;
  }) => (
    <select {...props}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>{option.label}</option>
      ))}
    </select>
  ),
  InputGroup: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />
}));

describe("MapTemplateParameterDialog", () => {
  it("collects a Saved ObjectSet value for a required object parameter", () => {
    const onApply = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapTemplateParameterDialog
          initialValues={{}}
          isOpen
          loading={false}
          onApply={onApply}
          onClose={vi.fn()}
          parameters={[{
            id: "vessels",
            name: "Vessels",
            type: "object",
            objectTypeId: "vessel",
            layerId: "vessel-layer",
            required: true
          }]}
        />
      </I18nProvider>
    ));

    const select = container.querySelector("select")!;
    const input = container.querySelector("input")!;
    act(() => {
      select.value = "object-set-rid";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      valueSetter?.call(input, "saved-set-1");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      container.querySelector("form")!.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true })
      );
    });

    expect(onApply).toHaveBeenCalledWith({
      vessels: { kind: "object-set-rid", objectSetRid: "saved-set-1" }
    });
    act(() => root.unmount());
  });
});
