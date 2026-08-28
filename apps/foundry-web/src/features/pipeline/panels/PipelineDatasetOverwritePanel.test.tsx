// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import { PipelineDatasetOverwritePanel } from "./PipelineDatasetOverwritePanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const loadCandidatesMock = vi.hoisted(() => vi.fn(
  (_projectId: string, _signal?: AbortSignal) => new Promise<never>(() => undefined)
));

vi.mock("../clients/pipelineDatasetTargetClient", () => ({
  loadPipelineOverwriteDatasetCandidates: loadCandidatesMock
}));

const roots: Array<{ unmount: () => void }> = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  loadCandidatesMock.mockClear();
  document.body.replaceChildren();
});

describe("PipelineDatasetOverwritePanel", () => {
  it("aborts candidate pagination when the chooser closes", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => {
      root.render(<PipelineDatasetOverwritePanel
        i18n={{ t: (key: string) => key } as I18nApi}
        onChange={vi.fn()}
        projectId="project-one"
        settings={{}}
      />);
    });

    const openButton = container.querySelector("button");
    if (!openButton) throw new Error("Expected overwrite chooser button");
    act(() => openButton.click());

    const signal = loadCandidatesMock.mock.calls[0]?.[1] as AbortSignal | undefined;
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal?.aborted).toBe(false);

    const closeButton = document.body.querySelector(".bp6-dialog-close-button") as HTMLButtonElement | null;
    if (!closeButton) throw new Error("Expected dialog close button");
    act(() => closeButton.click());

    expect(signal?.aborted).toBe(true);
  });
});
