// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { CodeCreateFlowShell } from "./CodeCreateFlowShell";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) =>
      React.createElement("button", { onClick, type: "button" }, children)
  };
});

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("CodeCreateFlowShell", () => {
  it("renders the repository creation stages and marks progress", () => {
    const i18n = createI18n("zh-CN");
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    mountedRoots.push({ container, root });

    act(() => {
      root.render(
        <CodeCreateFlowShell activeStep="language" i18n={i18n} onClose={() => undefined}>
          <section data-testid="stage">language content</section>
        </CodeCreateFlowShell>
      );
    });

    const steps = Array.from(container.querySelectorAll<HTMLLIElement>(".code-create-flow-progress li"));
    expect(steps).toHaveLength(4);
    expect(steps[0]?.className).toBe("is-complete");
    expect(steps[1]?.className).toBe("is-active");
    expect(steps[1]?.getAttribute("aria-current")).toBe("step");
    expect(steps[2]?.className).toBe("");
    expect(container.textContent).toContain(i18n.t("code.home.newRepository"));
    expect(container.textContent).toContain(i18n.t("code.home.nameAndLocation"));
    expect(container.querySelector("[data-testid=stage]")?.textContent).toBe("language content");
  });
});
