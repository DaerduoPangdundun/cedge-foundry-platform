// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { createCodeTag } from "../../clients/version-control/codeBranchClient";
import { CodeBranchesPage } from "./CodeBranchesPage";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Alert: ({
      cancelButtonText,
      children,
      confirmButtonText,
      isOpen,
      onCancel,
      onConfirm
    }: {
      cancelButtonText?: string;
      children?: ReactNode;
      confirmButtonText?: string;
      isOpen?: boolean;
      onCancel?: () => void;
      onConfirm?: () => void;
    }) => isOpen
      ? React.createElement("div", { role: "alertdialog" },
        children,
        React.createElement("button", { onClick: onCancel, type: "button" }, cancelButtonText),
        React.createElement("button", { onClick: onConfirm, type: "button" }, confirmButtonText))
      : null,
    Button: ({ children, ...props }: {
      children?: ReactNode;
      disabled?: boolean;
      onClick?: () => void;
      "aria-label"?: string;
      title?: string;
    }) => React.createElement("button", {
      "aria-label": props["aria-label"],
      disabled: props.disabled,
      onClick: props.onClick,
      title: props.title,
      type: "button"
    }, children),
    HTMLTable: ({ children }: { children?: ReactNode }) => React.createElement("table", null, children),
    Icon: ({ icon }: { icon: string }) => React.createElement("span", { "data-icon": icon }),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", null, children)
  };
});

vi.mock("../../clients/version-control/codeBranchClient", () => ({
  loadCodeTags: vi.fn(async () => ({ repoId: "branch-test", tags: [] })),
  createCodeTag: vi.fn(async () => ({ repoId: "branch-test", tags: [] })),
  deleteCodeTag: vi.fn()
}));

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("CodeBranchesPage branch governance", () => {
  it("confirms sandbox deletion and disables deletion for protected and current branches", async () => {
    const i18n = createI18n("en-US");
    const onDeleteBranch = vi.fn(async () => true);
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    mountedRoots.push({ container, root });

    act(() => {
      root.render(
        <CodeBranchesPage
          branchCompareBase="master"
          branchCompareHead="feature/disposable"
          branchComparison={null}
          branches={[
            {
              name: "master",
              current: true,
              protected: true,
              ahead: 0,
              behind: 0,
              description: "Default branch"
            },
            {
              name: "feature/disposable",
              current: false,
              protected: false,
              ahead: 1,
              behind: 0,
              description: "Sandbox branch"
            }
          ]}
          checks={[]}
          comparingBranch={false}
          creatingBranch={false}
          currentBranch={{
            name: "master",
            current: true,
            protected: true,
            ahead: 0,
            behind: 0,
            description: "Default branch"
          }}
          defaultPortfolio="Foundry"
          deletingBranch=""
          i18n={i18n}
          mergeMessage=""
          mergingBranch={false}
          newBranchName=""
          proposals={[]}
          projectContext={null}
          repo={{
            repoId: "branch-test",
            name: "Branch Test",
            branch: "master",
            root: "",
            managed: true,
            provider: "postgres",
            status: "active",
            languages: ["typescript"],
            updatedAt: "2026-07-28T00:00:00.000Z",
            capabilities: [],
            settings: {
              defaultBranch: "master",
              mergeModes: ["squash"],
              protectedBranches: [{
                branch: "master",
                requireSuccessfulChecks: true,
                requireApproval: true,
                requireNoRejections: true
              }]
            }
          }}
          repoId="branch-test"
          workingTreeDirty={false}
          onBranchCompareBaseChange={() => undefined}
          onBranchCompareHeadChange={() => undefined}
          onCompareBranches={() => undefined}
          onCreateBranch={async () => true}
          onCreatePullRequest={async () => true}
          onDeleteBranch={onDeleteBranch}
          onDiffPathChange={() => undefined}
          onMergeBranch={() => undefined}
          onMergeMessageChange={() => undefined}
          onNewBranchNameChange={() => undefined}
          onOpenPullRequest={() => undefined}
          onRefresh={() => undefined}
          onSelect={() => undefined}
          onViewCode={() => undefined}
        />
      );
    });

    const protectedDelete = container.querySelector<HTMLButtonElement>(
      `[aria-label="${i18n.t("code.branches.deleteBranch", { branch: "master" })}"]`
    );
    const sandboxDelete = container.querySelector<HTMLButtonElement>(
      `[aria-label="${i18n.t("code.branches.deleteBranch", { branch: "feature/disposable" })}"]`
    );
    expect(protectedDelete?.disabled).toBe(true);
    expect(sandboxDelete?.disabled).toBe(false);

    act(() => sandboxDelete?.click());
    const dialog = container.querySelector<HTMLElement>('[role="alertdialog"]');
    expect(dialog?.textContent).toContain("feature/disposable");

    const confirm = Array.from(dialog?.querySelectorAll<HTMLButtonElement>("button") ?? [])
      .find((button) => button.textContent === i18n.t("code.branches.confirmDelete"));
    await act(async () => {
      confirm?.click();
      await Promise.resolve();
    });

    expect(onDeleteBranch).toHaveBeenCalledWith("feature/disposable");

    let newTag: HTMLButtonElement | undefined;
    await vi.waitFor(() => {
      newTag = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .find((button) => button.textContent === i18n.t("code.tags.newTag"));
      expect(newTag).toBeDefined();
    });
    act(() => newTag?.click());
    let tagName: HTMLInputElement | null = null;
    await vi.waitFor(() => {
      tagName = container.querySelector<HTMLInputElement>(".code-tags-section input");
      expect(tagName).not.toBeNull();
    });
    act(() => {
      if (!tagName) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(tagName, "1.0.0");
      tagName.dispatchEvent(new Event("input", { bubbles: true }));
      tagName.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const createTag = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent === i18n.t("code.tags.create"));
    await act(async () => {
      createTag?.click();
      await Promise.resolve();
    });
    await vi.waitFor(() => {
      expect(vi.mocked(createCodeTag)).toHaveBeenCalledWith(
        "branch-test",
        { defaultPortfolio: "Foundry", projectContext: null },
        { name: "1.0.0", sourceBranch: "master", commitHash: undefined }
      );
    });
  });
});
