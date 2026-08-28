// @vitest-environment happy-dom

import {
  act,
  type ButtonHTMLAttributes,
  type ChangeEvent,
  type InputHTMLAttributes,
  type ReactNode
} from "react";
import { createRoot, type Root } from "react-dom/client";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { WorkflowLineageResourceSearchPopover } from "./WorkflowLineageResourceSearchPopover";

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    children,
    icon,
    minimal: _minimal,
    rightIcon: _rightIcon,
    small: _small,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    icon?: string;
    minimal?: boolean;
    rightIcon?: string;
    small?: boolean;
    text?: ReactNode;
  }) => (
    <button type="button" {...props}>
      {text ?? children}
      {icon ? <span aria-hidden="true" data-icon={icon} /> : null}
    </button>
  ),
  Icon: ({ icon }: { icon: string }) => <span aria-hidden="true" data-icon={icon} />,
  InputGroup: ({
    leftIcon,
    onChange,
    rightElement,
    small: _small,
    ...props
  }: InputHTMLAttributes<HTMLInputElement> & {
    leftIcon?: string;
    rightElement?: ReactNode;
    small?: boolean;
  }) => (
    <label>
      {leftIcon ? <span aria-hidden="true" data-icon={leftIcon} /> : null}
      <input
        {...props}
        onInput={(event) => onChange?.(event as unknown as ChangeEvent<HTMLInputElement>)}
      />
      {rightElement}
    </label>
  )
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkflowLineageResourceSearchPopover", () => {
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

  it("requires a query before rendering or bulk-adding the available catalog", async () => {
    const onRestoreNodes = vi.fn();
    await renderSearch({
      matchingNodes: resources(55),
      onRestoreNodes,
      query: ""
    });

    expect(container.textContent).toContain("55 matching resources");
    expect(container.textContent).toContain("Search by resource name, type, or status");
    expect(buttonByText("Add all").disabled).toBe(true);
    expect(container.querySelectorAll(".workflow-lineage-removed-search-results div > button")).toHaveLength(0);
  });

  it("caps broad results and restores a specifically selected resource", async () => {
    const onRestoreNodes = vi.fn();
    await renderSearch({
      matchingNodes: resources(55),
      onRestoreNodes,
      query: "resource"
    });

    expect(container.querySelectorAll(".workflow-lineage-removed-search-results div > button")).toHaveLength(40);
    expect(container.textContent).toContain("Showing the first 40 of 55 matches");
    expect(buttonByText("Add all").disabled).toBe(false);

    const firstResourceButton = Array.from(container.querySelectorAll("button"))
      .find((candidate) => candidate.querySelector("strong")?.textContent === "Resource 0");
    if (!firstResourceButton) throw new Error("first resource button not found");
    firstResourceButton.click();
    expect(onRestoreNodes).toHaveBeenCalledWith(["resource-0"]);
  });

  async function renderSearch(overrides: Partial<Parameters<typeof WorkflowLineageResourceSearchPopover>[0]> = {}) {
    await act(async () => {
      root.render(
        <WorkflowLineageResourceSearchPopover
          i18n={createI18n("en-US")}
          matchingNodes={[]}
          query=""
          showAvailableResources
          onClose={() => undefined}
          onQueryChange={() => undefined}
          onRestoreNodes={() => undefined}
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

function resources(count: number): WorkflowLineageNode[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `resource-${index}`,
    kind: "source",
    label: `Resource ${index}`,
    status: "ready",
    subtitle: "source",
    x: index * 10,
    y: index * 10
  })) as WorkflowLineageNode[];
}
