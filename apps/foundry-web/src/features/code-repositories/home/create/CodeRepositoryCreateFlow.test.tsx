// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import type { FoundryCodeRepositoryTemplate } from "../../../../shared/types";
import { CodeRepositoryCreateFlow } from "./CodeRepositoryCreateFlow";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({ children, disabled, icon, onClick }: {
      children?: ReactNode;
      disabled?: boolean;
      icon?: string;
      onClick?: () => void;
    }) => React.createElement("button", { "data-icon": icon, disabled, onClick, type: "button" }, children),
    Callout: ({ children }: { children?: ReactNode }) => React.createElement("div", { role: "status" }, children),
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

describe("CodeRepositoryCreateFlow", () => {
  it("advances through the non-submitting repository flow and preserves the selected target", async () => {
    const i18n = createI18n("zh-CN");
    const template: FoundryCodeRepositoryTemplate = {
      templateId: "pipeline-template",
      kind: "pipeline",
      name: "Pipeline template",
      description: "Build Python transforms",
      defaultName: "new-pipeline",
      languages: ["Python", "SQL"],
      capabilities: ["data transform"],
      tags: ["pipeline"],
      starterFiles: ["src/main.py"]
    };
    const onCreateRepository = vi.fn(async () => true);
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    mountedRoots.push({ container, root });

    act(() => {
      root.render(
        <CodeRepositoryCreateFlow
          creatingRepository={false}
          i18n={i18n}
          notice={i18n.t("code.home.createdRepository", { name: "new-pipeline" })}
          projectContext={null}
          repositoryTemplates={[template]}
          onClose={() => undefined}
          onCreateRepository={onCreateRepository}
        />
      );
    });

    const pipelineCard = Array.from(container.querySelectorAll<HTMLButtonElement>(".code-home-card"))
      .find((button) => button.textContent?.includes(i18n.t("code.home.pipelines.title")));
    act(() => pipelineCard?.click());
    expect(activeStep(container)?.textContent).toContain(i18n.t("code.home.chooseLanguage"));
    expect(container.querySelector(".code-create-flow-progress li.is-complete")?.textContent)
      .toContain(i18n.t("code.home.whatBuilding"));

    const pythonButton = Array.from(container.querySelectorAll<HTMLButtonElement>(".code-create-language-grid button"))
      .find((button) => button.textContent === "Python");
    act(() => pythonButton?.click());
    expect(activeStep(container)?.textContent).toContain(i18n.t("code.home.orCuratedExample"));

    const templateButton = container.querySelector<HTMLButtonElement>(".code-create-example-strip button");
    act(() => templateButton?.click());
    expect(activeStep(container)?.textContent).toContain(i18n.t("code.home.nameAndLocation"));
    expect(container.querySelector<HTMLInputElement>(".code-create-field input")?.value).toBe("new-pipeline");

    const vscodeTarget = container.querySelector<HTMLInputElement>('input[value="vscode"]')
      ?? Array.from(container.querySelectorAll<HTMLInputElement>('input[name="code-create-open-target"]'))
        .find((input) => input.nextSibling?.textContent?.includes("VS Code"));
    act(() => vscodeTarget?.click());

    const initializeButton = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent === i18n.t("code.home.initializeRepository"));
    await act(async () => {
      initializeButton?.click();
    });

    expect(onCreateRepository).toHaveBeenCalledTimes(1);
    expect(onCreateRepository).toHaveBeenCalledWith(
      expect.objectContaining({ id: "pipelines" }),
      template,
      "new-pipeline",
      "vscode"
    );
    expect(container.querySelector('[role="status"]')?.textContent)
      .toContain(i18n.t("code.home.createdRepository", { name: "new-pipeline" }));
    expect(initializeButton?.disabled).toBe(true);
  });
});

function activeStep(container: HTMLElement): HTMLLIElement | null {
  return container.querySelector<HTMLLIElement>('.code-create-flow-progress li[aria-current="step"]');
}
