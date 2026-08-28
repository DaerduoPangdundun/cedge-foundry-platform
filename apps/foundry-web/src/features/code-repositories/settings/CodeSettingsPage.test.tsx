// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { FoundryCodeBranch, FoundryCodeRepo } from "../../../shared/types";
import { CodeSettingsPage } from "./CodeSettingsPage";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const apiGetMock = vi.hoisted(() => vi.fn());

vi.mock("../../../shared/api", () => ({
  apiGet: apiGetMock
}));

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({ children, disabled, onClick }: { children?: ReactNode; disabled?: boolean; onClick?: () => void }) =>
      React.createElement("button", { disabled, onClick, type: "button" }, children),
    Callout: ({ children, title }: { children?: ReactNode; title?: ReactNode }) =>
      React.createElement("div", null, title, children),
    HTMLSelect: ({ children, fill: _fill, ...props }: { children?: ReactNode; fill?: boolean }) =>
      React.createElement("select", props, children),
    Switch: ({ checked, label, onChange }: { checked?: boolean; label?: ReactNode; onChange?: () => void }) =>
      React.createElement("label", null, React.createElement("input", { checked, onChange, type: "checkbox" }), label),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", null, children)
  };
});

vi.mock("./CodeRepositorySettingsSection", () => ({
  CodeRepositorySettingsSection: () => null
}));

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("CodeSettingsPage", () => {
  it("saves real repository name and description changes", async () => {
    apiGetMock.mockImplementation(async (path: string) => {
      if (path.startsWith("/api/projects/principals?")) {
        return {
          ok: true,
          kind: "platform_project_principals",
          generatedAt: "2026-07-28T00:00:00.000Z",
          total: 2,
          items: [{
            principalId: "user-admin",
            principalType: "user",
            displayName: "Admin User",
            status: "active"
          }, {
            principalId: "group-ops",
            principalType: "group",
            displayName: "Operations",
            status: "active"
          }], page: { limit: 100, nextCursor: null }
        };
      }
      return {
        ok: true,
        kind: "platform_project_members",
        generatedAt: "2026-07-28T00:00:00.000Z",
        total: 2,
        members: [{
          principalId: "user-admin",
          displayName: "Admin User",
          role: "owner",
          addedAt: "2026-07-28T00:00:00.000Z",
          addedBy: "user-admin"
        }, {
          principalId: "group-ops",
          displayName: "Operations",
          role: "member",
          addedAt: "2026-07-28T00:00:00.000Z",
          addedBy: "user-admin"
        }]
      };
    });
    const onUpdateRepository = vi.fn(async () => true);
    const container = document.createElement("div");
    const root = createRoot(container);
    const repo: FoundryCodeRepo = {
      repoId: "repo-1",
      name: "Original repository",
      description: "Original description",
      branch: "master",
      kind: "function",
      projectId: "project-one",
      root: "postgres://code/repo-1",
      managed: true,
      languages: ["python"],
      updatedAt: "2026-07-28T00:00:00.000Z",
      capabilities: []
    };
    const branches: FoundryCodeBranch[] = [{
      name: "master",
      current: true,
      protected: true,
      ahead: 0,
      behind: 0,
      description: "Default branch"
    }, {
      name: "feature/review",
      current: false,
      protected: false,
      ahead: 1,
      behind: 0,
      description: "Review branch"
    }];
    document.body.append(container);
    mountedRoots.push({ container, root });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <CodeSettingsPage
            branches={branches}
            currentUserGroups={[]}
            currentUserId="user-admin"
            currentBranch={branches[0]}
            deletingRepository={false}
            repo={repo}
            repoId={repo.repoId}
            onDeleteRepository={async () => true}
            onUpdateRepository={onUpdateRepository}
          />
        </I18nProvider>
      );
    });

    await vi.waitFor(() => {
      expect(container.querySelector<HTMLInputElement>('input[aria-label="Repository name"]')).not.toBeNull();
    });
    const nameInput = container.querySelector<HTMLInputElement>('input[aria-label="Repository name"]');
    const descriptionInput = container.querySelector<HTMLTextAreaElement>(".code-settings-field textarea");
    expect(nameInput?.value).toBe(repo.name);
    expect(descriptionInput?.value).toBe(repo.description);

    act(() => {
      if (nameInput) {
        const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        valueSetter?.call(nameInput, "Renamed repository");
        nameInput.dispatchEvent(new Event("input", { bubbles: true }));
        nameInput.dispatchEvent(new Event("change", { bubbles: true }));
      }
      if (descriptionInput) {
        const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
        valueSetter?.call(descriptionInput, "Updated description");
        descriptionInput.dispatchEvent(new Event("input", { bubbles: true }));
        descriptionInput.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    await vi.waitFor(() => {
      expect(container.querySelector<HTMLSelectElement>('select[aria-label="Required reviewer for master"]'))
        .not.toBeNull();
      expect(container.textContent).toContain("Admin User");
    });
    const reviewerSearch = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search required reviewers for master"]'
    );
    act(() => {
      if (reviewerSearch) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(reviewerSearch, "Admin");
        reviewerSearch.dispatchEvent(new Event("input", { bubbles: true }));
        reviewerSearch.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    await vi.waitFor(() => {
      expect(apiGetMock).toHaveBeenCalledWith(expect.stringContaining("search=Admin"));
    });
    const addReviewer = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent === "Add reviewer");
    act(() => addReviewer?.click());
    let configureAdvancedPolicy: HTMLButtonElement | undefined;
    await vi.waitFor(() => {
      configureAdvancedPolicy = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .find((button) => button.textContent === "Configure advanced approval policy");
      expect(configureAdvancedPolicy).toBeDefined();
    });
    act(() => configureAdvancedPolicy?.click());
    let advancedRule: HTMLElement | null = null;
    let addAdvancedReviewer: HTMLButtonElement | undefined;
    await vi.waitFor(() => {
      advancedRule = container.querySelector<HTMLElement>(".code-advanced-approval-policy__rules article");
      addAdvancedReviewer = Array.from(advancedRule?.querySelectorAll<HTMLButtonElement>("button") ?? [])
        .find((button) => button.textContent === "Add reviewer");
      expect(addAdvancedReviewer).toBeDefined();
    });
    act(() => addAdvancedReviewer?.click());
    const stableVersionLabel = Array.from(container.querySelectorAll<HTMLLabelElement>("label"))
      .find((label) => label.textContent?.includes(
        "Only allow stable versions to be tagged from protected branches"
      ));
    act(() => stableVersionLabel?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click());
    let viewYaml: HTMLButtonElement | undefined;
    await vi.waitFor(() => {
      viewYaml = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .find((button) => button.textContent === "View YAML");
      expect(viewYaml).toBeDefined();
    });
    act(() => viewYaml?.click());
    let yamlEditor: HTMLTextAreaElement | null = null;
    await vi.waitFor(() => {
      yamlEditor = container.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Advanced approval policy YAML for master"]'
      );
      expect(yamlEditor).not.toBeNull();
    });
    act(() => {
      if (yamlEditor) {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
          yamlEditor,
          yamlEditor.value.replace("name: Approval rule", "name: YAML policy rule")
        );
        yamlEditor.dispatchEvent(new Event("input", { bubbles: true }));
        yamlEditor.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    let applyYaml: HTMLButtonElement | undefined;
    await vi.waitFor(() => {
      applyYaml = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .find((button) => button.textContent === "Apply YAML");
      expect(applyYaml).toBeDefined();
    });
    act(() => applyYaml?.click());
    const featureFallbackRow = Array.from(container.querySelectorAll<HTMLElement>(".code-settings-fallback-branch"))
      .find((row) => row.querySelector("strong")?.textContent === "feature/review");
    const automaticMasterFallback = featureFallbackRow?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(automaticMasterFallback?.checked).toBe(true);
    act(() => automaticMasterFallback?.click());
    const saveButton = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent === "Save changes");
    await act(async () => saveButton?.click());

    expect(onUpdateRepository).toHaveBeenCalledWith(
      "Renamed repository",
      "Updated description",
      expect.objectContaining({
        defaultBranch: "master",
        fallbackBranches: [{ branch: "feature/review", fallbackBranches: [] }],
        restrictStableVersionTagsToProtectedBranches: true,
        protectedBranches: [
          expect.objectContaining({
            branch: "master",
            requiredReviewers: [{ principalId: "user-admin", principalType: "user" }],
            advancedApprovalPolicy: {
              operator: "ALL",
              rules: [expect.objectContaining({
                name: "YAML policy rule",
                operator: "ALL",
                requiredReviewers: [{ principalId: "user-admin", principalType: "user" }]
              })]
            }
          })
        ]
      })
    );
  });

  it("keeps personal editor preferences available while hiding owner-only administration", async () => {
    apiGetMock.mockImplementation(async (path: string) => path.startsWith("/api/projects/principals?")
      ? {
        ok: true,
        kind: "platform_project_principals",
        generatedAt: "2026-07-28T00:00:00.000Z",
        total: 1,
        items: [{
          principalId: "user-member",
          principalType: "user",
          displayName: "Repository Member",
          status: "active"
        }], page: { limit: 100, nextCursor: null }
      }
      : {
        ok: true,
        kind: "platform_project_members",
        generatedAt: "2026-07-28T00:00:00.000Z",
        total: 1,
        members: [{
          principalId: "user-member",
          displayName: "Repository Member",
          role: "member",
          addedAt: "2026-07-28T00:00:00.000Z",
          addedBy: "user-owner"
        }]
      });
    const container = document.createElement("div");
    const root = createRoot(container);
    const repo: FoundryCodeRepo = {
      repoId: "repo-readonly",
      name: "Governed repository",
      branch: "master",
      projectId: "project-one",
      root: "postgres://code/repo-readonly",
      managed: true,
      languages: ["python"],
      updatedAt: "2026-07-28T00:00:00.000Z",
      capabilities: []
    };
    const branches: FoundryCodeBranch[] = [{
      name: "master",
      current: true,
      protected: true,
      ahead: 0,
      behind: 0,
      description: "Default branch"
    }];
    document.body.append(container);
    mountedRoots.push({ container, root });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <CodeSettingsPage
            branches={branches}
            currentUserGroups={[]}
            currentUserId="user-member"
            currentBranch={branches[0]}
            deletingRepository={false}
            repo={repo}
            repoId={repo.repoId}
            onDeleteRepository={async () => true}
            onUpdateRepository={async () => true}
          />
        </I18nProvider>
      );
    });

    await vi.waitFor(() => expect(container.textContent).toContain("Repository administration is read-only"));
    expect(container.textContent).toContain("Editor preferences");
    expect(container.querySelector('input[aria-label="Editor font size"]')).not.toBeNull();
    expect(container.querySelector('input[aria-label="Repository name"]')).toBeNull();
    expect(container.textContent).not.toContain("Danger zone");
  });
});
