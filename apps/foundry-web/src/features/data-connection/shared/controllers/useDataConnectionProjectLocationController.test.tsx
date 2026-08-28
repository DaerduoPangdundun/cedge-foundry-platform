// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDataConnectionProjectLocationController } from "./useDataConnectionProjectLocationController";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const loadResourcesMock = vi.hoisted(() => vi.fn(
  (_projectId: string, _options: { resourceTypes: readonly string[]; signal?: AbortSignal }) =>
    new Promise<never>(() => undefined)
));

vi.mock("../services/dataConnectionClient", () => ({
  DATA_CONNECTION_PROJECT_LOCATION_RESOURCE_TYPES: ["folder", "code-repository", "data-pipeline"],
  loadDataConnectionProjectResources: loadResourcesMock
}));

const roots: Array<{ unmount: () => void }> = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  loadResourcesMock.mockClear();
  document.body.replaceChildren();
});

describe("useDataConnectionProjectLocationController", () => {
  it("aborts the resource traversal when the owner unmounts", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);

    function Harness() {
      useDataConnectionProjectLocationController({
        currentProjectId: "project-one",
        project: null
      });
      return null;
    }

    act(() => root.render(<Harness />));
    const options = loadResourcesMock.mock.calls[0]?.[1];
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(options?.signal?.aborted).toBe(false);

    act(() => root.unmount());
    roots.splice(roots.indexOf(root), 1);
    expect(options?.signal?.aborted).toBe(true);
  });
});
