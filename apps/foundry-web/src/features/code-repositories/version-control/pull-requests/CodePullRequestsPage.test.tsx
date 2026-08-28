// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import type { FoundryCodeBranch, FoundryCodeChangeSummary, FoundryCodeProposal } from "../../../../shared/types";
import { CodePullRequestsPage } from "./CodePullRequestsPage";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({ children, disabled, onClick }: { children?: ReactNode; disabled?: boolean; onClick?: () => void }) =>
      React.createElement("button", { disabled, onClick, type: "button" }, children),
    Callout: ({ children, title }: { children?: ReactNode; title?: ReactNode }) =>
      React.createElement("div", null, title, children),
    Icon: ({ icon }: { icon: string }) => React.createElement("span", { "data-icon": icon }),
    HTMLSelect: ({ children, ...props }: { children?: ReactNode }) => React.createElement("select", props, children),
    NonIdealState: ({ description, title }: { description?: ReactNode; title?: ReactNode }) =>
      React.createElement("div", null, title, description),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", { "data-tag": "true" }, children),
    TextArea: ({ fill: _fill, ...props }: Record<string, unknown>) => React.createElement("textarea", props)
  };
});

vi.mock("../../clients/version-control/codeBranchClient", () => ({
  compareCodeBranches: vi.fn(async () => ({
    comparison: {
      repoId: "repo-1",
      base: "main",
      head: "sandbox/review",
      generatedAt: "2026-07-28T00:00:00.000Z",
      ahead: 1,
      behind: 0,
      files: [{ path: "main.py", language: "python", status: "modified" }],
      commits: [],
      diff: "diff --foundry a/main.py b/main.py\n--- main/main.py\n+++ sandbox/review/main.py\n-old\n+new"
    }
  }))
}));

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("CodePullRequestsPage", () => {
  it("enables proposals only for a dirty sandbox branch and renders the resulting proposal", async () => {
    const i18n = createI18n("en-US");
    const onCreatePullRequest = vi.fn();
    const onComment = vi.fn(async () => true);
    const branch: FoundryCodeBranch = {
      name: "sandbox/review",
      current: true,
      protected: false,
      ahead: 1,
      behind: 0,
      description: "Review branch"
    };
    const changes: FoundryCodeChangeSummary = {
      repoId: "repo-1",
      branch: branch.name,
      dirty: true,
      generatedAt: "2026-07-28T00:00:00.000Z",
      files: [{ path: "main.py", language: "python", status: "modified" }],
      summary: { changedFiles: 1 }
    };
    const proposal: FoundryCodeProposal = {
      proposalId: "12345678-review",
      repoId: "repo-1",
      branch: branch.name,
      targetBranch: "main",
      title: "Review transform",
      description: "Validate the transform change.",
      status: "open",
      createdAt: "2026-07-28T00:00:00.000Z",
      createdBy: "reviewer",
      changeSummary: changes,
      checks: [],
      comments: [],
      reviews: []
    };
    const container = renderPage({ branch, changes, proposal, onCreatePullRequest, onComment });
    const createButton = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent === i18n.t("code.pullRequests.create"));

    expect(createButton?.disabled).toBe(false);
    expect(container.textContent).toContain("#12345678");
    expect(container.textContent).toContain("Review transform");

    act(() => createButton?.click());
    expect(onCreatePullRequest).toHaveBeenCalledTimes(1);

    const proposalButton = container.querySelector<HTMLButtonElement>(".code-pull-request-card");
    await act(async () => {
      proposalButton?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await vi.waitFor(() => expect(container.querySelector(".code-pull-request-detail")).not.toBeNull());
    expect(container.textContent).toContain("No comments yet.");
    const filesTab = Array.from(container.querySelectorAll<HTMLButtonElement>(".code-pull-request-detail__tabs button"))
      .find((button) => button.textContent?.includes("Files changed"));
    act(() => filesTab?.click());
    expect(container.textContent).toContain("Files changed (1)");
    expect(container.textContent).toContain("main.py");
    expect(container.textContent).toContain("Required reviewers");
    expect(container.textContent).toContain("user-reviewer");
    expect(container.textContent).toContain("Awaiting approval");

    await vi.waitFor(() => expect(container.querySelector<HTMLButtonElement>(
      'button[aria-label="Comment on main.py new line 1"]'
    )).not.toBeNull());
    const lineButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Comment on main.py new line 1"]'
    );
    act(() => lineButton?.click());
    await vi.waitFor(() => expect(container.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Inline comment on new line 1"]'
    )).not.toBeNull());
    const inlineComment = container.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Inline comment on new line 1"]'
    );
    await act(async () => {
      if (inlineComment) {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
          inlineComment,
          "Please rename this value."
        );
        inlineComment.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    await vi.waitFor(() => {
      const button = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .find((candidate) => candidate.textContent === "Comment" && !candidate.disabled);
      expect(button).toBeDefined();
    });
    const submitComment = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent === "Comment" && !button.disabled);
    await act(async () => {
      submitComment?.click();
      await Promise.resolve();
    });
    expect(onComment).toHaveBeenCalledWith(
      proposal.proposalId,
      "Please rename this value.",
      { path: "main.py", line: 1, side: "new" }
    );
  });
});

function renderPage({
  branch,
  changes,
  proposal,
  onCreatePullRequest,
  onComment
}: {
  branch: FoundryCodeBranch;
  changes: FoundryCodeChangeSummary;
  proposal: FoundryCodeProposal;
  onCreatePullRequest: () => void;
  onComment: (
    proposalId: string,
    body: string,
    location?: { path: string; line: number; side: "old" | "new" }
  ) => Promise<boolean>;
}) {
  const container = document.createElement("div");
  const root = createRoot(container);
  document.body.append(container);
  mountedRoots.push({ container, root });

  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <CodePullRequestsPage
          branches={[branch]}
          changes={changes}
          checks={[]}
          currentBranch={branch}
          defaultPortfolio="Foundry"
          proposals={[proposal]}
          projectContext={null}
          repoName="Repository"
          repoId="repo-1"
          repoSettings={{
            defaultBranch: "main",
            mergeModes: ["squash"],
            protectedBranches: [{
              branch: "main",
              requireSuccessfulChecks: false,
              requireApproval: false,
              requireNoRejections: false,
              requiredReviewers: [{
                principalId: "user-reviewer",
                principalType: "user"
              }]
            }]
          }}
          onComment={onComment}
          onCreatePullRequest={onCreatePullRequest}
          onSelect={() => undefined}
        />
      </I18nProvider>
    );
  });
  return container;
}
