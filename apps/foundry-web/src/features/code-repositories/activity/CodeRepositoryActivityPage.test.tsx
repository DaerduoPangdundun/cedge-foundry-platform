// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { CodeRepositoryActivityPage } from "./CodeRepositoryActivityPage";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({ children, disabled, onClick }: {
      children?: ReactNode;
      disabled?: boolean;
      onClick?: () => void;
    }) => React.createElement("button", { disabled, onClick, type: "button" }, children),
    HTMLSelect: ({ children }: { children?: ReactNode }) => React.createElement("select", null, children),
    HTMLTable: ({ children }: { children?: ReactNode }) => React.createElement("table", null, children),
    Icon: ({ icon }: { icon: string }) => React.createElement("span", { "data-icon": icon }),
    NonIdealState: ({ description, title }: { description?: ReactNode; title?: ReactNode }) =>
      React.createElement("div", null, title, description),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", { "data-tag": "true" }, children),
    TextArea: () => React.createElement("textarea")
  };
});

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("CodeRepositoryActivityPage repository lifecycle", () => {
  it("requires the exact repository name before deleting", async () => {
    const i18n = createI18n("zh-CN");
    const onDeleteRepository = vi.fn(async () => true);
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    mountedRoots.push({ container, root });

    act(() => {
      root.render(
        <CodeRepositoryActivityPage
          allChangeFilesSelected={false}
          changeFilePaths={[]}
          changes={null}
          commits={[]}
          commitDisabled
          commitMessage=""
          committing={false}
          commitTargetPaths={[]}
          deletingRepository={false}
          diff={null}
          diffPath={null}
          dirtyBufferPaths={[]}
          filteredBuilds={[]}
          i18n={i18n}
          lineage={null}
          outputDatasets={[]}
          preview={null}
          proposal={null}
          repoId="codex-round3-repo"
          repoName="Codex Round 3 Repository"
          selectedChangeCount={0}
          selectedCommitPaths={[]}
          onCommit={() => undefined}
          onCommitMessageChange={() => undefined}
          onDeleteRepository={onDeleteRepository}
          onOpenFile={() => undefined}
          onPreview={() => undefined}
          onSelect={() => undefined}
          onSelectAllCommitPaths={() => undefined}
          onSelectChangeFile={() => undefined}
          onShowAllDiff={() => undefined}
          onToggleCommitPath={() => undefined}
        />
      );
    });

    const openDeleteButton = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent === i18n.t("code.settings.deleteRepository"));
    act(() => openDeleteButton?.click());

    const dialog = container.querySelector<HTMLElement>('[role="alertdialog"]');
    const confirmDeleteButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>("button") ?? [])
      .find((button) => button.textContent === i18n.t("code.settings.deleteRepository"));
    expect(confirmDeleteButton?.disabled).toBe(true);

    const confirmation = dialog?.querySelector<HTMLInputElement>("input");
    act(() => {
      if (!confirmation) return;
      const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      valueSetter?.call(confirmation, "Codex Round 3 Repository");
      confirmation.dispatchEvent(new Event("input", { bubbles: true }));
      confirmation.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const enabledDeleteButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>("button") ?? [])
      .find((button) => button.textContent === i18n.t("code.settings.deleteRepository"));
    expect(enabledDeleteButton?.disabled).toBe(false);

    await act(async () => {
      enabledDeleteButton?.click();
      await Promise.resolve();
    });

    expect(onDeleteRepository).toHaveBeenCalledTimes(1);
  });
});
