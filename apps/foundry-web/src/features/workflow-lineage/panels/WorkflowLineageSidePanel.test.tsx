// @vitest-environment happy-dom

import {
  act,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode
} from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import { createI18n } from "../../../i18n";
import { WorkflowLineageSidePanel } from "./WorkflowLineagePanels";

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    active: _active,
    icon: _icon,
    loading: _loading,
    minimal: _minimal,
    rightIcon: _rightIcon,
    small: _small,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    active?: boolean;
    icon?: string;
    loading?: boolean;
    minimal?: boolean;
    rightIcon?: string;
    small?: boolean;
  }) => <button type="button" {...props} />,
  Callout: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Icon: ({ icon }: { icon: string }) => <span aria-hidden="true" data-icon={icon} />,
  InputGroup: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Menu: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  MenuItem: ({ text }: { text?: ReactNode }) => <button type="button">{text}</button>,
  Popover: ({ children }: { children?: ReactNode }) => <>{children}</>,
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Array<() => void> = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) unmount();
});

describe("WorkflowLineageSidePanel", () => {
  it("keeps relationship editing inside Links and opens it only on demand", () => {
    const onPinnedChange = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    mounted.push(() => {
      act(() => root.unmount());
      host.remove();
    });

    act(() => {
      root.render(
        <WorkflowLineageSidePanel
          branchLabel="Global branch"
          deletingRelationshipId={null}
          i18n={createI18n("en-US")}
          onCollapsedChange={vi.fn()}
          onDeleteRelationship={vi.fn().mockResolvedValue(undefined)}
          onPinnedChange={onPinnedChange}
          onPreviewCollapsedChange={vi.fn()}
          onRelationshipDraftChange={vi.fn()}
          onResourceSelect={vi.fn()}
          onSaveRelationship={vi.fn().mockResolvedValue(undefined)}
          pinned={false}
          previewCollapsed
          projectId="project-1"
          relatedEdges={[]}
          relationshipDraft={{ label: "", relationType: "depends_on", targetNodeId: "target" }}
          relationshipEditingEnabled
          relationshipSaving={false}
          resources={[]}
          selectedNode={node("selected", "Selected")}
          targetNodes={[node("target", "Target")]}
        />
      );
    });

    expect(host.textContent).toContain("Selection details");
    expect(host.textContent).toContain("Properties");
    expect(host.textContent).toContain("Links");
    expect(host.textContent).toContain("Data sources");
    expect(host.querySelector("[data-testid='workflow-lineage-relationship-editor']")).toBeNull();
    const pin = host.querySelector<HTMLButtonElement>('button[aria-label="Pin selection details"]');
    expect(pin).toBeTruthy();
    act(() => pin?.click());
    expect(onPinnedChange).toHaveBeenCalledWith(true);

    const toggle = host.querySelector<HTMLButtonElement>("[data-testid='workflow-lineage-add-relationship-toggle']");
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
    act(() => toggle?.click());

    expect(toggle?.getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelector("[data-testid='workflow-lineage-relationship-editor']")).not.toBeNull();
    expect(host.querySelectorAll("[data-testid='workflow-lineage-relationship-target'] option")).toHaveLength(1);
  });
});

function node(id: string, label: string): WorkflowLineageNode {
  return {
    branchState: "live",
    icon: "cube",
    id,
    kind: "ontology",
    label,
    provenance: {
      confidence: "declared",
      diagnostics: [],
      sourceContract: "ontology.object-type"
    },
    status: "ready",
    subtitle: "",
    x: 0,
    y: 0
  };
}
