// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import type { ButtonHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import type { MapTimeExtent } from "../../model/time/mapTime";
import { MapTimeFilterControl } from "./MapTimeFilterControl";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    active: _active,
    icon: _icon,
    intent: _intent,
    minimal: _minimal,
    rightIcon: _rightIcon,
    small: _small,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    active?: boolean;
    icon?: string;
    intent?: string;
    minimal?: boolean;
    rightIcon?: string;
    small?: boolean;
    text?: ReactNode;
  }) => <button {...props}>{text ?? props.children}</button>,
  Popover: ({
    children,
    content,
    isOpen
  }: {
    children: ReactNode;
    content: ReactNode;
    isOpen?: boolean;
  }) => <div>{children}{isOpen ? content : null}</div>
}));

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];
const available = {
  start: Date.parse("2026-08-02T03:00:00.000Z"),
  end: Date.parse("2026-08-02T05:00:00.000Z")
};

afterEach(() => {
  for (const { container, root } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("MapTimeFilterControl", () => {
  it("applies an explicitly entered governed time filter", () => {
    const onFilterChange = vi.fn();
    const container = renderControl(null, onFilterChange);
    click(container.querySelector('button[aria-label="Time filter"]'));

    changeInput(container, "Start", "2026-08-02T03:30:00");
    changeInput(container, "End", "2026-08-02T04:30:00");
    click(buttonWithText(container, "Apply"));

    expect(onFilterChange).toHaveBeenCalledWith({
      start: Date.parse("2026-08-02T03:30:00.000Z"),
      end: Date.parse("2026-08-02T04:30:00.000Z")
    });
  });

  it("rejects unordered or out-of-range filter input", () => {
    const onFilterChange = vi.fn();
    const container = renderControl(null, onFilterChange);
    click(container.querySelector('button[aria-label="Time filter"]'));

    changeInput(container, "Start", "2026-08-02T04:30:00");
    changeInput(container, "End", "2026-08-02T03:30:00");
    click(buttonWithText(container, "Apply"));

    expect(onFilterChange).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "ordered time range"
    );
  });

  it("clears an existing filter explicitly", () => {
    const onFilterChange = vi.fn();
    const filter = {
      start: Date.parse("2026-08-02T03:30:00.000Z"),
      end: Date.parse("2026-08-02T04:30:00.000Z")
    };
    const container = renderControl(filter, onFilterChange);
    click(container.querySelector('button[aria-label="Time filter"]'));
    click(buttonWithText(container, "Clear time filter"));
    expect(onFilterChange).toHaveBeenCalledWith(null);
  });
});

function renderControl(
  filter: MapTimeExtent | null,
  onFilterChange: (filter: MapTimeExtent | null) => void
): HTMLDivElement {
  const container = document.createElement("div");
  const root = createRoot(container);
  document.body.append(container);
  roots.push({ container, root });
  act(() => root.render(
    <I18nProvider value={createI18n("en-US")}>
      <MapTimeFilterControl
        available={available}
        defaultRange={available}
        filter={filter}
        onFilterChange={onFilterChange}
        onInteractionStart={() => undefined}
        settings={{ timeZone: "utc", timeFormat: "24-hour" }}
      />
    </I18nProvider>
  ));
  return container;
}

function changeInput(container: HTMLElement, label: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  expect(input).not.toBeNull();
  act(() => {
    input!.value = value;
    input!.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function click(element: Element | null) {
  expect(element).not.toBeNull();
  act(() => element!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
}

function buttonWithText(container: HTMLElement, text: string): HTMLButtonElement | null {
  return [...container.querySelectorAll<HTMLButtonElement>("button")]
    .find((button) => button.textContent === text) ?? null;
}
