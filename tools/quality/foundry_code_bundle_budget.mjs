export const codeBundleBudgetDefinitions = [
  { kind: "js", prefix: "CodeRepositories-", env: "FOUNDRY_WEB_MAX_CODE_REPOSITORIES_JS_CHUNK_KB", fallbackKb: 86 },
  { kind: "css", prefix: "CodeRepositories-", env: "FOUNDRY_WEB_MAX_CODE_REPOSITORIES_CSS_CHUNK_KB", fallbackKb: 24 },
  { kind: "js", prefix: "CodeDeveloperHome-", env: "FOUNDRY_WEB_MAX_CODE_DEVELOPER_HOME_JS_CHUNK_KB", fallbackKb: 20 },
  { kind: "js", prefix: "CodeRepositoryDialogs-", env: "FOUNDRY_WEB_MAX_CODE_REPOSITORY_DIALOGS_JS_CHUNK_KB", fallbackKb: 10 },
  { kind: "js", prefix: "CodeRepositoryWorkspaceView-", env: "FOUNDRY_WEB_MAX_CODE_REPOSITORY_WORKSPACE_JS_CHUNK_KB", fallbackKb: 24 },
  { kind: "css", prefix: "CodeRepositoryWorkspaceView-", env: "FOUNDRY_WEB_MAX_CODE_REPOSITORY_WORKSPACE_CSS_CHUNK_KB", fallbackKb: 46 },
  { kind: "js", prefix: "CodeRepositoryWorkspaceModeContent-", env: "FOUNDRY_WEB_MAX_CODE_REPOSITORY_MODE_CONTENT_JS_CHUNK_KB", fallbackKb: 7 },
  { kind: "js", prefix: "CodeRepositoryIdeView-", env: "FOUNDRY_WEB_MAX_CODE_IDE_JS_CHUNK_KB", fallbackKb: 24 },
  { kind: "js", prefix: "CodeEditorWorkspace-", env: "FOUNDRY_WEB_MAX_CODE_EDITOR_WORKSPACE_JS_CHUNK_KB", fallbackKb: 15 },
  { kind: "js", prefix: "CodeBranchesPage-", env: "FOUNDRY_WEB_MAX_CODE_BRANCHES_JS_CHUNK_KB", fallbackKb: 10 },
  { kind: "js", prefix: "CodePullRequestsPage-", env: "FOUNDRY_WEB_MAX_CODE_PULL_REQUESTS_JS_CHUNK_KB", fallbackKb: 6 },
  { kind: "js", prefix: "CodeChecksPage-", env: "FOUNDRY_WEB_MAX_CODE_CHECKS_JS_CHUNK_KB", fallbackKb: 3 },
  { kind: "js", prefix: "CodeSettingsPage-", env: "FOUNDRY_WEB_MAX_CODE_SETTINGS_JS_CHUNK_KB", fallbackKb: 14 },
  { kind: "js", prefix: "CodeLineagePage-", env: "FOUNDRY_WEB_MAX_CODE_LINEAGE_JS_CHUNK_KB", fallbackKb: 5 },
  { kind: "js", prefix: "CodeRepositoryActivityPage-", env: "FOUNDRY_WEB_MAX_CODE_REPOSITORY_ACTIVITY_JS_CHUNK_KB", fallbackKb: 10 }
];

export function resolveCodeBundleBudgets(env = process.env) {
  return codeBundleBudgetDefinitions.map((definition) => ({
    ...definition,
    limitKb: positiveNumber(env[definition.env], definition.fallbackKb)
  }));
}

export function codeBundleBudgetForChunk(chunk, budgets) {
  return budgets.find((budget) => chunk.kind === budget.kind && chunk.name.startsWith(budget.prefix));
}

export function findMissingCodeBundleChunks(chunks, budgets) {
  return budgets.filter((budget) => !chunks.some(
    (chunk) => chunk.kind === budget.kind && chunk.name.startsWith(budget.prefix)
  ));
}

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
