// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import { createI18n } from "../../../i18n";
import { WorkflowLineageResourceDetails } from "./WorkflowLineageResourceDetails";

vi.mock("@blueprintjs/core", () => ({
  Icon: ({ icon }: { icon: string }) => <span aria-hidden="true" data-icon={icon} />
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkflowLineageResourceDetails", () => {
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

  it("renders localized function sections and authoritative source code", () => {
    act(() => root.render(
      <WorkflowLineageResourceDetails
        i18n={createI18n("zh-CN")}
        node={node("aip", {
          id: "readiness",
          source: { repositoryName: "functions", code: "return readiness;" },
          inputs: [{ id: "vessel", type: "object" }],
          outputs: [{ id: "score", type: "number" }],
          blocks: []
        })}
      />
    ));

    expect(container.textContent).toContain("函数接口");
    expect(container.textContent).toContain("代码仓库");
    expect(container.textContent).toContain("源代码");
    expect(container.querySelector("pre")?.textContent).toBe("return readiness;");
  });

  it("does not invent resource-specific panels for an unsupported payload", () => {
    act(() => root.render(
      <WorkflowLineageResourceDetails i18n={createI18n("en-US")} node={node("source", { arbitrary: "value" })} />
    ));

    expect(container.querySelector("[data-testid='workflow-lineage-resource-details']")).toBeNull();
    expect(container.textContent).toBe("");
  });
});

function node(kind: WorkflowLineageNode["kind"], payload: unknown): WorkflowLineageNode {
  return {
    id: `${kind}-node`,
    kind,
    label: `${kind} node`,
    subtitle: "",
    status: "ready",
    x: 0,
    y: 0,
    icon: "cube",
    branchState: "live",
    payload,
    provenance: { sourceContract: `${kind}.registry`, confidence: "declared", diagnostics: [] }
  };
}
