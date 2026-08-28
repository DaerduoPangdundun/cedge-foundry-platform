// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  act,
  type ButtonHTMLAttributes,
  type ChangeEvent,
  type InputHTMLAttributes,
  type ReactNode
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { WorkflowLineageHome } from "../panels/WorkflowLineagePanels";

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    active,
    children,
    className = "",
    icon,
    intent: _intent,
    large: _large,
    loading: _loading,
    minimal: _minimal,
    onClick,
    outlined: _outlined,
    rightIcon: _rightIcon,
    small: _small,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    active?: boolean;
    icon?: string;
    intent?: string;
    large?: boolean;
    loading?: boolean;
    minimal?: boolean;
    outlined?: boolean;
    rightIcon?: string;
    small?: boolean;
    text?: ReactNode;
  }) => (
    <button className={`${className}${active ? " bp6-active" : ""}`} onClick={onClick} type="button" {...props}>
      {text ?? children}
      {icon ? <span aria-hidden="true" data-icon={icon} /> : null}
    </button>
  ),
  Callout: ({ children, className = "" }: { children?: ReactNode; className?: string }) => <div className={className}>{children}</div>,
  Icon: ({ icon }: { icon: string }) => <span aria-hidden="true" data-icon={icon} />,
  InputGroup: ({ className = "", fill: _fill, large: _large, leftIcon, onChange, ...props }: InputHTMLAttributes<HTMLInputElement> & {
    fill?: boolean;
    large?: boolean;
    leftIcon?: string;
  }) => (
    <label className={className}>
      {leftIcon ? <span aria-hidden="true" data-icon={leftIcon} /> : null}
      <input
        {...props}
        onInput={(event) => onChange?.(event as unknown as ChangeEvent<HTMLInputElement>)}
      />
    </label>
  ),
  Menu: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  MenuItem: ({ text }: { text?: ReactNode }) => <button type="button">{text}</button>,
  Popover: ({ children }: { children?: ReactNode }) => <>{children}</>,
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkflowLineageHome", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("renders the official Workshop quick-start landing contract with real application actions", async () => {
    const onNewWorkflow = vi.fn();
    const onOpenGraph = vi.fn();
    const onOpenWorkshop = vi.fn();
    await renderHome({ onNewWorkflow, onOpenGraph, onOpenWorkshop });

    expect(container.querySelector<HTMLInputElement>('input[placeholder="Search Workshop applications..."]')).toBeTruthy();
    expect(container.textContent).toContain("Maritime readiness");
    expect(container.textContent).toContain("2 object types · 1 action types · 6 widgets");
    expect(container.textContent).toContain("Port call readiness");
    expect(container.textContent).toContain("Singapore operations");

    const newWorkflow = buttonByText("Start with a blank graph");
    const workshopCard = container.querySelector<HTMLButtonElement>(".workflow-lineage-home-workshop-card");
    const savedGraph = container.querySelector<HTMLButtonElement>(".workflow-lineage-home-saved-card");
    if (!workshopCard || !savedGraph) throw new Error("landing cards missing");
    newWorkflow.click();
    workshopCard.click();
    savedGraph.click();

    expect(newWorkflow.disabled).toBe(true);
    expect(newWorkflow.title).toContain("one Workflow Lineage graph per project");
    expect(onNewWorkflow).not.toHaveBeenCalled();
    expect(onOpenWorkshop).toHaveBeenCalledWith("workshop-maritime");
    expect(onOpenGraph).toHaveBeenCalledOnce();
  });

  it("enables creation only when the current project does not already govern a workflow", async () => {
    const onNewWorkflow = vi.fn();
    await renderHome({ available: false, onNewWorkflow });

    const newWorkflow = buttonByText("Start with a blank graph");
    expect(newWorkflow.disabled).toBe(false);
    newWorkflow.click();

    expect(onNewWorkflow).toHaveBeenCalledOnce();
  });

  it("filters the governed Workshop application cards", async () => {
    await renderHome();
    const search = container.querySelector<HTMLInputElement>('input[placeholder="Search Workshop applications..."]');
    if (!search) throw new Error("Workshop search input missing");
    await act(async () => {
      search.value = "does-not-exist";
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.textContent).toContain("No matching Workshop applications");
    expect(container.querySelectorAll(".workflow-lineage-home-workshop-card")).toHaveLength(0);
  });

  it("does not fabricate a saved graph when only Workshop applications are available", async () => {
    await renderHome({ available: false });

    expect(container.textContent).toContain("Maritime readiness");
    expect(container.querySelector(".workflow-lineage-home-saved-card")).toBeNull();
  });

  it("keeps the official Workshop landing content-sized and responsive", () => {
    const stylesheet = readFileSync(resolve(
      process.cwd(),
      "apps/foundry-web/src/features/workflow-lineage/home/WorkflowLineageHome.css"
    ), "utf8");
    const officialHomeShell = stylesheet.match(
      /\.workflow-lineage-home \.workflow-lineage-home-shell\s*\{([^}]*)\}/
    )?.[1];

    expect(officialHomeShell).toContain("grid-template-columns: minmax(0, 1fr);");
    expect(officialHomeShell).toContain("grid-template-rows: auto auto auto;");
    expect(officialHomeShell).not.toContain("grid-template-rows: auto minmax(0, 1fr);");
    expect(stylesheet).toContain("grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));");
    expect(stylesheet).toContain("@media (max-width: 600px)");
    expect(stylesheet).toContain(".workflow-lineage-home-toolbar > .bp6-input-group");
    expect(stylesheet).toContain("grid-template-columns: minmax(0, 1fr);");
  });

  async function renderHome(overrides: Partial<Parameters<typeof WorkflowLineageHome>[0]> = {}) {
    await act(async () => {
      root.render(
        <WorkflowLineageHome
          available
          currentProjectId="project-singapore"
          i18n={createI18n("en-US")}
          loading={false}
          notice={null}
          title="Port call readiness"
          workshopApps={[{
            applicationId: "workshop:workshop-maritime",
            producer: "workshop",
            producerAppId: "workshop-maritime",
            title: "Maritime readiness",
            description: "Operational readiness application",
            publishedBy: "Platform Admin",
            counts: { objectTypes: 2, actionTypes: 1, widgets: 6 }
          } as any]}
          workshopAppsLoading={false}
          workspaceLabel="Singapore operations"
          onNewWorkflow={() => undefined}
          onNoticeDismiss={() => undefined}
          onOpenGraph={() => undefined}
          onOpenWorkshop={() => undefined}
          {...overrides}
        />
      );
    });
  }

  function buttonByText(text: string): HTMLButtonElement {
    const button = Array.from(container.querySelectorAll("button"))
      .find((candidate) => candidate.textContent?.trim() === text);
    if (!button) throw new Error(`button not found: ${text}`);
    return button;
  }
});
