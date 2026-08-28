// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { FileExplorerRecord } from "../../../shared/types";
import { CreateObjectTypeSaveLocationStep } from "./CreateObjectTypeSaveLocationStep";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  function Icon({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) {
    return React.createElement("span", { "data-icon": icon, ...props });
  }
  function Button({
    alignText: _alignText,
    children,
    fill: _fill,
    icon: _icon,
    rightIcon: _rightIcon,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) {
    return React.createElement("button", props, children);
  }
  function InputGroup({ leftIcon: _leftIcon, ...props }: InputHTMLAttributes<HTMLInputElement> & Record<string, unknown>) {
    return React.createElement("input", props);
  }
  return { Button, Icon, InputGroup };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("CreateObjectTypeSaveLocationStep", () => {
  it("renders all available projects and the selected project", () => {
    const projects = [project("project-singapore", "Singapore Maritime", "Speed workspace"), project("project-ops", "Operations", "Core")];
    renderStep(projects, projects[0]);

    expect(container?.querySelectorAll('[role="option"]')).toHaveLength(2);
    expect(container?.textContent).toContain("Singapore Maritime");
    expect(container?.textContent).toContain("Speed workspace");
    expect(container?.textContent).toContain("All projects");
    act(() => container?.querySelector<HTMLButtonElement>(".object-wizard-save-permissions")?.click());
    expect(container?.textContent).toContain("select Save to publish");
  });

  it("fails closed when no project is selected", () => {
    renderStep([project("project-ops", "Operations", "Core")], null);
    expect(container?.textContent).toContain("Choose a project where this object type will be saved.");
  });

  it("filters the project picker by project or portfolio name", () => {
    const projects = [project("project-singapore", "Singapore Maritime", "Speed workspace"), project("project-ops", "Operations", "Core")];
    renderStep(projects, projects[0]);
    const input = container?.querySelector<HTMLInputElement>('input[aria-label="Search projects..."]');
    act(() => {
      if (!input) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "Core");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container?.querySelectorAll('[role="option"]')).toHaveLength(1);
    expect(container?.textContent).toContain("Operations");
  });
});

function renderStep(projectOptions: FileExplorerRecord[], selectedProject: FileExplorerRecord | null) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <CreateObjectTypeSaveLocationStep
          projectOptions={projectOptions}
          selectedProject={selectedProject}
          selectedProjectId={selectedProject?.id ?? ""}
          onProjectChange={vi.fn()}
        />
      </I18nProvider>
    );
  });
}

function project(id: string, name: string, portfolio: string): FileExplorerRecord {
  return {
    id,
    kind: "project",
    name,
    portfolio,
    role: "owner",
    icon: "folder-close"
  };
}
