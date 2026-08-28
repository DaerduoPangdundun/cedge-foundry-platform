import { expect, test, type APIRequestContext } from "@playwright/test";
import {
  cleanupFoundryProjectArtifacts,
  configureFoundryTest,
  foundryMutationHeaders,
  openFoundrySection
} from "./foundry-helpers";

type CreatedCodeRepository = {
  repoId: string;
  name: string;
  projectContext?: {
    projectId: string;
    name: string;
    portfolio: string;
    location: string;
    pathSegments: string[];
  };
};

configureFoundryTest();

test("Code repository lifecycle keeps brand, lazy workspace navigation, and governed deletion intact", async ({ page, request }) => {
  test.setTimeout(210_000);
  const pageErrors: string[] = [];
  const externalMonacoRequests: string[] = [];
  const stamp = Date.now();
  const projectName = `Code Smoke Project ${stamp}`;
  const repositoryName = `code-smoke-${stamp}`;
  const featureBranch = `feature/code-smoke-${stamp}`;
  const disposableBranch = `feature/delete-me-${stamp}`;
  const tagName = `smoke-${stamp}`;
  const editMarker = `code-smoke-edit-${stamp}`;
  const commitMessage = `Verify Code lifecycle ${stamp}`;
  let createdRepository: CreatedCodeRepository | null = null;
  let projectId = "";
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("request", (request) => {
    const url = request.url();
    if (/monaco-editor/iu.test(url) && /^https?:\/\/(cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com)\//iu.test(url)) {
      externalMonacoRequests.push(url);
    }
  });

  await page.addInitScript(() => {
    window.localStorage.setItem("platform-foundry-locale", "en-US");
  });

  try {
    const projectHeaders = await foundryMutationHeaders(request);
    const projectResponse = await request.post("/api/projects", {
      data: {
        name: projectName,
        description: "Created by the Code repository lifecycle smoke test."
      },
      headers: projectHeaders
    });
    if (!projectResponse.ok()) {
      throw new Error(`Project creation failed (${projectResponse.status()}): ${await projectResponse.text()}`);
    }
    const projectResult = await projectResponse.json() as { project: { projectId: string } };
    projectId = projectResult.project.projectId;

    await openFoundrySection(page, "code", { projectId });
    await expect(page.locator(".code-developer-home")).toBeVisible();
    await expect(page.getByRole("button", { name: "CedgeCo. Foundry", exact: true })).toHaveCount(1);

    const newRepositoryButton = page.getByRole("button", { name: "New repository", exact: true });
    await expect(newRepositoryButton).toBeEnabled();
    await newRepositoryButton.click();
    await expect(page.locator(".code-developer-create-flow")).toBeVisible();
    await expect(page.locator(".code-create-flow-progress")).toBeVisible();

    await page.getByRole("button", { name: /Pipelines/ }).click();
    await page.getByRole("button", { name: "python", exact: true }).click();
    const pythonPipelineTemplate = page.locator(".code-create-example-strip").getByRole("button", { name: /Python pipeline/ });
    await expect(pythonPipelineTemplate).toBeVisible();
    await pythonPipelineTemplate.click();
    await page.getByLabel("Repository name").fill(repositoryName);
    await page.getByLabel("Open with Code Repositories", { exact: true }).check();

    const createResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "POST"
      && new URL(response.url()).pathname === "/api/code/repos"
    ));
    await page.getByRole("button", { name: "Initialize repository", exact: true }).click();
    const createResponse = await createResponsePromise;
    expect(createResponse.ok()).toBeTruthy();
    const createResult = await createResponse.json() as { repo: CreatedCodeRepository };
    createdRepository = createResult.repo;
    expect(createdRepository.name).toBe(repositoryName);

    await expect(page.locator(".code-ide")).toBeVisible();
    await expect(page.locator(".code-workspace-tabs")).toHaveCount(1);

    const templateDialog = page.locator(".code-template-dialog");
    await expect(templateDialog).toBeVisible();
    await templateDialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(templateDialog).toBeHidden();

    await page.locator(".code-workspace-tabs").getByRole("button", { name: "Branches", exact: true }).click();
    await page.getByRole("button", { name: "New branch", exact: true }).click();
    await page.getByLabel("New branch name", { exact: true }).fill(featureBranch);
    const createBranchResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "POST"
      && new URL(response.url()).pathname === `/api/code/repos/${encodeURIComponent(createdRepository!.repoId)}/branches`
    ));
    await page.getByRole("button", { name: "Create and checkout", exact: true }).click();
    const createBranchResponse = await createBranchResponsePromise;
    expect(createBranchResponse.ok()).toBeTruthy();
    await expect(page.locator(".code-data-table").getByRole("cell", { name: featureBranch, exact: true })).toBeVisible();
    await expect(page.locator(".code-notice")).toContainText(`Created and checked out ${featureBranch}.`);

    await page.getByRole("button", { name: "New branch", exact: true }).click();
    await page.getByLabel("New branch name", { exact: true }).fill(disposableBranch);
    const createDisposableResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "POST"
      && new URL(response.url()).pathname === `/api/code/repos/${encodeURIComponent(createdRepository!.repoId)}/branches`
    ));
    await page.getByRole("button", { name: "Create only", exact: true }).click();
    expect((await createDisposableResponsePromise).ok()).toBeTruthy();
    const disposableRow = page.locator(".code-data-table tbody tr").filter({
      has: page.getByRole("cell", { name: disposableBranch, exact: true })
    });
    await disposableRow.getByRole("button", { name: `Delete branch ${disposableBranch}`, exact: true }).click();
    const deleteBranchDialog = page.getByRole("alertdialog");
    await expect(deleteBranchDialog).toContainText(disposableBranch);
    const deleteBranchResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "DELETE"
      && new URL(response.url()).pathname === `/api/code/repos/${encodeURIComponent(createdRepository!.repoId)}/branches`
    ));
    await deleteBranchDialog.getByRole("button", { name: "Delete branch", exact: true }).click();
    const deleteBranchResponse = await deleteBranchResponsePromise;
    if (!deleteBranchResponse.ok()) {
      throw new Error(`Branch deletion failed (${deleteBranchResponse.status()}): ${await deleteBranchResponse.text()}`);
    }
    await expect(page.locator(".code-data-table").getByRole("cell", { name: disposableBranch, exact: true })).toHaveCount(0);

    await page.locator(".code-workspace-tabs").getByRole("button", { name: "Code", exact: true }).click();

    const editorInput = page.getByRole("textbox", { name: "Editor content", exact: true });
    await expect(editorInput).toHaveClass(/native-edit-context/, { timeout: 15_000 });
    const monacoEditor = page.locator(".code-monaco-editor .monaco-editor");
    await expect(monacoEditor).toBeVisible();
    await expect(page.locator(".code-editor-fallback")).toHaveCount(0);
    await editorInput.evaluate((element) => (element as HTMLElement).focus());
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText(`# ${editMarker}`);
    const editorToolbar = page.locator(".code-editor-toolbar");
    await expect(editorToolbar).toContainText("unsaved");

    const saveResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "PUT"
      && new URL(response.url()).pathname === `/api/code/repos/${encodeURIComponent(createdRepository!.repoId)}/file`
    ));
    await editorToolbar.getByRole("button", { name: "Save", exact: true }).click();
    const saveResponse = await saveResponsePromise;
    expect(saveResponse.ok()).toBeTruthy();
    const saveResult = await saveResponse.json() as { file: { content: string; path: string } };
    expect(saveResult.file.content).toContain(editMarker);
    await expect(editorToolbar).toContainText("changed");

    await page.getByRole("button", { name: "Commit", exact: true }).first().click();
    const sourceControlPanel = page.locator(".code-source-control-panel");
    await expect(sourceControlPanel).toBeVisible();
    await sourceControlPanel.getByLabel("Commit message", { exact: true }).fill(commitMessage);
    const commitResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "POST"
      && new URL(response.url()).pathname === `/api/code/repos/${encodeURIComponent(createdRepository!.repoId)}/commits`
    ));
    await sourceControlPanel.getByRole("button", { name: "Commit", exact: true }).click();
    const commitResponse = await commitResponsePromise;
    expect(commitResponse.ok()).toBeTruthy();
    const commitResult = await commitResponse.json() as { commit: { message: string; shortHash: string } };
    expect(commitResult.commit.message).toBe(commitMessage);
    await expect(sourceControlPanel).toContainText("clean");
    await expect(editorToolbar).toContainText("synced");

    const checksResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "POST"
      && new URL(response.url()).pathname === `/api/code/repos/${encodeURIComponent(createdRepository!.repoId)}/checks`
    ));
    await page.getByRole("button", { name: "Test", exact: true }).click();
    const checksResponse = await checksResponsePromise;
    expect(checksResponse.ok()).toBeTruthy();
    const checksResult = await checksResponse.json() as { checks: Array<{ status: string }> };
    expect(checksResult.checks.length).toBeGreaterThan(0);
    expect(checksResult.checks.every((check) => check.status === "passing")).toBeTruthy();
    const checksDock = page.locator(".code-checks-runner-dock");
    await expect(checksDock).toHaveClass(/complete/);
    await expect(checksDock).toContainText(`${checksResult.checks.length}/${checksResult.checks.length} checks passing.`);

    const buildResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "POST"
      && new URL(response.url()).pathname === `/api/code/repos/${encodeURIComponent(createdRepository!.repoId)}/builds`
    ));
    await page.getByRole("banner").getByRole("button", { name: "Build", exact: true }).click();
    const buildResponse = await buildResponsePromise;
    expect(buildResponse.ok()).toBeTruthy();
    const buildResult = await buildResponse.json() as { build: { status: string } };
    expect(buildResult.build.status).toBe("succeeded");

    const proposalResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "POST"
      && new URL(response.url()).pathname === `/api/code/repos/${encodeURIComponent(createdRepository!.repoId)}/proposals`
    ));
    await page.locator(".code-workspace-tabs").getByRole("button", { name: "Branches", exact: true }).click();
    const featureBranchRow = page.locator(".code-data-table tbody tr").filter({
      has: page.getByRole("cell", { name: featureBranch, exact: true })
    });
    await expect(featureBranchRow).toContainText("Passing");
    await expect(featureBranchRow.getByLabel("Target branch", { exact: true })).toHaveValue("master");
    await page.getByRole("button", { name: "New tag", exact: true }).click();
    await page.getByLabel("Tag name", { exact: true }).fill(tagName);
    const tagResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "POST"
      && new URL(response.url()).pathname === `/api/code/repos/${encodeURIComponent(createdRepository!.repoId)}/tags`
    ));
    await page.getByRole("button", { name: "Create tag", exact: true }).click();
    expect((await tagResponsePromise).ok()).toBeTruthy();
    const tagRow = page.locator(".code-tags-section tbody tr").filter({ hasText: tagName });
    await expect(tagRow).toContainText(featureBranch);
    const deleteTagResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "DELETE"
      && new URL(response.url()).pathname === `/api/code/repos/${encodeURIComponent(createdRepository!.repoId)}/tags`
    ));
    await tagRow.getByLabel(`Delete tag ${tagName}`, { exact: true }).click();
    expect((await deleteTagResponsePromise).ok()).toBeTruthy();
    await expect(tagRow).toHaveCount(0);
    await featureBranchRow.getByRole("button", { name: "Propose changes", exact: true }).click();
    const proposalResponse = await proposalResponsePromise;
    expect(proposalResponse.ok()).toBeTruthy();
    const proposalResult = await proposalResponse.json() as {
      proposal: { proposalId: string; status: string; branch: string; targetBranch: string };
    };
    expect(proposalResult.proposal.proposalId).toBeTruthy();
    expect(proposalResult.proposal.branch).toBe(featureBranch);
    expect(proposalResult.proposal.targetBranch).toBe("master");
    await expect(page.locator(".code-workspace-tabs").getByRole("button", { name: "Pull requests", exact: true })).toHaveClass(/active/);
    await expect(page.locator(".code-pull-request-card")).toContainText(proposalResult.proposal.proposalId.slice(0, 8));
    const proposalsResponse = await request.get(
      `/api/code/repos/${encodeURIComponent(createdRepository.repoId)}/proposals?projectId=${encodeURIComponent(projectId)}&projectName=${encodeURIComponent(projectName)}`
    );
    expect(proposalsResponse.ok()).toBeTruthy();
    const proposalsResult = await proposalsResponse.json() as { proposals: Array<{ proposalId: string }> };
    expect(proposalsResult.proposals.some((item) => item.proposalId === proposalResult.proposal.proposalId)).toBeTruthy();

    const pullRequestSearch = page.getByLabel("Search pull requests", { exact: true });
    await pullRequestSearch.fill(proposalResult.proposal.proposalId.slice(0, 8));
    await expect(page.locator(".code-pull-request-card")).toHaveCount(1);
    await pullRequestSearch.fill("no-such-pull-request");
    await expect(page.locator(".code-pull-request-card")).toHaveCount(0);
    await expect(page.getByText("No matching pull requests", { exact: true })).toBeVisible();
    await pullRequestSearch.fill("");

    const comparisonResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "GET"
      && new URL(response.url()).pathname
        === `/api/code/repos/${encodeURIComponent(createdRepository!.repoId)}/branches/compare`
    ));
    await page.locator(".code-pull-request-card").click();
    expect((await comparisonResponsePromise).ok()).toBeTruthy();
    await expect(page.locator(".code-pull-request-detail")).toBeVisible();
    await expect(page.locator(".code-pull-request-diff-row.addition").last()).toBeVisible();

    const inlineLineButton = page.locator(
      ".code-pull-request-diff-row.addition .code-pull-request-diff-line-number"
    ).last();
    await inlineLineButton.click();
    const inlineCommentText = `Review inline change ${stamp}`;
    const inlineCommentInput = page.getByLabel(/Inline comment on new line/);
    await inlineCommentInput.fill(inlineCommentText);
    const inlineCommentResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "POST"
      && new URL(response.url()).pathname
        === `/api/code/repos/${encodeURIComponent(createdRepository!.repoId)}/proposals/${encodeURIComponent(proposalResult.proposal.proposalId)}/comments`
    ));
    await page.locator(".code-pull-request-inline-compose").getByRole("button", { name: "Comment", exact: true }).click();
    const inlineCommentResponse = await inlineCommentResponsePromise;
    expect(inlineCommentResponse.ok()).toBeTruthy();
    const inlineCommentResult = await inlineCommentResponse.json() as {
      proposal: {
        comments: Array<{ body: string; path?: string; line?: number; side?: string }>;
      };
    };
    const savedInlineComment = inlineCommentResult.proposal.comments.find(
      (comment) => comment.body === inlineCommentText
    );
    expect(savedInlineComment?.path).toBeTruthy();
    expect(savedInlineComment?.line).toBeGreaterThan(0);
    expect(savedInlineComment?.side).toBe("new");
    await expect(page.locator(".code-pull-request-inline-comment")).toContainText(inlineCommentText);

    await expect(page.locator(".code-pull-request-merge__blocked")).toContainText(
      "At least one approving review is required."
    );
    const reviewResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "POST"
      && new URL(response.url()).pathname
        === `/api/code/repos/${encodeURIComponent(createdRepository!.repoId)}/proposals/${encodeURIComponent(proposalResult.proposal.proposalId)}/reviews`
    ));
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    expect((await reviewResponsePromise).ok()).toBeTruthy();
    await expect(page.locator(".code-pull-request-merge__ready")).toContainText(
      "All merge requirements have passed."
    );

    await page.locator(".code-statusbar").getByRole("button", { name: "Problems", exact: true }).click();
    await expect(page.locator(".code-workspace-tabs").getByRole("button", { name: "Checks", exact: true })).toHaveClass(/active/);
    await expect(page.locator(".code-check-detail")).toBeVisible();
    await page.locator(".code-workspace-tabs").getByRole("button", { name: "Code", exact: true }).click();
    await page.locator(".code-statusbar").getByRole("button", { name: "File Changes", exact: true }).click();
    await expect(page.locator(".code-source-control-panel")).toBeVisible();

    await page.keyboard.press("F1");
    const commandPalette = page.getByRole("dialog", { name: "Command palette", exact: true });
    await expect(commandPalette).toBeVisible();
    await commandPalette.getByPlaceholder("Type a command", { exact: true }).fill("Settings");
    await commandPalette.getByRole("option", { name: "Settings", exact: true }).click();
    await expect(page.locator(".code-workspace-tabs").getByRole("button", { name: "Settings", exact: true })).toHaveClass(/active/);
    const updatedDescription = `Updated by Code smoke ${stamp}`;
    await page.getByLabel("Description", { exact: true }).fill(updatedDescription);
    const featureFallbackSettings = page.locator(".code-settings-fallback-branch").filter({
      has: page.locator("strong").filter({ hasText: featureBranch })
    });
    await expect(featureFallbackSettings).toContainText("Automatic");
    await featureFallbackSettings.getByRole("checkbox", { name: "master", exact: true }).uncheck({ force: true });
    const requiredReviewers = page.locator(".code-settings-required-reviewers").filter({
      has: page.getByText("Required reviewers", { exact: true })
    }).first();
    const requiredReviewerSelect = requiredReviewers.getByLabel("Required reviewer for master", { exact: true });
    await expect(requiredReviewerSelect).toBeEnabled();
    const selectedReviewerToken = await requiredReviewerSelect.inputValue();
    expect(selectedReviewerToken).toMatch(/^user:/);
    await requiredReviewers.getByRole("button", { name: "Add reviewer", exact: true }).click();
    const selectedReviewerId = selectedReviewerToken.slice("user:".length);

    const advancedPolicy = page.locator(".code-advanced-approval-policy").filter({
      has: page.getByText("Advanced approval policy", { exact: true })
    }).first();
    await advancedPolicy.getByRole("button", { name: "Configure advanced approval policy", exact: true }).click();
    const advancedRule = advancedPolicy.locator(".code-advanced-approval-policy__rules article").first();
    await advancedRule.getByLabel(/Advanced approval file conditions/).fill(
      `^${saveResult.file.path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`
    );
    await advancedRule.getByRole("button", { name: "Add reviewer", exact: true }).click();
    await advancedPolicy.getByRole("tab", { name: "View YAML", exact: true }).click();
    const policyYaml = advancedPolicy.getByLabel("Advanced approval policy YAML for master", { exact: true });
    await policyYaml.fill((await policyYaml.inputValue()).replace(
      "name: Approval rule",
      "name: Browser verified policy"
    ));
    await advancedPolicy.getByRole("button", { name: "Apply YAML", exact: true }).click();
    await expect(advancedPolicy).not.toContainText("Invalid advanced approval policy YAML");
    await expect(page.getByText(
      "Only allow stable versions to be tagged from protected branches",
      { exact: true }
    )).toHaveCount(0);
    const updateRepositoryResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "PATCH"
      && new URL(response.url()).pathname === `/api/code/repos/${encodeURIComponent(createdRepository!.repoId)}`
    ));
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    const updateRepositoryResponse = await updateRepositoryResponsePromise;
    expect(updateRepositoryResponse.ok()).toBeTruthy();
    const updateRepositoryResult = await updateRepositoryResponse.json() as {
      repo: {
        description?: string;
        settings?: {
          fallbackBranches?: Array<{ branch: string; fallbackBranches: string[] }>;
          protectedBranches?: Array<{
            branch: string;
            requiredReviewers?: Array<{ principalId: string; principalType: string }>;
            advancedApprovalPolicy?: {
              operator: string;
              rules: Array<{
                name: string;
                filePathRegexes?: string[];
                requiredReviewers: Array<{ principalId: string; principalType: string }>;
              }>;
            };
          }>;
        };
      };
    };
    expect(updateRepositoryResult.repo.description).toBe(updatedDescription);
    expect(updateRepositoryResult.repo.settings?.fallbackBranches).toContainEqual({
      branch: featureBranch,
      fallbackBranches: []
    });
    const masterProtection = updateRepositoryResult.repo.settings?.protectedBranches?.find(
      (rule) => rule.branch === "master"
    );
    expect(masterProtection?.requiredReviewers).toContainEqual({
      principalId: selectedReviewerId,
      principalType: "user"
    });
    expect(masterProtection?.advancedApprovalPolicy?.rules[0]?.requiredReviewers).toContainEqual({
      principalId: selectedReviewerId,
      principalType: "user"
    });
    expect(masterProtection?.advancedApprovalPolicy?.rules[0]?.name).toBe("Browser verified policy");
    await expect(featureFallbackSettings).toContainText("Custom");

    await page.locator(".code-workspace-tabs").getByRole("button", { name: "Pull requests", exact: true }).click();
    await page.locator(".code-pull-request-card").first().click();
    await expect(page.locator(".code-pull-request-review-requirements")).toContainText("Approved");
    await expect(page.locator(".code-pull-request-merge__ready")).toContainText(
      "All merge requirements have passed."
    );

    await page.getByRole("button", { name: "Repository activity", exact: true }).click();
    await expect(page.locator(".code-ide")).toHaveCount(0);
    await expect(page.locator(".code-tab-page")).toBeVisible();
    await expect(page.locator(".code-repository-settings")).toBeVisible();
    await expect(page.locator(".code-commit-list")).toContainText(commitMessage);
    await expect(page.locator(".code-working-tree-summary")).toContainText(proposalResult.proposal.proposalId.slice(0, 8));

    await page.locator(".code-repository-settings").getByRole("button", { name: "Delete repository", exact: true }).click();
    const deleteDialog = page.getByRole("alertdialog", { name: "Delete repository", exact: true });
    await expect(deleteDialog).toBeVisible();
    await deleteDialog.getByLabel("Repository name confirmation", { exact: true }).fill(repositoryName);

    const deleteResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "DELETE"
      && new URL(response.url()).pathname === `/api/code/repos/${encodeURIComponent(createdRepository!.repoId)}`
    ));
    await deleteDialog.getByRole("button", { name: "Delete repository", exact: true }).click();
    const deleteResponse = await deleteResponsePromise;
    expect(deleteResponse.ok()).toBeTruthy();
    createdRepository = null;

    await expect(page.locator(".code-developer-home")).toBeVisible();
    await expect(page.locator(".code-home-recents")).not.toContainText(repositoryName);
    await expect(page.getByRole("button", { name: "CedgeCo. Foundry", exact: true })).toHaveCount(1);
    expect(pageErrors).toEqual([]);
    expect(externalMonacoRequests).toEqual([]);
  } finally {
    if (createdRepository) {
      await deleteRepositoryBestEffort(page.context().request, createdRepository);
    }
    if (projectId) await cleanupFoundryProjectArtifacts([projectId, projectName]);
  }
});

async function deleteRepositoryBestEffort(request: APIRequestContext, repository: CreatedCodeRepository): Promise<void> {
  try {
    const headers = await foundryMutationHeaders(request);
    await request.delete(`/api/code/repos/${encodeURIComponent(repository.repoId)}`, {
      data: { projectContext: repository.projectContext },
      headers
    });
  } catch {
    // Preserve the original lifecycle failure while still attempting cleanup.
  }
}
