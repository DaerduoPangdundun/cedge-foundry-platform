// @vitest-environment happy-dom

import { act, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { WorkflowLineageOntologySelector } from "./WorkflowLineageOntologySelector";

vi.mock("@blueprintjs/core", () => ({
  Button: ({ children, minimal: _minimal, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { minimal?: boolean }) => <button type="button" {...props}>{children}</button>,
  Icon: ({ className, icon }: { className?: string; icon: string }) => <i className={className} data-icon={icon} />,
  Menu: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  MenuItem: ({ active: _active, icon: _icon, text, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; icon?: string; text?: ReactNode }) => <button type="button" {...props}>{text}</button>,
  Popover: ({ children, content }: { children?: ReactNode; content?: ReactNode }) => <>{children}{content}</>
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkflowLineageOntologySelector", () => {
  const i18n = createI18n("en-US");
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("stays hidden for a single Ontology and exposes a warning selector for multiple", () => {
    const onSelect = vi.fn();
    act(() => root.render(<WorkflowLineageOntologySelector contexts={[{ id: "one", name: "Primary" }]} i18n={i18n} selectedOntologyId="one" onSelect={onSelect} />));
    expect(container.firstElementChild).toBeNull();

    act(() => root.render(<WorkflowLineageOntologySelector contexts={[{ id: "one", name: "Primary" }, { id: "two", name: "Foreign" }]} i18n={i18n} selectedOntologyId="one" onSelect={onSelect} />));
    expect(container.querySelector('[data-icon="cube"]')).not.toBeNull();
    expect(container.querySelector('[data-icon="warning-sign"]')).not.toBeNull();
    const foreign = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Foreign");
    expect(foreign).toBeDefined();
    act(() => foreign?.click());
    expect(onSelect).toHaveBeenCalledWith("two");
  });
});
