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
import type { MapSearchAroundFunctionCandidate } from "../../model/templates/mapSearchAroundFunction";
import { MapSearchAroundFunctionOptions } from "./MapSearchAroundFunctionOptions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    intent: _intent,
    small: _small,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    intent?: string;
    small?: boolean;
    text?: ReactNode;
  }) => <button {...props}>{text ?? props.children}</button>,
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
  Icon: ({ icon }: { icon: string }) => <span>{icon}</span>,
  InputGroup: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />
}));

describe("MapSearchAroundFunctionOptions", () => {
  it("collects typed scalar values before running the governed candidate", async () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const onRun = vi.fn();
    const candidate = searchAroundCandidate();
    await act(async () => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapSearchAroundFunctionOptions
          candidates={[candidate]}
          disabled={false}
          onRun={onRun}
        />
      </I18nProvider>
    ));

    const input = container.querySelector<HTMLInputElement>('input[type="number"]')!;
    await act(async () => {
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      valueSetter?.call(input, "25");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const button = [...container.querySelectorAll("button")]
      .find((element) => element.textContent?.includes("Run function"))!;
    await act(async () => button.click());

    expect(onRun).toHaveBeenCalledWith(candidate, { radius: 25 });
    act(() => root.unmount());
  });
});

function searchAroundCandidate(): MapSearchAroundFunctionCandidate {
  return {
    definition: {
      id: "nearby-vessels",
      title: "Nearby vessels",
      version: "1.0.0"
    } as MapSearchAroundFunctionCandidate["definition"],
    objectInput: {
      id: "vessel",
      label: "Vessel",
      type: "object",
      objectTypeId: "Vessel",
      required: true
    },
    scalarInputs: [{
      id: "radius",
      label: "Radius",
      type: "number",
      required: true
    }],
    output: {
      id: "result",
      label: "Result",
      type: "object",
      required: true
    }
  };
}
