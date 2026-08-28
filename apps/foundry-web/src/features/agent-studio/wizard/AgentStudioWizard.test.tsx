// @vitest-environment happy-dom

import { act } from "react";
import type { HTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { AgentStudioWizard } from "./AgentStudioWizard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  function Button(props: HTMLAttributes<HTMLButtonElement> & {
    disabled?: boolean;
    icon?: string;
    intent?: string;
    text?: ReactNode;
  }) {
    const { icon: _icon, intent: _intent, text, children, ...buttonProps } = props;
    return <button {...buttonProps}>{text ?? children}</button>;
  }
  function Icon({ icon }: { icon: string }) {
    return <span>{icon}</span>;
  }
  function Tag({ children }: { children: ReactNode }) {
    return <span>{children}</span>;
  }
  return { Button, Icon, Tag };
});

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("AgentStudioWizard", () => {
  it("labels the type step advance action as continue", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioWizard
            activeStep="agentType"
            agentDescription="Answers support questions."
            agentName="Customer Support Agent"
            projectName="AIP Agents"
            selectedAgentType="standard"
            onAgentDescriptionChange={() => undefined}
            onAgentNameChange={() => undefined}
            onBackHome={() => undefined}
            onFinishCreate={() => undefined}
            onSelectAgentType={() => undefined}
            onStepChange={() => undefined}
          />
        </I18nProvider>
      );
    });

    const buttonLabels = Array.from(container.querySelectorAll("button")).map((button) => button.textContent);
    expect(buttonLabels).toContain("Continue");
    expect(buttonLabels).not.toContain("Create chatbot");
  });

  it("labels the final wizard action as create agent", () => {
    const finishCreate = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioWizard
            activeStep="nameLocation"
            agentDescription="Answers support questions."
            agentName="Customer Support Agent"
            projectName="AIP Agents"
            selectedAgentType="standard"
            onAgentDescriptionChange={() => undefined}
            onAgentNameChange={() => undefined}
            onBackHome={() => undefined}
            onFinishCreate={finishCreate}
            onSelectAgentType={() => undefined}
            onStepChange={() => undefined}
          />
        </I18nProvider>
      );
    });

    const buttonLabels = Array.from(container.querySelectorAll("button")).map((button) => button.textContent);
    expect(buttonLabels).toContain("Create chatbot");
    expect(buttonLabels).not.toContain("Continue");

    const createButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Create chatbot");
    act(() => createButton?.click());
    expect(finishCreate).toHaveBeenCalledTimes(1);
  });

  it("renders a neutral default draft name for new agents", () => {
    const i18n = createI18n("zh-CN");
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={i18n}>
          <AgentStudioWizard
            activeStep="nameLocation"
            agentDescription={i18n.t("agentStudio.defaultAgentDescription")}
            agentName={i18n.t("agentStudio.defaultEditorAgentName")}
            projectName="Official Demo"
            selectedAgentType="standard"
            onAgentDescriptionChange={() => undefined}
            onAgentNameChange={() => undefined}
            onBackHome={() => undefined}
            onFinishCreate={() => undefined}
            onSelectAgentType={() => undefined}
            onStepChange={() => undefined}
          />
        </I18nProvider>
      );
    });

    expect(container.textContent).toContain("未命名 AIP 对话机器人");
    expect(container.textContent).not.toContain("可记忆对话机器人");
  });

  it("does not auto-preview project documentation as Assist bindings", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioWizard
            activeStep="nameLocation"
            agentDescription="Answers support questions."
            agentName="Customer Support Agent"
            projectName="AIP Agents"
            selectedAgentType="assist"
            onAgentDescriptionChange={() => undefined}
            onAgentNameChange={() => undefined}
            onBackHome={() => undefined}
            onFinishCreate={() => undefined}
            onSelectAgentType={() => undefined}
            onStepChange={() => undefined}
          />
        </I18nProvider>
      );
    });

    expect(container.textContent).not.toContain("These project documents will be attached to the agent when it is created.");
    expect(container.textContent).not.toContain("Acme Co. Support Guidelines");
    expect(container.textContent).not.toContain("Bound source");
  });
});
