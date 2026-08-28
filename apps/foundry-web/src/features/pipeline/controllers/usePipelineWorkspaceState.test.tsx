// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { pipelineWorkspaceDefaultViewState } from "../workspace/pipelineWorkspaceViewModel";
import {
  usePipelineWorkspaceState,
  type PipelineWorkspaceStateController
} from "./usePipelineWorkspaceState";

let container: HTMLDivElement;
let root: Root | null = null;
let controller: PipelineWorkspaceStateController | null = null;

function Probe() {
  controller = usePipelineWorkspaceState(pipelineWorkspaceDefaultViewState({
    viewport: { x: 0, y: 0, zoom: 1 }
  }));
  return null;
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(<Probe />));
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container.remove();
  root = null;
  controller = null;
});

describe("usePipelineWorkspaceState", () => {
  it("advances the edit revision when custom functions change", () => {
    expect(controller?.getWorkspaceEditRevision()).toBe(0);

    act(() => controller?.setCustomFunctions([{
      id: "join-vessel-labels",
      kind: "expression",
      name: "Join vessel labels",
      arguments: [{ id: "value", name: "value", valueType: "String" }],
      definition: {
        language: "calculation",
        source: "value",
        expression: { kind: "input", path: "value" }
      }
    }]));

    expect(controller?.getWorkspaceEditRevision()).toBe(1);
  });
});
