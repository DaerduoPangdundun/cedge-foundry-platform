// @vitest-environment happy-dom

import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { I18nApi } from "../../../i18n/core";
import { I18nProvider } from "../../../i18n/context";
import { CodeStatusBar } from "./CodeStatusBar";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Icon: ({ icon }: { icon: string }) => React.createElement("span", { "data-icon": icon }),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", { "data-tag": "true" }, children)
  };
});

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("CodeStatusBar i18n", () => {
  it("renders Japanese status labels from the shared dictionary", () => {
    const i18n = createI18n("ja-JP");
    const container = renderStatusBar(i18n);
    const text = container.textContent ?? "";

    expect(text).toContain(i18n.t("code.status.problems"));
    expect(text).toContain(i18n.t("code.status.fileChanges"));
    expect(text).toContain(i18n.t("code.status.checksPassed"));
    expect(text).toContain(i18n.t("code.status.filesSaved"));
    expect(text).not.toContain("Problems");
    expect(text).not.toContain("File Changes");
    expect(text).not.toContain("Checks passed");
    expect(text).not.toContain("Files saved");
  });
});

function renderStatusBar(i18n: I18nApi): HTMLDivElement {
  const container = document.createElement("div");
  const root = createRoot(container);
  document.body.append(container);
  mountedRoots.push({ container, root });

  act(() => {
    root.render(
      <I18nProvider value={i18n}>
        <CodeStatusBar
          dirtyOpenTabCount={0}
          failedChecks={0}
          warningChecks={0}
          onBuild={() => undefined}
          onOpenChecks={() => undefined}
          onOpenDebugger={() => undefined}
          onOpenExplorer={() => undefined}
          onOpenFileChanges={() => undefined}
          onPreview={() => undefined}
          onRunTests={() => undefined}
        />
      </I18nProvider>
    );
  });

  return container;
}
