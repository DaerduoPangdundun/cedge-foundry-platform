// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../i18n";
import { I18nProvider } from "../../i18n/context";
import type { FoundryData } from "../../shared/types";
import { RuntimeAssistDrawer } from "./RuntimeAssistDrawer";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const apiPostMock = vi.hoisted(() => vi.fn());

vi.mock("../../shared/api", () => ({
  apiPost: apiPostMock
}));

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({
      children,
      loading: _loading,
      minimal: _minimal,
      ...props
    }: React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean; minimal?: boolean }) =>
      React.createElement("button", props, children),
    Icon: ({ icon }: { icon: string }) => React.createElement("span", { "data-icon": icon }),
    Intent: {
      DANGER: "danger",
      NONE: "none",
      PRIMARY: "primary",
      SUCCESS: "success",
      WARNING: "warning"
    },
    Spinner: () => React.createElement("span", null, "Loading"),
    Tag: ({ children }: { children?: React.ReactNode }) => React.createElement("span", null, children)
  };
});

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  apiPostMock.mockReset();
  window.history.replaceState(null, "", "/");
});

describe("RuntimeAssistDrawer", () => {
  it("submits an opening request so lazy mounting does not drop assist questions", async () => {
    apiPostMock.mockResolvedValue({
      answer: "Use the current pipeline diagnostics.",
      riskLevel: "low",
      intent: "explain",
      llmUsed: false,
      toolCalls: [],
      nextActions: []
    });
    window.history.replaceState(null, "", "/foundry/?section=pipeline&projectId=demo-project");

    renderDrawer({
      request: {
        id: "request-1",
        question: "Explain the pipeline risk"
      }
    });
    await flushEffects();

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/ask?projectId=demo-project",
      expect.objectContaining({
        question: expect.stringContaining("Explain the pipeline risk"),
        useLlm: true
      })
    );
  });
});

function renderDrawer({ request }: {
  request: { id: string; question: string };
}): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ container, root });
  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <RuntimeAssistDrawer
          data={{} as FoundryData}
          open
          railExpanded={false}
          request={request}
          section="pipeline"
          selection={null}
          status="ready"
          onClose={() => undefined}
        />
      </I18nProvider>
    );
  });
  return container;
}

async function flushEffects(): Promise<void> {
  for (let index = 0; index < 5; index += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}
