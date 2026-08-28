// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  SelectHTMLAttributes
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import { MapSettingsDialog } from "./MapSettingsDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    intent: _intent,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    intent?: string;
    text?: ReactNode;
  }) => <button {...props}>{text ?? props.children}</button>,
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
    fill: _fill,
    options,
    ...props
  }: SelectHTMLAttributes<HTMLSelectElement> & {
    fill?: boolean;
    options: Array<{ label: string; value: string }>;
  }) => (
    <select {...props}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>{option.label}</option>
      ))}
    </select>
  ),
  NumericInput: ({
    fill: _fill,
    onValueChange,
    selectAllOnFocus: _selectAllOnFocus,
    ...props
  }: Omit<InputHTMLAttributes<HTMLInputElement>, "onChange"> & {
    fill?: boolean;
    onValueChange: (value: number, valueAsString: string) => void;
    selectAllOnFocus?: boolean;
  }) => (
    <input
      {...props}
      type="number"
      onChange={(event) => onValueChange(
        event.currentTarget.valueAsNumber,
        event.currentTarget.value
      )}
    />
  ),
  Switch: ({
    checked,
    label,
    onChange
  }: {
    checked: boolean;
    label: ReactNode;
    onChange: InputHTMLAttributes<HTMLInputElement>["onChange"];
  }) => (
    <label>
      <input checked={checked} onChange={onChange} type="checkbox" />
      {label}
    </label>
  )
}));

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("MapSettingsDialog", () => {
  it("forces the official 24-hour format when UTC is selected", () => {
    const onApply = vi.fn();
    const onApplyUserSettings = vi.fn();
    const onClose = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push({ container, root });

    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapSettingsDialog
          constraints={{
            defaultPollingIntervalSeconds: 20,
            minimumPollingIntervalSeconds: 15,
            defaultTimeSeriesPointCount: 200,
            maximumTimeSeriesPointCount: 500,
            objectSearchLimit: 100,
            searchAroundLimit: 500,
            objectTileAutoThreshold: 1000,
            automaticObjectSearch: true
          }}
          isOpen
          onApply={onApply}
          onApplyUserSettings={onApplyUserSettings}
          onClose={onClose}
          settings={{
            timeZone: "local",
            timeFormat: "12-hour",
            pollingIntervalSeconds: 20,
            timeSeriesBuckets: 200,
            theme: "light",
            basemap: "platform",
            experimentalLabels: false
          }}
          userSettings={{ units: "metric", geoJsonPanelEnabled: false }}
        />
      </I18nProvider>
    ));

    const pollingInterval = container.querySelector<HTMLInputElement>(
      'input[aria-label="Polling interval"]'
    );
    expect(pollingInterval?.value).toBe("20");
    expect(pollingInterval?.min).toBe("15");
    act(() => {
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      valueSetter?.call(pollingInterval, "45");
      pollingInterval!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const timeSeriesBuckets = container.querySelector<HTMLInputElement>(
      'input[aria-label="Time series buckets"]'
    );
    expect(timeSeriesBuckets?.value).toBe("200");
    expect(timeSeriesBuckets?.max).toBe("500");

    const selects = container.querySelectorAll<HTMLSelectElement>("select");
    act(() => {
      selects[0].value = "nautical";
      selects[0].dispatchEvent(new Event("change", { bubbles: true }));
      selects[1].value = "dark";
      selects[1].dispatchEvent(new Event("change", { bubbles: true }));
      selects[2].value = "utc";
      selects[2].dispatchEvent(new Event("change", { bubbles: true }));
      const switches = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
      switches[0].click();
      switches[1].click();
    });

    expect(selects[3].disabled).toBe(true);
    expect(selects[3].value).toBe("24-hour");
    expect(container.textContent).toContain("UTC maps use 24-hour time");

    const apply = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Apply settings");
    act(() => apply!.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(onApply).toHaveBeenCalledWith({
      timeZone: "utc",
      timeFormat: "24-hour",
      pollingIntervalSeconds: 45,
      timeSeriesBuckets: 200,
      theme: "dark",
      basemap: "platform",
      experimentalLabels: true
    });
    expect(onApplyUserSettings).toHaveBeenCalledWith({
      units: "nautical",
      geoJsonPanelEnabled: true
    });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
