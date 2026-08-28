// @vitest-environment happy-dom

import { act } from "react";
import type { HTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { AgentPublishSettingsDialog, AgentPublishSuccessDialog } from "./AgentPublishDialogs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  function Button(props: HTMLAttributes<HTMLButtonElement> & {
    icon?: string;
    intent?: string;
    loading?: boolean;
    minimal?: boolean;
    small?: boolean;
  }) {
    const { icon: _icon, intent: _intent, loading: _loading, minimal: _minimal, small: _small, ...buttonProps } = props;
    return <button {...buttonProps} />;
  }
  function Icon({ icon }: { icon: string }) {
    return <span>{icon}</span>;
  }
  function InputGroup(props: InputHTMLAttributes<HTMLInputElement>) {
    return <input {...props} />;
  }
  function Switch(props: InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
    const { label, ...inputProps } = props;
    return <label><input type="checkbox" {...inputProps} />{label}</label>;
  }
  return { Button, Icon, InputGroup, Switch };
});

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  vi.restoreAllMocks();
});

describe("AgentPublishDialogs", () => {
  it("keeps bound knowledge sources when function publish settings change", () => {
    const onChange = vi.fn();
    const container = render(
      <AgentPublishSettingsDialog
        activeAgent={null}
        agentDescription="Answers support questions."
        agentName="Support Agent"
        savingAgent={false}
        settings={{
          function: {
            enabled: true,
            ontologyId: "project-a",
            functionName: "Support Agent Function",
            apiName: "supportAgent",
            description: "Answers support questions."
          },
          knowledgeSources: [notepadSource(), datasetSource()]
        }}
        onChange={onChange}
        onClose={() => undefined}
        onPublish={() => undefined}
        onSave={() => undefined}
      />
    );

    expect(container.textContent).toContain("Documentation sources");
    expect(container.textContent).toContain("2 documentation source(s) will stay bound after publishing.");
    expect(container.textContent).toContain("Notepad Acme Co. Support Guidelines");
    expect(container.textContent).toContain("Acme Co. Support Guidelines");
    expect(container.textContent).toContain("Dataset Equipment Dataset");
    expect(container.textContent).toContain("Equipment Dataset");

    const apiNameInput = Array.from(container.querySelectorAll("input"))
      .find((input) => input.value === "supportAgent");
    expect(apiNameInput).toBeTruthy();

    act(() => {
      setInputValue(apiNameInput, "supportAgentV2");
      apiNameInput?.dispatchEvent(new Event("input", { bubbles: true }));
      apiNameInput?.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      knowledgeSources: [notepadSource(), datasetSource()]
    }));
  });

  it("summarizes bound knowledge sources after publish succeeds", () => {
    const container = render(
      <AgentPublishSuccessDialog
        state={{
          agentName: "Support Agent",
          version: 2,
          knowledgeSources: [notepadSource(), datasetSource()]
        }}
        onClose={() => undefined}
      />
    );

    expect(container.textContent).toContain("Published with documentation");
    expect(container.textContent).toContain("Notepad Acme Co. Support Guidelines");
    expect(container.textContent).toContain("Acme Co. Support Guidelines");
    expect(container.textContent).toContain("Dataset Equipment Dataset");
    expect(container.textContent).toContain("Equipment Dataset");
    expect(container.textContent).not.toContain("Refunds require supervisor approval.");
    expect(container.textContent).not.toContain("Dataset body should not be shown.");
  });

  it("opens and copies the Agent Lite link after publish succeeds", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    const liteUrl = "/foundry/?section=agentStudio&agentView=run&agentId=agent-1&projectId=project-a&resourceId=agent-resource&resourceType=runtime-agent";
    const shareableLiteUrl = new URL(liteUrl, window.location.origin).href;
    const container = render(
      <AgentPublishSuccessDialog
        state={{
          agentName: "Support Agent",
          version: 2,
          liteUrl
        }}
        onClose={() => undefined}
      />
    );
    const liteButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Open Lite");
    const copyButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Copy Lite link");

    expect(liteButton).toBeTruthy();
    expect(copyButton).toBeTruthy();
    act(() => liteButton?.click());
    act(() => copyButton?.click());

    expect(openSpy).toHaveBeenCalledWith(
      liteUrl,
      "_blank",
      "noopener,noreferrer"
    );
    expect(writeText).toHaveBeenCalledWith(shareableLiteUrl);
  });
});

function render(element: ReactNode): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });
  act(() => {
    root.render(<I18nProvider value={createI18n("en-US")}>{element}</I18nProvider>);
  });
  return container;
}

function notepadSource() {
  return {
    sourceType: "notepad" as const,
    sourceId: "notepad:project-a:doc-1",
    title: "Acme Co. Support Guidelines",
    projectId: "project-a",
    resourceId: "doc-1",
    resourceType: "runtime-notepad",
    content: "Refunds require supervisor approval."
  };
}

function datasetSource() {
  return {
    sourceType: "dataset" as const,
    sourceId: "dataset:project-a:equipment",
    title: "Equipment Dataset",
    projectId: "project-a",
    resourceId: "equipment",
    resourceType: "upload-files",
    content: "Dataset body should not be shown."
  };
}

function setInputValue(input: HTMLInputElement | undefined, value: string): void {
  if (!input) return;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
}
