// @vitest-environment happy-dom

import { act } from "react";
import type { HTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { EditorOverviewPanel } from "./EditorOverviewPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  function Button(props: HTMLAttributes<HTMLButtonElement> & { minimal?: boolean; small?: boolean; icon?: string }) {
    const { minimal: _minimal, small: _small, icon: _icon, ...buttonProps } = props;
    return <button {...buttonProps} />;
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

describe("EditorOverviewPanel", () => {
  it("renders the platform actor fallback through Japanese i18n", () => {
    const i18n = createI18n("ja-JP");
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={i18n}>
          <EditorOverviewPanel
            activeAgent={null}
            actorDisplayNames={new Map()}
            agentDescription=""
            agentName={i18n.t("agentStudio.defaultAgentName")}
            selectedAgentTitle={i18n.t("agentStudio.type.standard.title")}
            onAgentDescriptionChange={() => undefined}
            onAgentNameChange={() => undefined}
            onCollapsePanel={() => undefined}
          />
        </I18nProvider>
      );
    });

    expect(container.textContent).toContain(i18n.t("agentStudio.platformActor"));
    expect(container.textContent).not.toContain("Platform");
  });
});
