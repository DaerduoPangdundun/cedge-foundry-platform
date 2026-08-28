import assert from "node:assert/strict";
import test from "node:test";
import { checkFoundryPlatformFrontendContract } from "./frontend_contract_checks.mjs";

test("Monaco runtime rejects the eager package root and missing readiness boundary", () => {
  const runtimeErrors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/vendor/monaco-local-runtime.ts",
    'import * as monaco from "monaco-editor"; import "monaco-editor/language/html/html.worker?worker";',
    runtimeErrors
  );
  assert(runtimeErrors.some((error) => error.includes("package root")));
  assert(runtimeErrors.some((error) => error.includes("unused HTML worker")));
  assert(runtimeErrors.some((error) => error.includes("editor assistance")));

  const adapterErrors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/vendor/FoundryMonacoEditor.tsx",
    "export function FoundryMonacoEditor() { return null; }",
    adapterErrors
  );
  assert(adapterErrors.some((error) => error.includes("wait for local feature registration")));
});

test("checkFoundryPlatformFrontendContract rejects role-derived platform administrator authority", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    'const hasPlatformAdminAuthority = roles.has("platform-admin") || permissions.has("platform.admin");',
    errors
  );
  assert(errors.includes(
    "apps/foundry-web/src/app/App.tsx: App shell must not infer platform administrator authority from a role name"
  ));
});

test("checkFoundryPlatformFrontendContract rejects duplicate application home brands", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/files/home/FilesCatalogView.tsx",
    'import { ProductHomeBrand } from "../../../components/layout/ProductHomeBrand"; const crumb = <ProductHomeBrand />;',
    errors
  );

  assert(errors.includes(
    "apps/foundry-web/src/features/files/home/FilesCatalogView.tsx: application context chrome must not render a second product brand; keep CedgeCo. Foundry identity in ProductTopBar"
  ));
});

test("checkFoundryPlatformFrontendContract preserves Code creation step ownership", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/home/CodeDeveloperHome.tsx",
    'import { CodeDeveloperHomeDashboard } from "./CodeDeveloperHomeDashboard"; export function CodeDeveloperHome() {}',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/home/create/CodeRepositoryCreateFlow.tsx",
    "CodeCreateBuildingStep CodeCreateLanguageStep CodeCreateDetailsStep",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/home/create/CodeCreateFlowStages.tsx",
    'i18n.t("code.home.whatBuilding")',
    errors
  );

  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/home/CodeDeveloperHome.tsx: Code home must remain a composition boundary between the dashboard and repository creation flow (CodeRepositoryCreateFlow)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/home/create/CodeRepositoryCreateFlow.tsx: Code repository creation must preserve explicit step ownership (CodeCreateExampleStep)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/home/create/CodeCreateFlowStages.tsx: Code creation stages must expose the Developer Tools landing experience (code.home.searchPlaceholder)"
  ));
});

test("checkFoundryPlatformFrontendContract preserves Code creation-flow style ownership", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/styles/CodeRepositories.css",
    '@import "./home/CodeDeveloperHome.css";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspace.css",
    '@import "./CodeWorkspaceShell.css";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/home/CodeDeveloperHome.css",
    ".code-create-flow-progress { display: grid; } .code-home-repo-row { display: flex; }",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/home/create/CodeRepositoryCreateFlow.css",
    ".code-developer-create-flow {} .code-create-flow-progress {}",
    errors
  );

  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/styles/CodeRepositories.css: Code Home styles must retain their route-owned entry (./home/create/CodeRepositoryCreateFlow.css)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspace.css: Code workspace stylesheet must retain its owned presentation (CodeRepositoryPanels.css)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/home/CodeDeveloperHome.css: Code Developer Home styles must not reclaim creation-flow presentation (.code-create-flow-progress)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/home/CodeDeveloperHome.css: Code Developer Home styles must not restore retired dashboard list presentation (.code-home-repo-row)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/home/create/CodeRepositoryCreateFlow.css: Code creation-flow styles must retain their owned surface (.code-location-dialog)"
  ));
});

test("checkFoundryPlatformFrontendContract preserves governed Code repository deletion", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/clients/codeRepositoryClient.ts",
    "apiDelete deleteCodeRepository",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/controllers/home/useCodeRepositoryHomeActions.ts",
    'handleDeleteRepository setDeveloperHomeOpen(true)',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/activity/CodeRepositoryActivityPage.tsx",
    "CodeRepositorySettingsSection",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/settings/CodeRepositorySettingsSection.tsx",
    'role="alertdialog" code.settings.deleteConfirmLabel',
    errors
  );

  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/clients/codeRepositoryClient.ts: Code repository lifecycle must expose a typed delete service (FoundryCodeRepositoryDeleteResult)"
  ));
  assert(errors.includes(
    'apps/foundry-web/src/features/code-repositories/controllers/home/useCodeRepositoryHomeActions.ts: Code repository deletion must return the shell to a clean Developer Home state (setRepoId(\"\"))'
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/settings/CodeRepositorySettingsSection.tsx: Code repository deletion must retain explicit name confirmation (deleteConfirmValue === repoName)"
  ));
});

test("checkFoundryPlatformFrontendContract preserves the Code controller and view boundary", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/CodeRepositories.tsx",
    "CodeDeveloperHome useCodeRepositoryData(",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/controllers/core/useCodeRepositoriesController.ts",
    "useCodeRepositoriesControllerState state.controllerState useCodeRepositoryData( <CodeRepositoryIdeView",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/controllers/core/useCodeRepositoriesControllerState.ts",
    "useCodeRepositoryShellState useCodeEditorFileState useCodeRepositoryData useCodeRepositoryDerivedState useCodeFileSearch controllerState useCodeBuildActions(",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/controllers/core/useCodeRepositoriesControllerActions.ts",
    "useCodeRepositoriesFileControllerActions files.controllerFileActions controllerActions useCodeBuildActions(",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/controllers/files/useCodeRepositoriesFileControllerActions.ts",
    "useCodeFileOperationState useCodeFileCreateActions useCodeFileSaveActions useCodeFileMutationActions controllerFileActions useCodeCommitActions(",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/controllers/repository/useCodeRepositoriesRepositoryControllerActions.ts",
    "useCodeRepositoriesHomeControllerActions home.controllerHomeActions controllerRepositoryActions useCodeBuildActions(",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/controllers/home/useCodeRepositoriesHomeControllerActions.ts",
    "useCodeRepositoryHomeActions useCodeRepositoryNavigation files.fileOperationState startRepositoryCreate controllerHomeActions useCodeCommitActions(",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/controllers/delivery/useCodeRepositoriesDeliveryControllerActions.ts",
    "useCodeBranchActions useCodeBuildActions useCodeCommitActions useCodeDiffActions files.fileSaveActions.saveDirtyOpenFiles controllerDeliveryActions useCodeRepositoryNavigation(",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/app/CodeRepositoriesView.tsx",
    "CodeDeveloperHome developerHomeOpen LazyCodeRepositoryWorkspaceView useCodeRepositoryData(",
    errors
  );

  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/CodeRepositories.tsx: Code route entry must remain a controller/view composition boundary (useCodeRepositoriesController)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/CodeRepositories.tsx: Code route entry must not reclaim controller or view ownership (useCodeRepositoryData()"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/controllers/core/useCodeRepositoriesController.ts: Code controller must remain a thin state/action model composition boundary (useCodeRepositoriesControllerActions)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/controllers/core/useCodeRepositoriesController.ts: Code controller entry must not reclaim state, action, or rendered workspace ownership (useCodeRepositoryData()"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/controllers/core/useCodeRepositoriesControllerState.ts: Code controller state layer must not reclaim command-side orchestration (useCodeBuildActions()"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/controllers/core/useCodeRepositoriesControllerActions.ts: Code controller action entry must remain a thin file/repository command composition boundary (useCodeRepositoriesRepositoryControllerActions)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/controllers/core/useCodeRepositoriesControllerActions.ts: Code controller action entry must not reclaim domain command or state ownership (useCodeBuildActions()"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/controllers/files/useCodeRepositoriesFileControllerActions.ts: Code file command domain must not reclaim repository delivery ownership (useCodeCommitActions()"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/controllers/repository/useCodeRepositoriesRepositoryControllerActions.ts: Code repository command entry must remain a thin home/delivery composition boundary (useCodeRepositoriesDeliveryControllerActions)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/controllers/repository/useCodeRepositoriesRepositoryControllerActions.ts: Code repository command entry must not reclaim home, delivery, file, or state ownership (useCodeBuildActions()"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/controllers/home/useCodeRepositoriesHomeControllerActions.ts: Code repository home domain must not reclaim version delivery, file save, or state ownership (useCodeCommitActions()"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/controllers/delivery/useCodeRepositoriesDeliveryControllerActions.ts: Code delivery domain must not reclaim home navigation, file, or state ownership (useCodeRepositoryNavigation()"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/app/CodeRepositoriesView.tsx: Code view must consume the controller model instead of owning repository orchestration (useCodeRepositoryData()"
  ));
});

test("checkFoundryPlatformFrontendContract preserves deferred Code workspace interactions", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/app/CodeRepositoriesView.tsx",
    'CodeDeveloperHome developerHomeOpen LazyCodeRepositoryWorkspaceView lazy( import("../workspace/CodeRepositoryWorkspaceView") import { CodeRepositoryWorkspaceView } from "../workspace/CodeRepositoryWorkspaceView"',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceView.tsx",
    '<CodeRepositoryChrome CodeRepositoryWorkspaceChromeView CodeRepositoryWorkspaceDialogLayer CodeRepositoryCodeWorkspace LazyCodeRepositoryWorkspaceModeContent CodeStatusBar import("./CodeRepositoryWorkspaceModeContent") import "./CodeRepositoryWorkspace.css" import { CodeRepositoryWorkspaceModeContent } from "./CodeRepositoryWorkspaceModeContent"',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceChromeView.tsx",
    "CodeRepositoryChrome workingTreeDirty onModeChange",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceDialogLayer.tsx",
    "CodeRepositoryWorkspaceOverlays codeNewRepositoryTemplates fileOperationDialogsProps",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryCodeWorkspace.tsx",
    'LazyCodeRepositoryIdeView CodeWorkspaceLoadingFallback import("./CodeRepositoryIdeView") import { CodeRepositoryIdeView } from "./CodeRepositoryIdeView"',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceModeContent.tsx",
    "CodeRepositoryModeView branchesPageProps checksPageProps lineagePageProps",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryIdeView.tsx",
    'import { CodeEditorWorkspace } from "../ide/editor/CodeEditorWorkspace"',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryModeView.tsx",
    'import { CodeBranchesPage } from "../version-control/branches/CodeBranchesPage"',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryChrome.tsx",
    '<nav className="code-section-tabs"> codeTabs.map handlersRef.current.onModeChange',
    errors
  );

  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/app/CodeRepositoriesView.tsx: Code Home must not statically bundle the repository workspace (CodeRepositoryWorkspaceView)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceView.tsx: Code workspace root must not reclaim child presentation or IDE prop assembly (<CodeRepositoryChrome)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceView.tsx: Code workspace root must defer non-IDE mode prop assembly (CodeRepositoryWorkspaceModeContent)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceChromeView.tsx: Code workspace chrome adapter must retain repository navigation/action ownership (onRunChecks)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceDialogLayer.tsx: Code workspace dialog layer must retain template and file-operation overlay ownership (newRepositoryTransformWizardProps)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryCodeWorkspace.tsx: Code-mode workspace must not statically bundle the repository IDE (CodeRepositoryIdeView)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceModeContent.tsx: Code non-IDE workspace must retain interaction-page prop assembly (pullRequestsPageProps)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryIdeView.tsx: Code IDE must not statically bundle the Monaco editor workspace (CodeEditorWorkspace)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryModeView.tsx: Code interaction pages must not return to the shared static workspace chunk (CodeBranchesPage)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryChrome.tsx: Code repository tabs must not return to the constrained ProductTopBar context column (code-section-tabs)"
  ));
});

test("checkFoundryPlatformFrontendContract preserves Code checks and build delivery domains", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/controllers/delivery/useCodeBuildActions.ts",
    "useCodeChecksRunnerActions checks.checking || delivery.building checks.handleRunChecks useState(",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/controllers/delivery/useCodeChecksRunnerActions.ts",
    "runCodeChecks checksRunnerStatus checksRunnerPreview code.checksRunner.projectRequired buildCodePreviewDatasetPayload createCodeProposal(",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/controllers/delivery/useCodeBuildDeliveryActions.ts",
    "runCodeBuild loadCodePreview loadCodeFileLineage createCodeProposal handleBuild handleDataLineage runCodeChecks(",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/controllers/delivery/codeBuildActionTypes.ts",
    "setChanges setCommits setDiff setDiffPath",
    errors
  );

  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/controllers/delivery/useCodeBuildActions.ts: Code build action entry must remain a thin checks/delivery composition boundary (useCodeBuildDeliveryActions)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/controllers/delivery/useCodeBuildActions.ts: Code build action entry must not reclaim checks, delivery, or retired review-state ownership (useState()"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/controllers/delivery/useCodeChecksRunnerActions.ts: Code checks runner must not reclaim build delivery or retired review-state ownership (createCodeProposal()"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/controllers/delivery/useCodeBuildDeliveryActions.ts: Code build delivery domain must not reclaim checks-runner or retired review-state ownership (runCodeChecks()"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/controllers/delivery/codeBuildActionTypes.ts: Code build action contract must not restore setters used only by the retired review-state refresh (setChanges)"
  ));
});

test("checkFoundryPlatformFrontendContract preserves project-scoped Code service requests", () => {
  const errors = [];
  for (const file of [
    "apps/foundry-web/src/features/code-repositories/clients/delivery/codeBuildClient.ts",
    "apps/foundry-web/src/features/code-repositories/clients/debugger/codeDebugClient.ts",
    "apps/foundry-web/src/features/code-repositories/clients/integrations/codeDataConnectionClient.ts",
    "apps/foundry-web/src/features/code-repositories/clients/version-control/codeBranchClient.ts",
    "apps/foundry-web/src/features/code-repositories/clients/version-control/codeCommitClient.ts",
    "apps/foundry-web/src/features/code-repositories/clients/version-control/codeProposalClient.ts",
    "apps/foundry-web/src/features/code-repositories/clients/codeFileClient.ts",
    "apps/foundry-web/src/features/code-repositories/clients/codeRepositoryClient.ts"
  ]) {
    checkFoundryPlatformFrontendContract(file, "", errors);
  }

  for (const file of [
    "apps/foundry-web/src/features/code-repositories/clients/delivery/codeBuildClient.ts",
    "apps/foundry-web/src/features/code-repositories/clients/debugger/codeDebugClient.ts",
    "apps/foundry-web/src/features/code-repositories/clients/integrations/codeDataConnectionClient.ts",
    "apps/foundry-web/src/features/code-repositories/clients/version-control/codeBranchClient.ts",
    "apps/foundry-web/src/features/code-repositories/clients/version-control/codeCommitClient.ts",
    "apps/foundry-web/src/features/code-repositories/clients/version-control/codeProposalClient.ts",
    "apps/foundry-web/src/features/code-repositories/clients/codeFileClient.ts",
    "apps/foundry-web/src/features/code-repositories/clients/codeRepositoryClient.ts"
  ]) {
    assert(errors.includes(`${file}: Code client requests must preserve active project scope (CodeProjectQueryContext)`));
    assert(errors.includes(`${file}: Code client requests must preserve active project scope (withProjectQuery)`));
  }
});

test("checkFoundryPlatformFrontendContract preserves the Code Repositories product architecture", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/LoosePanel.tsx",
    "export function LoosePanel() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/hooks/useLooseHook.ts",
    "export function useLooseHook() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/controllers/core/codeRepositoriesControllerModel.ts",
    "workspace: { ide: selectControllerFields modes: selectControllerFields",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/domain/codeTypes.ts",
    'export type CodePrimaryMode = "code" | "branches" | "checks" | "settings";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/code-repositories/settings/CodeSettingsPage.tsx",
    'import { apiGet } from "../../../shared/api";',
    errors
  );

  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/LoosePanel.tsx: Code Repositories implementation must live in a product domain, not the feature root"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/hooks/useLooseHook.ts: Code Repositories must not restore generic technical buckets"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/controllers/core/codeRepositoriesControllerModel.ts: Code controller boundary must not flatten IDE panels or repository pages (ide: selectControllerFields)"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/domain/codeTypes.ts: Code primary navigation must match the five official repository surfaces"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/features/code-repositories/settings/CodeSettingsPage.tsx: Code settings UI must delegate HTTP requests to a settings client (apiGet)"
  ));
});

test("checkFoundryPlatformFrontendContract rejects eager full-locale imports", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/i18n/loader.ts",
    'import { zhCN } from "./locales/zh-CN"; export const messages = zhCN;',
    errors
  );
  assert(errors.includes(
    "apps/foundry-web/src/i18n/loader.ts: full locale dictionaries must remain on-demand chunks per locale"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/i18n/loader.ts: full locale dictionaries must not return to the eager bootstrap graph"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/i18n/loader.ts: locale loading must retain resolved caching and concurrent request deduplication"
  ));
});

test("checkFoundryPlatformFrontendContract requires Blueprint loader setup before rendering", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/main.tsx",
    'import "./styles/vendor/blueprint-foundry.scss"; import { createRoot } from "react-dom/client"; createRoot(rootElement).render(null);',
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/main.tsx: the Foundry Blueprint icon loader must be configured before the React root renders"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects the full Blueprint CSS catalog at bootstrap", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/main.tsx",
    [
      'import "@blueprintjs/core/lib/css/blueprint.css";',
      'import { configureFoundryBlueprintIcons } from "./vendor/blueprint-icons-runtime";',
      "configureFoundryBlueprintIcons();",
      "createRoot(rootElement).render(null);"
    ].join("\n"),
    errors
  );
  assert(errors.includes(
    "apps/foundry-web/src/main.tsx: Foundry must load its explicit Blueprint component style boundary at bootstrap"
  ));
  assert(errors.includes(
    "apps/foundry-web/src/main.tsx: Foundry must not return the full Blueprint component catalog to the bootstrap CSS graph"
  ));
});

test("checkFoundryPlatformFrontendContract accepts route-owned authentication styles", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/styles/index.css",
    '@import "./foundation.css";\n@import "./support.css";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/auth/FoundryAuthScreen.tsx",
    'import "./FoundryAuthScreen.css";\nimport "../../styles/vendor/blueprint-deferred-forms.scss";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/auth/AccountSettingsPanel.tsx",
    'import "./AccountSettingsPanel.css";\nimport "../../styles/vendor/blueprint-deferred-forms.scss";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/auth/FoundryAuthScreen.css",
    '@import "../../styles/auth/foundry-hero.css";\n@import "../../styles/auth/foundry-auth-overrides.css";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/auth/AccountSettingsPanel.css",
    '@import "../../styles/auth/account-settings-shell.css";',
    errors
  );
  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects bootstrap and cross-owned authentication styles", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/styles/index.css",
    '@import "./auth.css";\n@import "./auth/account-settings-shell.css";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/styles/auth.css",
    '@import "./auth/foundry-hero.css";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/auth/FoundryAuthScreen.tsx",
    "export function FoundryAuthScreen() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/auth/AccountSettingsPanel.tsx",
    "export function AccountSettingsPanel() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/auth/FoundryAuthScreen.css",
    '@import "../../styles/auth/foundry-hero.css";\n@import "../../styles/auth/account-settings-shell.css";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/auth/AccountSettingsPanel.css",
    '@import "../../styles/auth/account-settings-shell.css";\n@import "../../styles/auth/auth-card.css";',
    errors
  );
  assert(errors.includes("apps/foundry-web/src/styles/index.css: bootstrap styles must not preload lazy authentication or account settings styles (./auth.css)"));
  assert(errors.includes("apps/foundry-web/src/styles/index.css: bootstrap styles must not preload lazy authentication or account settings styles (./auth/account-settings-shell.css)"));
  assert(errors.includes("apps/foundry-web/src/styles/auth.css: the legacy authentication style aggregator must not return to the bootstrap graph"));
  assert(errors.includes("apps/foundry-web/src/features/auth/FoundryAuthScreen.tsx: lazy authentication surface must import its owned split stylesheet (./FoundryAuthScreen.css)"));
  assert(errors.includes("apps/foundry-web/src/features/auth/AccountSettingsPanel.tsx: lazy authentication surface must import its owned split stylesheet (./AccountSettingsPanel.css)"));
  assert(errors.includes("apps/foundry-web/src/features/auth/FoundryAuthScreen.css: authentication stylesheet ownership must stay isolated (../../styles/auth/foundry-hero.css, ../../styles/auth/foundry-auth-overrides.css)"));
  assert(errors.includes("apps/foundry-web/src/features/auth/AccountSettingsPanel.css: authentication stylesheet ownership must stay isolated (../../styles/auth/account-settings-shell.css)"));
});

test("checkFoundryPlatformFrontendContract requires the explicit Blueprint component style list", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/styles/vendor/blueprint-foundry.scss",
    '@import "@blueprintjs/core/src/components/button/button";',
    errors
  );
  assert(errors.some((error) => error.endsWith("(components/forms/common)")));
  assert(errors.some((error) => error.endsWith("(components/tooltip/tooltip)")));
});

test("checkFoundryPlatformFrontendContract accepts the deferred Blueprint form boundary", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/components/support/AdminContactDialog.tsx",
    'import { FormGroup } from "@blueprintjs/core";\nimport "../../styles/vendor/blueprint-deferred-forms.scss";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/styles/vendor/blueprint-deferred-forms.scss",
    [
      '@import "./blueprint-inline-icons";',
      '@import "@blueprintjs/colors/lib/scss/colors";',
      '@import "@blueprintjs/core/src/common/variables";',
      '@import "@blueprintjs/core/src/common/variables-extended";',
      '@import "@blueprintjs/core/src/common/mixins";',
      '@import "@blueprintjs/core/src/components/forms/common";',
      '@import "@blueprintjs/core/src/components/forms/control-group";',
      '@import "@blueprintjs/core/src/components/forms/controls";',
      '@import "@blueprintjs/core/src/components/forms/form-group";',
      '@import "@blueprintjs/core/src/components/forms/label";',
      '@import "@blueprintjs/core/src/components/forms/numeric-input";'
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects eager or unowned Blueprint form styles", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/example/ExamplePanel.tsx",
    'import { Checkbox } from "@blueprintjs/core";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/styles/vendor/blueprint-foundry.scss",
    '@import "@blueprintjs/core/src/components/forms/index";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/styles/vendor/blueprint-deferred-forms.scss",
    '@import "@blueprintjs/core/src/components/forms/file-input";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/components/layout/ProductTopBar.tsx",
    'import { AdminContactDialog } from "../support/AdminContactDialog"; const adminContactOpen = true;',
    errors
  );
  assert(errors.includes("apps/foundry-web/src/features/example/ExamplePanel.tsx: Blueprint component imports require an explicit Foundry style-boundary update (Checkbox)"));
  assert(errors.includes("apps/foundry-web/src/styles/vendor/blueprint-foundry.scss: deferred Blueprint form styles must not return to the bootstrap graph (components/forms/index)"));
  assert(errors.includes("apps/foundry-web/src/styles/vendor/blueprint-deferred-forms.scss: deferred Blueprint forms must not absorb bootstrap or unused form styles (file-input)"));
  assert(errors.includes("apps/foundry-web/src/components/layout/ProductTopBar.tsx: ProductTopBar must not statically import the admin contact form"));
});

test("checkFoundryPlatformFrontendContract accepts Developer Console as a deferred Blueprint form owner", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/developer-console/DeveloperConsole.tsx",
    [
      'import { FormGroup, Radio, RadioGroup } from "@blueprintjs/core";',
      'import "./DeveloperConsole.css";',
      'import "../../styles/vendor/blueprint-deferred-forms.scss";'
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract accepts the interaction-owned Blueprint Slider boundary", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/long-turn-memory/LongTurnMemoryAgentBuilderConfigPanel.tsx",
    'import { Slider } from "@blueprintjs/core";\nimport "../../../styles/vendor/blueprint-slider.scss";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/vertex/timeline/VertexTimeSelectionBar.tsx",
    'import { Slider } from "@blueprintjs/core";\nimport "../../../styles/vendor/blueprint-slider.scss";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/styles/vendor/blueprint-slider.scss",
    [
      '@import "@blueprintjs/colors/lib/scss/colors";',
      '@import "@blueprintjs/core/src/common/variables";',
      '@import "@blueprintjs/core/src/common/variables-extended";',
      '@import "@blueprintjs/core/src/common/mixins";',
      '@import "@blueprintjs/core/src/components/slider/slider";'
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects unowned or bootstrap Blueprint Slider styles", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/long-turn-memory/LongTurnMemoryAgentBuilderConfigPanel.tsx",
    'import { Slider } from "@blueprintjs/core";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/example/ExamplePanel.tsx",
    'import { Slider } from "@blueprintjs/core";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/styles/vendor/blueprint-foundry.scss",
    '@import "@blueprintjs/core/src/components/slider/slider";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/styles/vendor/blueprint-slider.scss",
    '@import "@blueprintjs/core/src/components/tabs/tabs";',
    errors
  );
  assert(errors.includes("apps/foundry-web/src/features/control-panel/long-turn-memory/LongTurnMemoryAgentBuilderConfigPanel.tsx: deferred Blueprint component must import its interaction-owned stylesheet (Slider: ../../../styles/vendor/blueprint-slider.scss)"));
  assert(errors.includes("apps/foundry-web/src/features/example/ExamplePanel.tsx: Blueprint component imports require an explicit Foundry style-boundary update (Slider)"));
  assert(errors.includes("apps/foundry-web/src/styles/vendor/blueprint-foundry.scss: interaction-owned Blueprint Slider styles must not return to the bootstrap graph"));
  assert(errors.includes("apps/foundry-web/src/styles/vendor/blueprint-slider.scss: the deferred Blueprint Slider boundary must not absorb other component styles (tabs/tabs)"));
});

test("checkFoundryPlatformFrontendContract rejects unstyled Blueprint component imports", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/example/ExamplePanel.tsx",
    'import { Button, Tree } from "@blueprintjs/core";',
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/example/ExamplePanel.tsx: Blueprint component imports require an explicit Foundry style-boundary update (Tree)"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects CSS-only Blueprint icons in TypeScript", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/example/ExamplePanel.tsx",
    '<span className="bp6-icon bp6-icon-tree" />;',
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/example/ExamplePanel.tsx: Foundry TypeScript must render Blueprint icons through the SVG runtime instead of CSS-only icon-font classes"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects the eager Blueprint icons barrel", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/vendor/blueprint-icons-runtime.ts",
    'import { Icons } from "@blueprintjs/icons"; Icons.setLoaderOptions({});',
    errors
  );
  assert(errors.includes(
    "apps/foundry-web/src/vendor/blueprint-icons-runtime.ts: Blueprint icon runtime must use deep modules instead of the eager package barrel"
  ));
  assert(errors.some((error) => error.endsWith("(initialShellPaths16)")));
  assert(errors.some((error) => error.endsWith("(splitPathsBySizeLoader)")));
});

test("checkFoundryPlatformFrontendContract requires lazy Blueprint icon chunks", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/vite.config.ts",
    "export default defineConfig({});",
    errors
  );
  assert(errors.some((error) => error.endsWith("(vendor-blueprint-icons-shell-paths)")));
  assert(errors.some((error) => error.endsWith("(vendor-blueprint-icons-all-paths-loader-lazy)")));
  assert(errors.some((error) => error.endsWith("(vendor-blueprint-icons-split-paths-loader-lazy)")));
});

test("checkFoundryPlatformFrontendContract rejects the removed Notepad block editor tree", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/notepad/blocks/notepadBlockActions.ts",
    "export function moveBlock() {}",
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/notepad/blocks/notepadBlockActions.ts: The current Notepad architecture must use the Tiptap/ProseMirror and Yjs runtime instead of the removed block editor or custom collaboration stacks"
  ]);
});

test("checkFoundryPlatformFrontendContract accepts the Notepad Tiptap editor adapter", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/notepad/editor/NotepadEditor.tsx",
    'import { Editor, createNotepadEditorExtensions } from "#notepad-runtime/editor";',
    errors
  );
  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects direct fetch outside the shared API client", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/example/ExamplePanel.tsx",
    "export async function load() { return fetch('/api/example'); }",
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/example/ExamplePanel.tsx: Foundry web API calls must go through shared/api.ts helpers instead of direct fetch()"
  ]);
});

test("checkFoundryPlatformFrontendContract allows the shared API client to own fetch", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/shared/api.ts",
    "export function apiFetch(path, init) { return fetch(path, init); }",
    errors
  );
  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract keeps account sessions self-scoped", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/auth/useAccountSettingsController.ts",
    'apiGet("/api/auth/sessions");',
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/auth/useAccountSettingsController.ts: account settings must use self-scoped /api/auth/me/sessions endpoints",
    "apps/foundry-web/src/features/auth/useAccountSettingsController.ts: account settings must not use tenant-wide auth session administration endpoints"
  ]);
});

test("checkFoundryPlatformFrontendContract requires explicit admin session paths in Control Panel", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/SessionManagementPanel.tsx",
    'apiGet("/api/auth/sessions");',
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/control-panel/panels/SessionManagementPanel.tsx: Control Panel session administration must use explicit /api/auth/admin/sessions endpoints",
    "apps/foundry-web/src/features/control-panel/panels/SessionManagementPanel.tsx: Control Panel session administration must use exact summaries and tuple cursor pages",
    "apps/foundry-web/src/features/control-panel/panels/SessionManagementPanel.tsx: Control Panel must not use the deleted ambiguous /api/auth/sessions route"
  ]);
});

test("checkFoundryPlatformFrontendContract accepts transport-free session models and shared directory clients", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/sessionManagementModel.ts",
    "export function mergeSessionPages() { return mergeKeyedItems(); }",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/shared/authDirectories.ts",
    "adminSessionsPath cursorIssuedAt cursorSessionId collectCursorPages",
    errors
  );
  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects transport-bound session models", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/sessionManagementModel.ts",
    "mergeSessionPages cursorIssuedAt cursorSessionId",
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/control-panel/panels/sessionManagementModel.ts: session management model must remain transport-free and use linear keyed page merging"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects deleted session aliases across Control Panel", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/UserActivityMetricsPanel.tsx",
    'apiGet("/api/auth/sessions?limit=100");',
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/control-panel/panels/UserActivityMetricsPanel.tsx: Control Panel must not use the deleted ambiguous /api/auth/sessions route"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects Control Panel base AIP coupling", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts",
    'const dependencies = { controlPanel: ["runtimeCapabilities", "health", "aipControl"] };',
    errors
  );
  assert(errors.includes(
    "apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts: Control Panel base runtime data must not depend on AIP settings"
  ));
});

test("checkFoundryPlatformFrontendContract rejects deleted AIP shell names in Control Panel", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/home/ControlPanelNav.tsx",
    '<aside className="aip-control-side" aria-label={i18n.t("aipControl.navigation")} />',
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/control-panel/home/ControlPanelNav.tsx: shared Control Panel shell must use control-panel-* classes, not deleted AIP shell classes",
    "apps/foundry-web/src/features/control-panel/home/ControlPanelNav.tsx: shared Control Panel messages must not use deleted generic aipControl namespaces"
  ]);
});

test("checkFoundryPlatformFrontendContract keeps account activity outside AIP namespaces", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/UserActivityMetricsPanel.tsx",
    '<section className="aip-control-activity-list">{i18n.t("aipControl.activity.title")}</section>',
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/control-panel/panels/UserActivityMetricsPanel.tsx: shared Control Panel shell must use control-panel-* classes, not deleted AIP shell classes",
    "apps/foundry-web/src/features/control-panel/panels/UserActivityMetricsPanel.tsx: shared Control Panel messages must not use deleted generic aipControl namespaces"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects Agent Lite page transport leakage", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/agent-lite/AgentLiteSessionPage.tsx",
    [
      'import { apiGet } from "../../shared/api";',
      'import { runAgentResponseStream } from "../agent-studio/services/agentStudioPersistence";',
      'import "../../styles/vendor/blueprint-deferred-forms.scss";',
      "export function AgentLiteSessionPage() { return null; }"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/agent-lite/AgentLiteSessionPage.tsx: Agent Lite page must use its feature-local temporary session client instead of owning API transport details",
    "apps/foundry-web/src/features/agent-lite/AgentLiteSessionPage.tsx: Agent Lite page must not import shared API transport directly; keep temporary session calls in agentLiteSessionClient.ts",
    "apps/foundry-web/src/features/agent-lite/AgentLiteSessionPage.tsx: Agent Lite page must not depend on Agent Studio persistence services; keep Lite session streaming feature-local"
  ]);
});

test("checkFoundryPlatformFrontendContract accepts Agent Lite page feature-local session client", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/agent-lite/AgentLiteSessionPage.tsx",
    [
      'import { runAgentLiteSession } from "./agentLiteSessionClient";',
      'import "../../styles/vendor/blueprint-deferred-forms.scss";',
      "export function AgentLiteSessionPage() { return runAgentLiteSession; }"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects widening authenticated Agent APIs to public", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/api/src/platform/identity/platform_auth_service.ts",
    [
      'pathname.startsWith("/api/public/agent-lite/")',
      'pathname.startsWith("/api/agents")'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/api/src/platform/identity/platform_auth_service.ts: platform auth must never make the authenticated /api/agents control plane public"
  ]);
});

test("checkFoundryPlatformFrontendContract requires capability checks on public Agent Lite routes", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/api/src/routes/agent_lite_public.ts",
    "export async function handlePublicAgentLiteRoutes() {}",
    errors
  );

  assert.deepEqual(errors, [
    "apps/api/src/routes/agent_lite_public.ts: public Agent Lite routes must enforce signed-link access, visitor isolation, and minimal app disclosure (verifyPlatformAgentLiteAccessToken)",
    "apps/api/src/routes/agent_lite_public.ts: public Agent Lite routes must enforce signed-link access, visitor isolation, and minimal app disclosure (platformAgentLiteVisitorActor)",
    "apps/api/src/routes/agent_lite_public.ts: public Agent Lite routes must enforce signed-link access, visitor isolation, and minimal app disclosure (markPlatformAgentLitePublicRequest)",
    "apps/api/src/routes/agent_lite_public.ts: public Agent Lite routes must enforce signed-link access, visitor isolation, and minimal app disclosure (platformAgentLiteAppResponse)",
    "apps/api/src/routes/agent_lite_public.ts: public Agent Lite routes must enforce signed-link access, visitor isolation, and minimal app disclosure (platformAgentLiteSessionResponse)",
    "apps/api/src/routes/agent_lite_public.ts: public Agent Lite routes must enforce signed-link access, visitor isolation, and minimal app disclosure (platformAgentLiteSessionFilesResponse)",
    "apps/api/src/routes/agent_lite_public.ts: public Agent Lite routes must enforce signed-link access, visitor isolation, and minimal app disclosure (platformAgentLiteRunResponse)",
    "apps/api/src/routes/agent_lite_public.ts: public Agent Lite routes must enforce signed-link access, visitor isolation, and minimal app disclosure (platformAgentLitePublisherCredentialActor)",
    "apps/api/src/routes/agent_lite_public.ts: public Agent Lite routes must enforce signed-link access, visitor isolation, and minimal app disclosure (publicAgentLiteProgress)",
    "apps/api/src/routes/agent_lite_public.ts: public Agent Lite routes must enforce signed-link access, visitor isolation, and minimal app disclosure (enforcePublicAgentLiteRunRateLimit)"
  ]);
});

test("checkFoundryPlatformFrontendContract keeps the SQL Studio data grid outside the aggregate panels module", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx",
    [
      'import { filterSqlStudioTableRows } from "./model/sqlStudioResultData";',
      'import { DataGrid } from "./panels/SqlStudioDataGrid";',
      'import { SqlAiPanel } from "./panels/SqlStudioAiPanel";',
      'import { ResultChart } from "./panels/SqlStudioResultChart";',
      'import { SaveWorksheetDialog } from "./panels/SqlStudioSaveWorksheetDialog";',
      'import { ProjectPickerDialog } from "./panels/SqlStudioProjectPickerDialog";',
      'import { ResultPane } from "./panels/SqlStudioResultPane";',
      'import { BuildView } from "./panels/SqlStudioBuildView";',
      'import { StatusFilterButton } from "./panels/SqlStudioStatusFilterButton";',
      "export function DataGrid() { return null; }"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx: SQL Studio result-grid implementation must not be folded back into the aggregate panel module"
  ]);
});

test("checkFoundryPlatformFrontendContract accepts the split SQL Studio data-grid boundary", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx",
    [
      'import { filterSqlStudioTableRows } from "./model/sqlStudioResultData";',
      'import { DataGrid } from "./panels/SqlStudioDataGrid";',
      'import { SqlAiPanel } from "./panels/SqlStudioAiPanel";',
      'import { ResultChart } from "./panels/SqlStudioResultChart";',
      'import { SaveWorksheetDialog } from "./panels/SqlStudioSaveWorksheetDialog";',
      'import { ProjectPickerDialog } from "./panels/SqlStudioProjectPickerDialog";',
      'import { ResultPane } from "./panels/SqlStudioResultPane";',
      'import { BuildView } from "./panels/SqlStudioBuildView";',
      'import { StatusFilterButton } from "./panels/SqlStudioStatusFilterButton";',
      "export { DataGrid };"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract accepts the dedicated SQL Studio AI panel and public contracts", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/panels/SqlStudioAiPanel.tsx",
    [
      'import type { SqlStudioAiModelSelection, SqlStudioAiSuggestionResponse } from "#shared/sql-studio";',
      'import type { SqlStudioSourceMode } from "../model/sqlStudioTypes";',
      'export type SqlStudioSqlContext = "selection" | "worksheet" | "scratchpad";',
      "export interface SqlAiExchange {}",
      "export function SqlAiPanel() { return null; }"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract accepts the dedicated SQL Studio worksheet save dialog", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/panels/SqlStudioSaveWorksheetDialog.tsx",
    [
      'import type { SqlStudioWorksheetScope } from "../model/sqlStudioTypes";',
      "export function SaveWorksheetDialog() {}",
      "const fileNameInputRef = null;",
      "const collidesWithExistingResource = existingNames.some(Boolean);"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract accepts the dedicated SQL Studio result-chart renderer", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/panels/SqlStudioResultChart.tsx",
    [
      'import { aggregateResultChartRows } from "../model/sqlStudioResultChart";',
      "export function ResultChart() { return null; }",
      "function ResultPieChart() { return null; }",
      "function ResultChartTypeControl() { return null; }",
      "function ResultChartColumnMenu() { return null; }"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract accepts the dedicated SQL Studio result surface", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/panels/SqlStudioResultPane.tsx",
    [
      'import { resultCsv } from "../model/sqlStudioResultData";',
      'import { DataGrid } from "./SqlStudioDataGrid";',
      'import { ResultChart } from "./SqlStudioResultChart";',
      "export function ResultPane() {}",
      "export function QueryResultPane() {}",
      "export function SavedTableResultPane() {}",
      "export function RunningBuildPane() {}",
      "function ResultDownloadButton() {}",
      "function ModeMismatchNotice() {}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract accepts the dedicated SQL Studio Build surface", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/panels/SqlStudioBuildView.tsx",
    [
      'import { formatBuildTimestamp } from "../model/sqlStudioFormatters";',
      'import { CopyField } from "./SqlStudioCopyField";',
      'import { StatusFilterButton } from "./SqlStudioStatusFilterButton";',
      "export function BuildLoadingView() {}",
      "export function BuildView() {}",
      "function BuildStageDetailPanel() {}",
      "function BuildJobStatusPanel() {}",
      "function BuildProgressDetailsPanel() {}",
      "function BuildCriticalPathPanel() {}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract accepts the shared SQL Studio status-filter control", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/panels/SqlStudioStatusFilterButton.tsx",
    [
      'export type SqlStudioStatusFilter = "succeeded" | "failed" | "running";',
      "function StatusFilterMenu() {}",
      "export function StatusFilterButton() {}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract accepts the framework-independent SQL Studio result-chart model", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/model/sqlStudioResultChart.ts",
    [
      "export function resultChartVegaLiteSpec() {}",
      "export function resultChartNumericColumns() {}",
      "export function pickResultChartNumericColumn() {}",
      "export function pickResultChartLabelColumn() {}",
      "export function aggregateResultChartRows() {}",
      "export function aggregateResultHistogramRows() {}",
      "export function resultChartSegmentColor() {}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract accepts the stable-ID SQL Studio project-picker model", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/model/sqlStudioProjectPicker.ts",
    [
      "export interface Item { openable: boolean }",
      "export function sqlStudioProjectPickerRootItemId(workspace) { return `project:${workspace.project.id}`; }",
      "export function createSqlStudioProjectPickerItems(workspace, folder, table) { return [`folder:${folder.id}`, `dataset:${table.rid}`]; }",
      "export function deriveSqlStudioProjectPickerView() {}",
      "export function selectSqlStudioProjectPickerItem() {}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract accepts the dedicated SQL Studio project-picker panel", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/panels/SqlStudioProjectPickerDialog.tsx",
    [
      'import { deriveSqlStudioProjectPickerView } from "../model/sqlStudioProjectPicker";',
      'import { CopyField } from "./SqlStudioCopyField";',
      "export function ProjectPickerDialog() {}",
      "const selected = selectedProjectItem?.id === item.id;",
      "const open = item.openable;"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects display-name identity in the SQL Studio aggregate panels module", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx",
    [
      'import { filterSqlStudioTableRows } from "./model/sqlStudioResultData";',
      'import { DataGrid } from "./panels/SqlStudioDataGrid";',
      'import { SqlAiPanel } from "./panels/SqlStudioAiPanel";',
      'import { ResultChart } from "./panels/SqlStudioResultChart";',
      'import { SaveWorksheetDialog } from "./panels/SqlStudioSaveWorksheetDialog";',
      'import { ProjectPickerDialog } from "./panels/SqlStudioProjectPickerDialog";',
      'import { ResultPane } from "./panels/SqlStudioResultPane";',
      'import { BuildView } from "./panels/SqlStudioBuildView";',
      'import { StatusFilterButton } from "./panels/SqlStudioStatusFilterButton";',
      'const selectedProjectItemName = "sql-studio";'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx: SQL Studio project-picker selection must use stable resource IDs and explicit openable semantics, not display names"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects result-surface orchestration folded into the aggregate panels module", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx",
    [
      'import { filterSqlStudioTableRows } from "./model/sqlStudioResultData";',
      'import { DataGrid } from "./panels/SqlStudioDataGrid";',
      'import { SqlAiPanel } from "./panels/SqlStudioAiPanel";',
      'import { ResultChart } from "./panels/SqlStudioResultChart";',
      'import { SaveWorksheetDialog } from "./panels/SqlStudioSaveWorksheetDialog";',
      'import { ProjectPickerDialog } from "./panels/SqlStudioProjectPickerDialog";',
      'import { ResultPane as ResultSurface } from "./panels/SqlStudioResultPane";',
      'import { BuildView } from "./panels/SqlStudioBuildView";',
      'import { StatusFilterButton } from "./panels/SqlStudioStatusFilterButton";',
      "function ResultPane() { return null; }"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx: SQL Studio result-surface orchestration must not be folded back into the aggregate panel module"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects Build rendering folded into the aggregate panels module", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx",
    [
      'import { filterSqlStudioTableRows } from "./model/sqlStudioResultData";',
      'import { DataGrid } from "./panels/SqlStudioDataGrid";',
      'import { SqlAiPanel } from "./panels/SqlStudioAiPanel";',
      'import { ResultChart } from "./panels/SqlStudioResultChart";',
      'import { SaveWorksheetDialog } from "./panels/SqlStudioSaveWorksheetDialog";',
      'import { ProjectPickerDialog } from "./panels/SqlStudioProjectPickerDialog";',
      'import { ResultPane } from "./panels/SqlStudioResultPane";',
      'import { BuildView as BuildSurface } from "./panels/SqlStudioBuildView";',
      'import { StatusFilterButton } from "./panels/SqlStudioStatusFilterButton";',
      "function BuildView() { return null; }"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx: SQL Studio Build rendering and shared status filtering must not be folded back into the aggregate panel module"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects SQL Studio result-chart semantics folded into the aggregate panels module", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx",
    [
      'import { filterSqlStudioTableRows } from "./model/sqlStudioResultData";',
      'import { DataGrid } from "./panels/SqlStudioDataGrid";',
      'import { SqlAiPanel } from "./panels/SqlStudioAiPanel";',
      'import { ResultChart } from "./panels/SqlStudioResultChart";',
      'import { SaveWorksheetDialog } from "./panels/SqlStudioSaveWorksheetDialog";',
      'import { ProjectPickerDialog } from "./panels/SqlStudioProjectPickerDialog";',
      'import { ResultPane } from "./panels/SqlStudioResultPane";',
      'import { BuildView } from "./panels/SqlStudioBuildView";',
      'import { StatusFilterButton } from "./panels/SqlStudioStatusFilterButton";',
      "function aggregateResultChartRows() { return []; }"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx: SQL Studio result-chart semantics must not be folded back into the aggregate panel module"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects SQL Studio result-chart rendering folded into the aggregate panels module", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx",
    [
      'import { filterSqlStudioTableRows } from "./model/sqlStudioResultData";',
      'import { DataGrid } from "./panels/SqlStudioDataGrid";',
      'import { SqlAiPanel } from "./panels/SqlStudioAiPanel";',
      'import { ResultChart as ResultChartPanel } from "./panels/SqlStudioResultChart";',
      'import { SaveWorksheetDialog } from "./panels/SqlStudioSaveWorksheetDialog";',
      'import { ProjectPickerDialog } from "./panels/SqlStudioProjectPickerDialog";',
      'import { ResultPane } from "./panels/SqlStudioResultPane";',
      'import { BuildView } from "./panels/SqlStudioBuildView";',
      'import { StatusFilterButton } from "./panels/SqlStudioStatusFilterButton";',
      "function ResultChart() { return null; }"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx: SQL Studio result-chart rendering must not be folded back into the aggregate panel module"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects SQL Studio worksheet save UI folded into the aggregate panels module", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx",
    [
      'import { filterSqlStudioTableRows } from "./model/sqlStudioResultData";',
      'import { DataGrid } from "./panels/SqlStudioDataGrid";',
      'import { SqlAiPanel } from "./panels/SqlStudioAiPanel";',
      'import { ResultChart } from "./panels/SqlStudioResultChart";',
      'import { SaveWorksheetDialog as SaveDialog } from "./panels/SqlStudioSaveWorksheetDialog";',
      'import { ProjectPickerDialog } from "./panels/SqlStudioProjectPickerDialog";',
      'import { ResultPane } from "./panels/SqlStudioResultPane";',
      'import { BuildView } from "./panels/SqlStudioBuildView";',
      'import { StatusFilterButton } from "./panels/SqlStudioStatusFilterButton";',
      "function SaveWorksheetDialog() { return null; }"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx: SQL Studio worksheet save UI must not be folded back into the aggregate panel module"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects SQL Studio AI rendering folded into the aggregate panels module", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx",
    [
      'import { filterSqlStudioTableRows } from "./model/sqlStudioResultData";',
      'import { DataGrid } from "./panels/SqlStudioDataGrid";',
      'import { SqlAiPanel as AiPanel } from "./panels/SqlStudioAiPanel";',
      'import { ResultChart } from "./panels/SqlStudioResultChart";',
      'import { SaveWorksheetDialog } from "./panels/SqlStudioSaveWorksheetDialog";',
      'import { ProjectPickerDialog } from "./panels/SqlStudioProjectPickerDialog";',
      'import { ResultPane } from "./panels/SqlStudioResultPane";',
      'import { BuildView } from "./panels/SqlStudioBuildView";',
      'import { StatusFilterButton } from "./panels/SqlStudioStatusFilterButton";',
      "function SqlAiPanel() { return null; }"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx: SQL Studio AI rendering and public contracts must not be folded back into the aggregate panel module"
  ]);
});

test("checkFoundryPlatformFrontendContract requires local runtime section fallbacks to live in the section registry", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/shared/section-registry.ts",
    [
      'id: "workflowLineage", icon: "flows"',
      '"core.analysis"',
      '"core.agents"',
      '"core.pipeline"',
      '"core.workflow-lineage"',
      '"core.objects"',
      '"core.workshop"',
      "export const localRuntimeSectionFallbackIds = [",
      '"agentStudio"',
      '"notepad"',
      '"sqlStudio"',
      "];"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects per-section local fallback branches in runtime-ui", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/shared/runtime-ui.ts",
    [
      "const localFallbackIds = new Set(localRuntimeSectionFallbackIds);",
      "if (item.id === \"agentStudio\") return hasRuntimeService(runtime, \"agents\");",
      "const sectionDefById = new Map();",
      "label: fallback?.label ?? item.label",
      "i18n.t(localSectionDef.labelKey)"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    'apps/foundry-web/src/shared/runtime-ui.ts: local runtime section fallback capability rules belong in the section registry, not runtime-ui (item.id === "agentStudio")'
  ]);
});

test("checkFoundryPlatformFrontendContract requires runtime capability helpers to merge id lists and descriptors", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/shared/runtime-capabilities.ts",
    "return new Set(runtimeCapabilityDescriptors(runtime).map((capability) => capability.id));",
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/shared/runtime-capabilities.ts: runtime capability ids must merge legacy id lists with capability descriptors (runtime?.capabilities)"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects static app shell imports", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      'import { InspectorPane } from "../components/layout/InspectorPane";',
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));'
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/app/App.tsx: InspectorPane must be loaded with React.lazy instead of a static app-shell import"));
  assert(errors.includes("apps/foundry-web/src/app/App.tsx: InspectorPane must remain a lazy app-shell component"));
});

test("checkFoundryPlatformFrontendContract accepts lazy app shell imports", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await load(); }",
      "onInstalled: handleMarketplaceInstalled",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract requires root applications to stay lazy at AppEntry", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/AppEntry.tsx",
    [
      'const FoundryWorkspaceApp = lazy(() => import("./App"));',
      'import { PublicMarketingApp } from "./PublicMarketingApp";',
      'const AgentLiteSessionPage = lazy(() => import("../features/agent-lite/AgentLiteSessionPage"));'
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/app/AppEntry.tsx: PublicMarketingApp must be loaded with React.lazy instead of a static app-shell import"));
  assert(errors.includes("apps/foundry-web/src/app/AppEntry.tsx: PublicMarketingApp must remain a lazy app-shell component"));
});

test("checkFoundryPlatformFrontendContract accepts independent lazy root applications", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/AppEntry.tsx",
    [
      'const FoundryWorkspaceApp = lazy(() => import("./App"));',
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const AgentLiteSessionPage = lazy(() => import("../features/agent-lite/AgentLiteSessionPage"));'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects AIP Logic feature route imports from the app shell", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      'import { parseAipLogicRouteTarget } from "../features/aip-logic/aipLogicRoute";',
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await load(); }",
      "onInstalled: handleMarketplaceInstalled",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/app/App.tsx: App shell must import AIP Logic route parsing from shared/aip-logic-route, not the AIP Logic feature module"
  ]);
});

test("checkFoundryPlatformFrontendContract accepts shared AIP Logic route imports in the app shell", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      'import { parseAipLogicRouteTarget } from "../shared/aip-logic-route";',
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await load(); }",
      "onInstalled: handleMarketplaceInstalled",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects Files feature model imports from the app shell", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      'import { projectReferenceMatchesFileRecord } from "../features/files/model/filesProjectModel";',
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await load(); }",
      "onInstalled: handleMarketplaceInstalled",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/app/App.tsx: App shell must import project record helpers from shared/project-records, not the Files feature model"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects Files feature model imports from app hooks", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/hooks/useWorkspaceProjectContext.ts",
    [
      'import { projectRecordToFileRecord } from "../../features/files/model/filesProjectModel";',
      "function openSqlStudioProjectFilesLink() {}",
      "writeStorageItem(PROJECT_CONTEXT_STORAGE_KEY, projectId)"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/app/hooks/useWorkspaceProjectContext.ts: App shell must import project record helpers from shared/project-records, not the Files feature model"
  ]);
});

test("checkFoundryPlatformFrontendContract accepts shared project record imports in the app shell", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      'import { projectReferenceMatchesFileRecord } from "../shared/project-records";',
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await load(); }",
      "onInstalled: handleMarketplaceInstalled",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects Analysis feature session imports from the app shell", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      'import { rememberContourAnalysisSelection } from "../features/analysis/ContourAnalysisSelectionSession";',
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await load(); }",
      "onInstalled: handleMarketplaceInstalled",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/app/App.tsx: Foundry shell must import Contour analysis session state from shared/contour-analysis-session, not the Analysis feature"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects visible workspace project query helpers", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/AppModel.ts",
    [
      "export function workspacePathWithProjectId(href, projectId) {",
      "  const url = new URL(href, 'http://localhost');",
      "  url.searchParams.set('projectId', projectId);",
      "  return `${url.pathname}${url.search}${url.hash}`;",
      "}"
    ].join("\n"),
    errors
  );

  assert(errors.includes(
    "apps/foundry-web/src/app/AppModel.ts: workspace project context must live in history.state/workspace state, not in user-visible URL projectId parameters"
  ));
});

test("checkFoundryPlatformFrontendContract rejects copied project links with project id query params", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/files/project/ProjectRowActions.tsx",
    [
      "function projectFileLink(project) {",
      "  const url = new URL(window.location.href);",
      '  url.searchParams.set("projectId", project.id);',
      "  return `${url.origin}${url.pathname}${url.search}`;",
      "}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/files/project/ProjectRowActions.tsx: copied project links must not expose project ids in user-visible URLs; copy the RID separately instead"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects unscoped Agent Studio tutorial shortcuts in Overview", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/overview/Overview.tsx",
    [
      "home.welcomeNamed",
      "home.notionalStrip",
      'section: "agentStudio"',
      'icon: "robot"',
      "function HomeApplicationIcon",
      "home-app-robot-icon",
      'payload: { agentId: "agent-with-long-term-memory", memoryDatasetId: "aip-agent-long-term-memory", tutorial: "howtoaddlongturnmemory" }'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/overview/Overview.tsx: Overview home recents must not inject unscoped Agent Studio tutorial payloads (agent-with-long-term-memory)",
    "apps/foundry-web/src/features/overview/Overview.tsx: Overview home recents must not inject unscoped Agent Studio tutorial payloads (aip-agent-long-term-memory)",
    "apps/foundry-web/src/features/overview/Overview.tsx: Overview home recents must not inject unscoped Agent Studio tutorial payloads (howtoaddlongturnmemory)"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects Ontology feature selection imports from the app shell", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      'import { isOntologyResourceSelection } from "../features/ontology/app/OntologyModel";',
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await load(); }",
      "onInstalled: handleMarketplaceInstalled",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/app/App.tsx: App shell must import ontology selection helpers from shared/selection-model, not the Ontology feature model",
    "apps/foundry-web/src/app/App.tsx: App shell must import ontology model helpers from apps/foundry-web/src/shared/*-model.ts, not \"../features/ontology/app/OntologyModel\""
  ]);
});

test("checkFoundryPlatformFrontendContract rejects Ontology feature selection imports from app hooks", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/hooks/useOntologySelectionView.ts",
    'import { selectedObjectTypeForSelection } from "../../features/ontology/app/OntologyModel";',
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/app/hooks/useOntologySelectionView.ts: App shell must import ontology selection helpers from shared/selection-model, not the Ontology feature model",
    "apps/foundry-web/src/app/hooks/useOntologySelectionView.ts: App shell must import ontology model helpers from apps/foundry-web/src/shared/*-model.ts, not \"../../features/ontology/app/OntologyModel\""
  ]);
});

test("checkFoundryPlatformFrontendContract accepts shared ontology selection imports in the app shell", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      'import { isOntologyResourceSelection } from "../shared/selection-model";',
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await load(); }",
      "onInstalled: handleMarketplaceInstalled",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects app shell imports from Ontology feature models", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/hooks/useOntologySelectionView.ts",
    [
      'import { buildObjectDetailNavStats } from "../../features/ontology/object-detail/ObjectTypeDetailModel";',
      'import type { OntologyAuxiliaryResourceDraft } from "../../features/ontology/auxiliary-resource-editor/OntologyAuxiliaryResourceModel";'
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/app/hooks/useOntologySelectionView.ts: App shell must import ontology model helpers from apps/foundry-web/src/shared/*-model.ts, not \"../../features/ontology/object-detail/ObjectTypeDetailModel\""));
  assert(errors.includes("apps/foundry-web/src/app/hooks/useOntologySelectionView.ts: App shell must import ontology model helpers from apps/foundry-web/src/shared/*-model.ts, not \"../../features/ontology/auxiliary-resource-editor/OntologyAuxiliaryResourceModel\""));
});

test("checkFoundryPlatformFrontendContract accepts shared ontology model helpers in app hooks", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/hooks/useOntologySelectionView.ts",
    [
      'import { buildObjectDetailNavStats } from "../../shared/ontology-object-detail-model";',
      'import type { OntologyAuxiliaryResourceDraft } from "../../shared/ontology-auxiliary-resource-model";'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects Foundry feature model property helpers from the app shell", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      'import { draftObjectsFromWorkspace, objectTypeProperties, selectionDetailRows } from "../features/foundry/model";',
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await load(); }",
      "onInstalled: handleMarketplaceInstalled",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));'
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/app/App.tsx: App shell must import object type property helpers from shared/ontology-object-model, not the Foundry feature model"));
  assert(errors.includes("apps/foundry-web/src/app/App.tsx: App shell must import inspector row helpers from shared/inspector-model, not the Foundry feature model"));
});

test("checkFoundryPlatformFrontendContract rejects Foundry draft helpers from the app shell", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/Example.ts",
    [
      "import {",
      "  draftObjectsFromWorkspace,",
      "  mergeObjectTypesWithDrafts,",
      "  upsertDraftObject,",
      "  objectTypeFromFoundryDraft",
      '} from "../features/foundry/model";'
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/app/Example.ts: App shell must import draft/runtime data helpers from shared/foundry-draft-model, not the Foundry feature model"));
  assert(errors.includes("apps/foundry-web/src/app/Example.ts: import shared model helpers directly from apps/foundry-web/src/shared/*-model.ts, not ../features/foundry/model"));
});

test("checkFoundryPlatformFrontendContract rejects Action Types draft helpers from app hooks", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/hooks/useExample.ts",
    [
      "import {",
      "  draftActionTypesFromWorkspace,",
      "  mergeActionTypesWithDrafts,",
      "  actionTypeFromFoundryDraft",
      '} from "../../features/action-types/model";'
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/app/hooks/useExample.ts: App shell must import draft/runtime data helpers from shared/foundry-draft-model, not the Action Types feature model"));
  assert(errors.includes("apps/foundry-web/src/app/hooks/useExample.ts: import shared model helpers directly from apps/foundry-web/src/shared/*-model.ts, not ../../features/action-types/model"));
});

test("checkFoundryPlatformFrontendContract accepts shared Foundry draft helper imports in the app shell", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/Example.ts",
    [
      "import {",
      "  draftObjectsFromWorkspace,",
      "  mergeObjectTypesWithDrafts,",
      "  upsertDraftObject,",
      "  objectTypeFromFoundryDraft,",
      "  draftActionTypesFromWorkspace,",
      "  mergeActionTypesWithDrafts,",
      "  actionTypeFromFoundryDraft",
      '} from "../shared/foundry-draft-model";'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects feature-local platform model helper imports", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/aipModelSettings.ts",
    "export function normalizePlatformLlmModel() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/aip-logic/builder/logic-models.ts",
    'import { normalizePlatformLlmModel } from "../../control-panel/aipModelSettings";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/agent-studio/hooks/useAgentDraftFields.ts",
    'const helper = import("../../control-panel/aipModelSettings");',
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/control-panel/aipModelSettings.ts: cross-feature model helpers must live in apps/foundry-web/src/shared/aip-model-settings, not a feature-local module"));
  assert(errors.includes("apps/foundry-web/src/features/aip-logic/builder/logic-models.ts: import platform model helpers from apps/foundry-web/src/shared/aip-model-settings, not ../../control-panel/aipModelSettings"));
  assert(errors.includes("apps/foundry-web/src/features/agent-studio/hooks/useAgentDraftFields.ts: import platform model helpers from apps/foundry-web/src/shared/aip-model-settings, not ../../control-panel/aipModelSettings"));
});

test("checkFoundryPlatformFrontendContract accepts shared platform model helper imports", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/aip-logic/builder/logic-models.ts",
    'import { normalizePlatformLlmModel } from "../../../shared/aip-model-settings";',
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects feature imports from the app layer", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/ontology/object-detail/ObjectTypeDetailModel.ts",
    'import { businessCapabilitiesForObjectType } from "../../../app/shell/business-capabilities";',
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/ontology/object-detail/ObjectTypeDetailModel.ts: feature modules must not import app-layer helpers; move shared logic into apps/foundry-web/src/shared/* and import it directly instead of ../../../app/shell/business-capabilities"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects ontology subfeature imports from app OntologyModel", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/ontology/overview/OntologyOverview.tsx",
    'import { buildFunctionCatalogRowModel } from "../app/OntologyModel";',
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/ontology/overview/OntologyOverview.tsx: ontology subfeatures must not import app-level OntologyModel helpers; move shared logic into apps/foundry-web/src/shared/*-model.ts and import it directly"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects feature model bridge entrypoints", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/action-types/model.ts",
    [
      "export {",
      "  actionTypeFromFoundryDraft,",
      "  draftActionTypesFromWorkspace,",
      "  mergeActionTypesWithDrafts",
      '} from "../../shared/foundry-draft-model";',
      'export { actionOntologyObjectTypes } from "../../shared/ontology-relations";'
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/foundry/model.ts",
    [
      "export {",
      "  draftObjectsFromWorkspace,",
      "  isRelatedLink,",
      "  mergeObjectTypesWithDrafts,",
      "  objectTypeFromFoundryDraft,",
      "  objectTypeMatchesEndpoint,",
      "  resourceVisibleForObjectScope,",
      "  upsertDraftObject",
      '} from "../../shared/foundry-draft-model";'
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/ontology/model.ts",
    'export { objectSampleCount } from "../../shared/ontology-relations";',
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/action-types/model.ts: feature model bridge entrypoints are not allowed; move shared logic into apps/foundry-web/src/shared/*-model.ts and import it directly"));
  assert(errors.includes("apps/foundry-web/src/features/foundry/model.ts: feature model bridge entrypoints are not allowed; move shared logic into apps/foundry-web/src/shared/*-model.ts and import it directly"));
  assert(errors.includes("apps/foundry-web/src/features/ontology/model.ts: feature model bridge entrypoints are not allowed; move shared logic into apps/foundry-web/src/shared/*-model.ts and import it directly"));
});

test("checkFoundryPlatformFrontendContract rejects feature model barrel entrypoints and imports", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/foundry/index.ts",
    'export * from "../../shared/foundry-model";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/workshop/Example.tsx",
    [
      'import { objectTypeDisplayName } from "../foundry";',
      'export { actionName } from "../action-types/index";',
      'const ontology = import("../ontology/model");'
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/foundry/index.ts: feature model bridge entrypoints are not allowed; move shared logic into apps/foundry-web/src/shared/*-model.ts and import it directly"));
  assert(errors.includes("apps/foundry-web/src/features/workshop/Example.tsx: import shared model helpers directly from apps/foundry-web/src/shared/*-model.ts, not ../foundry"));
  assert(errors.includes("apps/foundry-web/src/features/workshop/Example.tsx: import shared model helpers directly from apps/foundry-web/src/shared/*-model.ts, not ../action-types/index"));
  assert(errors.includes("apps/foundry-web/src/features/workshop/Example.tsx: import shared model helpers directly from apps/foundry-web/src/shared/*-model.ts, not ../ontology/model"));
});

test("checkFoundryPlatformFrontendContract rejects deep feature model re-exports of shared model helpers", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/ontology/object-detail/ObjectTypeDetailModel.ts",
    'export { buildObjectDetailNavStats } from "../../../shared/ontology-object-detail-model";',
    errors
  );

  assert(errors.includes('apps/foundry-web/src/features/ontology/object-detail/ObjectTypeDetailModel.ts: feature model files must not re-export shared model helpers; import ../../../shared/ontology-object-detail-model directly from callers'));
});

test("checkFoundryPlatformFrontendContract rejects feature models even when they only export local helpers", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/foundry/model.ts",
    [
      "export function objectTypeDisplayName() {}",
      "export { payloadArrayCount, payloadValue, selectionDetailRows };"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/foundry/model.ts: feature model bridge entrypoints are not allowed; move shared logic into apps/foundry-web/src/shared/*-model.ts and import it directly"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects ontology relation helpers from feature models in the app shell", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/Example.ts",
    [
      'import { actionOntologyObjectTypes } from "../features/action-types/model";',
      'import { objectTypeMatchesEndpoint, isRelatedLink } from "../features/foundry/model";',
      'import { objectSampleCount } from "../features/ontology/model";'
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/app/Example.ts: App shell must import ontology relation helpers from shared/ontology-relations, not the Action Types feature model"));
  assert(errors.includes("apps/foundry-web/src/app/Example.ts: App shell must import ontology relation helpers from shared/ontology-relations, not the Foundry feature model"));
  assert(errors.includes("apps/foundry-web/src/app/Example.ts: App shell must import ontology relation helpers from shared/ontology-relations, not the Ontology feature model"));
  assert(errors.includes("apps/foundry-web/src/app/Example.ts: import shared model helpers directly from apps/foundry-web/src/shared/*-model.ts, not ../features/action-types/model"));
  assert(errors.includes("apps/foundry-web/src/app/Example.ts: import shared model helpers directly from apps/foundry-web/src/shared/*-model.ts, not ../features/foundry/model"));
  assert(errors.includes("apps/foundry-web/src/app/Example.ts: import shared model helpers directly from apps/foundry-web/src/shared/*-model.ts, not ../features/ontology/model"));
});

test("checkFoundryPlatformFrontendContract rejects ontology relation helpers from feature models in app hooks", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/hooks/useExample.ts",
    [
      'import { actionOntologyObjectTypes } from "../../features/action-types/model";',
      'import { objectTypeMatchesEndpoint, isRelatedLink } from "../../features/foundry/model";',
      'import { objectSampleCount } from "../../features/ontology/model";'
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/app/hooks/useExample.ts: App shell must import ontology relation helpers from shared/ontology-relations, not the Action Types feature model"));
  assert(errors.includes("apps/foundry-web/src/app/hooks/useExample.ts: App shell must import ontology relation helpers from shared/ontology-relations, not the Foundry feature model"));
  assert(errors.includes("apps/foundry-web/src/app/hooks/useExample.ts: App shell must import ontology relation helpers from shared/ontology-relations, not the Ontology feature model"));
  assert(errors.includes("apps/foundry-web/src/app/hooks/useExample.ts: import shared model helpers directly from apps/foundry-web/src/shared/*-model.ts, not ../../features/action-types/model"));
  assert(errors.includes("apps/foundry-web/src/app/hooks/useExample.ts: import shared model helpers directly from apps/foundry-web/src/shared/*-model.ts, not ../../features/foundry/model"));
  assert(errors.includes("apps/foundry-web/src/app/hooks/useExample.ts: import shared model helpers directly from apps/foundry-web/src/shared/*-model.ts, not ../../features/ontology/model"));
});

test("checkFoundryPlatformFrontendContract accepts shared ontology relation helpers in the app shell", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/Example.ts",
    [
      "import {",
      "  actionOntologyObjectTypes,",
      "  isRelatedLink,",
      "  objectSampleCount,",
      "  objectTypeMatchesEndpoint",
      '} from "../shared/ontology-relations";'
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects Marketplace install partial refresh wiring", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await refreshOntologyManager(); }",
      "onInstalled: () => void handleMarketplaceInstalled()",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));'
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/app/App.tsx: Marketplace install completion must trigger a full runtime refresh through load()"));
  assert(errors.includes("apps/foundry-web/src/app/App.tsx: Foundry shell must pass the Marketplace install refresh handler through the section renderer context"));
  assert(errors.includes("apps/foundry-web/src/app/App.tsx: Marketplace install completion must not only refresh the ontology manager"));
  assert(errors.includes("apps/foundry-web/src/app/App.tsx: Foundry shell must pass handleMarketplaceInstalled directly so Marketplace can await refresh completion"));
});

test("checkFoundryPlatformFrontendContract rejects unbounded Marketplace refreshes", () => {
  const viewErrors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/marketplace/useMarketplaceController.tsx",
    [
      "MarketplaceCatalogResponse",
      "MarketplaceInstallationResponse",
      "FoundryConfigDraftsResponse"
    ].join("\n"),
    viewErrors
  );

  assert(viewErrors.includes("apps/foundry-web/src/features/marketplace/useMarketplaceController.tsx: Marketplace view must delegate directory loading and cancel superseded refreshes (loadMarketplaceCatalogPages)"));
  assert(viewErrors.includes("apps/foundry-web/src/features/marketplace/useMarketplaceController.tsx: Marketplace view must delegate directory loading and cancel superseded refreshes (cancelMarketplaceLoad)"));
  assert(viewErrors.includes("apps/foundry-web/src/features/marketplace/useMarketplaceController.tsx: Marketplace view must delegate directory loading and cancel superseded refreshes (marketplaceLoadAbortRef.current = null)"));

  const clientErrors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/marketplace/services/marketplaceCatalogClient.ts",
    [
      "const seenCursors = new Set();",
      "while (cursor) {}"
    ].join("\n"),
    clientErrors
  );

  assert(clientErrors.includes("apps/foundry-web/src/features/marketplace/services/marketplaceCatalogClient.ts: Marketplace installation directory client must enforce bounded cancellable cursor traversal (collectCursorPages)"));
  assert(clientErrors.includes("apps/foundry-web/src/features/marketplace/services/marketplaceCatalogClient.ts: Marketplace installation directory client must enforce bounded cancellable cursor traversal (MARKETPLACE_INSTALLATION_MAX_ITEMS = 100_000)"));
  assert(clientErrors.includes("apps/foundry-web/src/features/marketplace/services/marketplaceCatalogClient.ts: Marketplace installation directory client must use the shared cursor paginator (const seenCursors)"));
  assert(clientErrors.includes("apps/foundry-web/src/features/marketplace/services/marketplaceCatalogClient.ts: Marketplace installation directory client must use the shared cursor paginator (while (cursor))"));
});

test("checkFoundryPlatformFrontendContract rejects fixed-window Developer Console fanout", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/developer-console/developerConsoleClient.ts",
    [
      'apiGet<PlatformProjectListResponse>("/api/projects?limit=100", { signal });',
      "Promise.allSettled(projects.map((project) => load(project)))"
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/developer-console/developerConsoleClient.ts: Developer Console catalog loading must page projects, bound fanout, and propagate cancellation (collectCursorPages)"));
  assert(errors.includes("apps/foundry-web/src/features/developer-console/developerConsoleClient.ts: Developer Console catalog loading must page projects, bound fanout, and propagate cancellation (DEVELOPER_CONSOLE_PROJECT_CONCURRENCY = 8)"));
  assert(errors.includes('apps/foundry-web/src/features/developer-console/developerConsoleClient.ts: Developer Console must not use a fixed project window or unbounded project fanout (apiGet<PlatformProjectListResponse>("/api/projects?limit=100")'));
  assert(errors.includes("apps/foundry-web/src/features/developer-console/developerConsoleClient.ts: Developer Console must not use a fixed project window or unbounded project fanout (Promise.allSettled(projects.map)"));
});

test("checkFoundryPlatformFrontendContract accepts the official OAuth heading but rejects unscoped terminology", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/i18n/locales/en-US/developer-console.ts",
    [
      '"developerConsole.detail.oauthScopes": "OAuth & scopes"',
      '"developerConsole.oauth.unscoped": "Unscoped"'
    ].join("\n"),
    errors
  );

  assert(!errors.includes('apps/foundry-web/src/i18n/locales/en-US/developer-console.ts: Developer Console must use Palantir restriction terminology instead of conflating restrictions with scopes ("OAuth & scopes")'));
  assert(errors.includes('apps/foundry-web/src/i18n/locales/en-US/developer-console.ts: Developer Console must use Palantir restriction terminology instead of conflating restrictions with scopes ("Unscoped")'));
});

test("checkFoundryPlatformFrontendContract rejects hard-coded Simulation planning chrome", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/simulation/SimulationSystemDraftPlanningPanel.tsx",
    "export function Panel() { return <><h2>Planning readiness</h2><strong>Suggested action</strong></>; }",
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/simulation/SimulationSystemDraftPlanningPanel.tsx: Control Panel simulation planning chrome must use locale keys instead of English UI literals (>Planning readiness<)"));
  assert(errors.includes("apps/foundry-web/src/features/simulation/SimulationSystemDraftPlanningPanel.tsx: Control Panel simulation planning chrome must use locale keys instead of English UI literals (>Suggested action<)"));
});

test("checkFoundryPlatformFrontendContract requires the Simulation planning locale contract", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/i18n/locales/en-US/control-panel.ts",
    '"controlPanel.simulationPlanning.title": "Simulation planning"',
    errors
  );

  assert(errors.includes('apps/foundry-web/src/i18n/locales/en-US/control-panel.ts: Control Panel simulation planning must keep a complete locale-owned presentation contract ("controlPanel.simulationPlanning.actionUpgradeFixtures")'));
  assert(errors.includes('apps/foundry-web/src/i18n/locales/en-US/control-panel.ts: Control Panel simulation planning must keep a complete locale-owned presentation contract ("controlPanel.simulationPlanning.regressionPolicy")'));
});

test("checkFoundryPlatformFrontendContract rejects feature imports from public marketing routes", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/PublicMarketingRoutes.ts",
    'import { marketingProductPageFromSlug } from "../features/marketing-home/marketingProducts";',
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/app/PublicMarketingRoutes.ts: public marketing route detection must not import feature modules into the app shell",
    "apps/foundry-web/src/app/PublicMarketingRoutes.ts: public marketing route detection must use the shared marketing route model"
  ]);
});

test("checkFoundryPlatformFrontendContract accepts shared public marketing route model", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/PublicMarketingRoutes.ts",
    'import { marketingProductPageFromSlug } from "../shared/marketing-routes";',
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects Agent Studio diagnostic imports from layout", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/components/layout/InspectorPane.tsx",
    'import { parseAgentDiagnosticProgressActionExecutionPacket } from "../../features/agent-studio/model/agentStudioDiagnosticFocus";',
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/components/layout/InspectorPane.tsx: Inspector layout must import Agent Studio diagnostic protocol from shared/agent-studio-diagnostic-focus, not the Agent Studio feature"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects feature-owned ObjectPreviewDock styles", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/components/layout/ObjectPreviewDock.tsx",
    'import "../../features/assist/preview/ObjectPreviewDock.css";',
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/components/layout/ObjectPreviewDock.tsx: Object preview dock layout styles must live under styles/layout, not the Assist feature"
  ]);
});

test("checkFoundryPlatformFrontendContract rejects Assist bundling ObjectPreviewDock layout styles", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/assist/RuntimeAssistDrawer.css",
    '@import "./preview/ObjectPreviewDock.css";',
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/assist/RuntimeAssistDrawer.css: Assist drawer styles must not bundle ObjectPreviewDock layout styles"
  ]);
});

test("checkFoundryPlatformFrontendContract keeps Agent Studio diagnostic protocol out of the generic shared chunk", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/vite.config.ts",
    [
      'normalizedId.endsWith("/apps/foundry-web/src/shared/agent-studio-diagnostic-focus.ts")',
      'normalizedId.endsWith("/apps/foundry-web/src/shared/agent-studio-diagnostic-payload.ts")',
      'return "app-agent-diagnostic-runtime";',
      "notepad-document-runtime",
      "vendor-notepad-collaboration",
      "vendor-notepad-editor",
      "vendor-maplibre"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects missing Agent Studio diagnostic protocol chunking", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/vite.config.ts",
    [
      'normalizedId.endsWith("/apps/foundry-web/src/shared/agent-studio-diagnostic-focus.ts")',
      'if (normalizedId.includes("/apps/foundry-web/src/shared/")) {',
      'return "app-shared-runtime";',
      "notepad-document-runtime",
      "vendor-notepad-collaboration",
      "vendor-notepad-editor",
      "vendor-maplibre"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/vite.config.ts: Agent Studio diagnostic protocol must stay out of the generic app-shared runtime chunk (agent-studio-diagnostic-payload.ts)",
    "apps/foundry-web/vite.config.ts: Agent Studio diagnostic protocol must stay out of the generic app-shared runtime chunk (app-agent-diagnostic-runtime)"
  ]);
});

test("checkFoundryPlatformFrontendContract accepts dedicated heavy feature chunks and lazy Workshop maps", () => {
  const configErrors = [];
  const workshopErrors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/vite.config.ts",
    [
      "agent-studio-diagnostic-focus.ts",
      "agent-studio-diagnostic-payload.ts",
      "app-agent-diagnostic-runtime",
      "notepad-document-runtime",
      "vendor-notepad-collaboration",
      "vendor-notepad-editor",
      "vendor-maplibre"
    ].join("\n"),
    configErrors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/workshop/components/WorkshopWidgets.tsx",
    'const WorkshopMapWidget = lazy(() => import("./WorkshopMapWidget").then((module) => ({ default: module.WorkshopMapWidget })));',
    workshopErrors
  );

  assert.deepEqual(configErrors, []);
  assert.deepEqual(workshopErrors, []);
});

test("checkFoundryPlatformFrontendContract rejects collapsed heavy feature chunks and static Workshop maps", () => {
  const configErrors = [];
  const workshopErrors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/vite.config.ts",
    [
      "agent-studio-diagnostic-focus.ts",
      "agent-studio-diagnostic-payload.ts",
      "app-agent-diagnostic-runtime"
    ].join("\n"),
    configErrors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/workshop/components/WorkshopWidgets.tsx",
    'import { WorkshopMapWidget } from "./WorkshopMapWidget";',
    workshopErrors
  );

  assert.equal(configErrors.length, 4);
  assert.deepEqual(workshopErrors, [
    "apps/foundry-web/src/features/workshop/components/WorkshopWidgets.tsx: Workshop map runtime must load only when a map widget is rendered",
    "apps/foundry-web/src/features/workshop/components/WorkshopWidgets.tsx: Workshop map runtime must not be a static route dependency"
  ]);
});

test("checkFoundryPlatformFrontendContract accepts interaction-scoped Pipeline editors and deployment UI", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/pipeline/view/PipelineBuilderAppView.tsx",
    [
      'import { lazy, Suspense } from "react";',
      'const PipelineBuilderGraphContent = lazy(() => import("./PipelineBuilderGraphContent"));',
      'const PipelineBuilderOverlays = lazy(() => import("./PipelineBuilderOverlays"));'
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/pipeline/view/PipelineBuilderGraphContent.tsx",
    [
      'import { lazy, Suspense } from "react";',
      'const JoinEditor = lazy(() => import("../join/JoinEditor"));',
      'const ModelBatchInferenceEditor = lazy(() => import("../model-inference/ModelBatchInferenceEditor"));',
      'const TransformEditor = lazy(() => import("../transform/TransformEditor"));',
      "function PipelineInteractionLoading() {}"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/pipeline/panels/PipelineOutputsPanel.tsx",
    'import { lazy, Suspense } from "react"; const PipelineDeployPanel = lazy(() => import("./PipelineDeployPanel"));',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/pipeline/panels/RunsTable.tsx",
    'import { pipelineDeploymentScopeSummary } from "./pipelineDeploymentPresentation";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/pipeline/panels/PipelineDeployPanel.tsx",
    'import { pipelineDeploymentScopeSummary } from "./pipelineDeploymentPresentation"; import "./styles/PipelineDeployPanel.css";',
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract preserves deferred heavy route surfaces", () => {
  const cases = [
    ["apps/foundry-web/src/features/notepad/Notepad.tsx", ["./editor/NotepadEditor", "./ai/NotepadAiCompanion"]],
    ["apps/foundry-web/src/features/agent-studio/AgentStudio.tsx", ["./home/AgentStudioHome", "./editor/AgentStudioEditor", "./wizard/AgentStudioWizard"]],
    ["apps/foundry-web/src/features/aip-logic/AipLogic.tsx", ["./builder/LogicBuilder"]],
    ["apps/foundry-web/src/features/data-connection/DataConnectionApp.tsx", ["./panels/SourceLivePage", "./panels/SyncPlanner"]]
  ];
  for (const [file, modulePaths] of cases) {
    const errors = [];
    checkFoundryPlatformFrontendContract(
      file,
      ['import { lazy, Suspense } from "react";', ...modulePaths.map((modulePath) => `const Surface = lazy(() => import("${modulePath}"));`)].join("\n"),
      errors
    );
    assert.deepEqual(errors.filter((error) => error.includes("heavy route surface")), []);
  }
});

test("checkFoundryPlatformFrontendContract rejects eager heavy route surfaces", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/aip-logic/AipLogic.tsx",
    'import { LogicBuilder } from "./builder/LogicBuilder";',
    errors
  );
  assert.deepEqual(errors.filter((error) => error.includes("heavy route surface")), [
    "apps/foundry-web/src/features/aip-logic/AipLogic.tsx: heavy route surfaces must render behind Suspense boundaries",
    "apps/foundry-web/src/features/aip-logic/AipLogic.tsx: heavy route surface must load on demand (./builder/LogicBuilder)",
    "apps/foundry-web/src/features/aip-logic/AipLogic.tsx: heavy route surface must not return to the entry chunk (LogicBuilder)"
  ]);
});

test("checkFoundryPlatformFrontendContract preserves deferred secondary interaction surfaces", () => {
  const cases = [
    ["apps/foundry-web/src/features/notepad/editor/NotepadEditorDialogs.tsx", ["./NotepadEditorDocumentDialogs", "./NotepadEditorFormattingDialogs"]],
    ["apps/foundry-web/src/features/control-panel/long-turn-memory/LongTurnMemoryPanel.tsx", ["./LongTurnMemoryAgentStudioSurface", "./LongTurnMemoryDialogLayer"]],
    ["apps/foundry-web/src/features/agent-studio/editor/AgentStudioEditor.tsx", ["./AgentEvaluationPanel", "./AgentMonitoringPanel", "./AgentSessionLogsPanel", "./AgentUsagePanel"]],
    ["apps/foundry-web/src/features/aip-logic/builder/LogicBuilderSecondarySurfaces.tsx", ["./LogicBuilderPublishSuccess", "./usage/LogicUsagePanel", "./versions/LogicVersionHistoryPanel"]],
    ["apps/foundry-web/src/features/workflow-lineage/app/WorkflowLineageApp.tsx", ["../integrations/marketplace/WorkflowLineageMarketplacePanel", "../graph/color/WorkflowLineageNodeColorMenu", "../panels/WorkflowLineageResourceSearchPopover", "../integrations/run-history/WorkflowLineageRunHistoryPanel", "../security/WorkflowLineageSecurityAnalysisDialog"]]
  ];
  for (const [file, modulePaths] of cases) {
    const errors = [];
    checkFoundryPlatformFrontendContract(
      file,
      ['import { lazy, Suspense } from "react";', ...modulePaths.map((modulePath) => `const Surface = lazy(() => import("${modulePath}"));`)].join("\n"),
      errors
    );
    assert.deepEqual(errors.filter((error) => error.includes("secondary interaction surface")), []);
  }
});

test("checkFoundryPlatformFrontendContract rejects eager secondary interaction surfaces", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/agent-studio/editor/AgentStudioEditor.tsx",
    'import { AgentUsagePanel } from "./AgentUsagePanel";',
    errors
  );
  assert.ok(errors.some((error) => error.includes("secondary interaction surfaces must render behind Suspense")));
  assert.ok(errors.some((error) => error.includes("secondary interaction surface must load on demand (./AgentUsagePanel)")));
  assert.ok(errors.some((error) => error.includes("secondary interaction surface must not return to the parent chunk (AgentUsagePanel)")));
});

test("checkFoundryPlatformFrontendContract rejects eager Pipeline interaction editors", () => {
  const routeErrors = [];
  const graphErrors = [];
  const outputErrors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/pipeline/view/PipelineBuilderAppView.tsx",
    [
      'import { PipelineBuilderGraphContent } from "./PipelineBuilderGraphContent";',
      'import { PipelineBuilderOverlays } from "./PipelineBuilderOverlays";'
    ].join("\n"),
    routeErrors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/pipeline/view/PipelineBuilderGraphContent.tsx",
    [
      'import { JoinEditor } from "../join/JoinEditor";',
      'import { ModelBatchInferenceEditor } from "../model-inference/ModelBatchInferenceEditor";',
      'import { TransformEditor } from "../transform/TransformEditor";'
    ].join("\n"),
    graphErrors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/pipeline/panels/PipelineOutputsPanel.tsx",
    'import { PipelineDeployPanel } from "./PipelineDeployPanel";',
    outputErrors
  );

  assert.equal(routeErrors.length, 4);
  assert.equal(graphErrors.length, 5);
  assert.deepEqual(outputErrors, [
    "apps/foundry-web/src/features/pipeline/panels/PipelineOutputsPanel.tsx: Pipeline deployment UI must load only when deploy mode opens",
    "apps/foundry-web/src/features/pipeline/panels/PipelineOutputsPanel.tsx: Pipeline deployment UI must not be a static output-panel dependency"
  ]);
});

test("non-Workshop frontend runtimes use the lightweight Workshop resource identity contract", () => {
  const acceptedErrors = [];
  const rejectedErrors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/operational-app/model/operationalApplication.ts",
    'import { WORKSHOP_RESOURCE_TYPE } from "#shared/workshop-resource";',
    acceptedErrors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/operational-app/model/operationalApplication.ts",
    'import { WORKSHOP_RESOURCE_TYPE } from "#shared/workshop";',
    rejectedErrors
  );

  assert.deepEqual(acceptedErrors, []);
  assert.deepEqual(rejectedErrors, [
    "apps/foundry-web/src/features/operational-app/model/operationalApplication.ts: non-Workshop frontend runtimes must import the lightweight #shared/workshop-resource identity contract"
  ]);
});

test("checkFoundryPlatformFrontendContract accepts deferred Contour views, interactions, result controls, and workspace-owned styles", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourWorkspacePrimaryBoards.tsx",
    [
      'import { lazy, Suspense, type ComponentProps } from "react";',
      'import type { ContourWorkspacePrimaryBoardViews } from "./ContourWorkspacePrimaryBoardViews";',
      'const DeferredViews = lazy(() => import("./ContourWorkspacePrimaryBoardViews"));',
      "const source = ContourWorkspaceSourceCard;",
      "const overview = ContourWorkspacePathOverview;",
      "function contourPrimaryBoardViewRequested() {}"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourWorkspacePrimaryBoardViews.tsx",
    [
      'import { lazy, Suspense } from "react";',
      'const Calculation = lazy(() => import("./ContourCalculationBoard"));',
      'const Distribution = lazy(() => import("./ContourDistributionBoard"));',
      'const Histogram = lazy(() => import("./ContourHistogramBoard"));',
      'const MultiColumn = lazy(() => import("./ContourMultiColumnEditorBoard"));',
      'const Summary = lazy(() => import("./ContourSummaryBoardViews"));',
      'const Chart = lazy(() => import("./ContourChartDashboardBoardViews"));',
      'const Grid = lazy(() => import("./ContourGridBoardViews"));',
      'const Visualization = lazy(() => import("./ContourVisualizationBoardViews"));',
      'const Aggregation = lazy(() => import("./ContourAggregationBoardViews"));',
      "const fallback = ContourBoardInsertionLoading;",
      "const { renderShell = true } = props;",
      "const shell = renderShell ? source : null;"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourSummaryBoardViews.tsx",
    "export function ContourSummaryBoard() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourChartDashboardBoardViews.tsx",
    "export function ContourChartBoard() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourGridBoardViews.tsx",
    "export function ContourGridBoard() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourVisualizationBoardViews.tsx",
    "export function ContourHeatmapBoard() {} export function ContourPieBoard() {} export function ContourMapBoard() {} export function ContourTimeSeriesBoard() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourAggregationBoardViews.tsx",
    "export function ContourGroupByBoard() {} export function ContourPivotTableBoard() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourWorkspaceResultDataBars.tsx",
    [
      'import { lazy, Suspense } from "react";',
      'const DeferredResults = lazy(() => import("./ContourWorkspaceBoardResultDataBars"));',
      "function ContourWorkspaceSourceResultBar() {}",
      "function contourResultDataViewRequested() {}"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/AnalysisView.css",
    '@import "./styles/analysis-explorer.css"; @import "./styles/contour-home-dialogs.css"; @import "./styles/contour-home-responsive.css";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourAnalysisWorkspace.tsx",
    [
      'import { Suspense } from "react";',
      'import { useContourWorkspaceDerivedTables } from "../hooks/useContourWorkspaceDerivedTables";',
      'import { contourSecondaryBoardViewRequested } from "../models/ContourSecondaryBoardDemandModel";',
      'import { contourTransformBoardViewRequested } from "../models/ContourTransformBoardDemandModel";',
      'import "../ContourAnalysisWorkspace.css";',
      'const JoinBoard = lazy(() => import("./ContourJoinPanels"));',
      'const SecondaryBoards = lazy(() => import("./ContourWorkspaceSecondaryBoards"));',
      'const TransformBoards = lazy(() => import("./ContourWorkspaceTransformBoards"));',
      "const fallback = ContourBoardInsertionLoading;",
      "const loading = <Suspense />;"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourWorkspaceTransformBoards.tsx",
    [
      'import { ContourTextBoard } from "./lazyContourTransformBoards";',
      "const views = <><ContourCombineColumnsBoard /><ContourDuplicateColumnBoard /><ContourExportBoard /><ContourExpressionBoard /><ContourMacroBoard /><ContourObfuscateBoard /><ContourRemoveColumnsBoard /><ContourRemoveDuplicatesBoard /><ContourRenameColumnsBoard /><ContourReorderColumnsBoard /><ContourSortRowsBoard /><ContourSplitColumnBoard /><ContourTextBoard /><ContourUngroupRowsBoard /><ContourUnionRowsBoard /><ContourUnpivotColumnsBoard /></>;"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/lazyContourTransformBoards.ts",
    [
      'import { lazy } from "react";',
      "const Board = lazy(async () => ({}));",
      'import("./ContourCombineColumnsBoard")',
      'import("./ContourDuplicateColumnBoard")',
      'import("./ContourExportBoard")',
      'import("./ContourExpressionBoard")',
      'import("./ContourMacroBoard")',
      'import("./ContourObfuscateBoard")',
      'import("./ContourRemoveColumnsBoard")',
      'import("./ContourRemoveDuplicatesBoard")',
      'import("./ContourRenameColumnsBoard")',
      'import("./ContourReorderColumnsBoard")',
      'import("./ContourSortRowsBoard")',
      'import("./ContourSplitColumnBoard")',
      'import("./ContourTextBoard")',
      'import("./ContourUngroupRowsBoard")',
      'import("./ContourUnionRowsBoard")',
      'import("./ContourUnpivotColumnsBoard")'
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/models/ContourTextModel.ts",
    "export function contourTextValue() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourTextBoard.tsx",
    'import { contourTextValue } from "../models/ContourTextModel";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/models/ContourExpressionModel.ts",
    "export function contourExpressionTable() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourExpressionBoard.tsx",
    'import { contourExpressionTable } from "../models/ContourExpressionModel";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/hooks/useContourWorkspaceDerivedTables.ts",
    [
      "contourProjectedMultiColumnTable(table);",
      "buildContourJoinedTable(table);",
      "contourExpressionTable(table);",
      "contourRemoveDuplicatesTable(table);",
      "const analysisResultTable = table;"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/models/ContourSecondaryBoardDemandModel.ts",
    "export function contourSecondaryBoardViewRequested() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/models/ContourTransformBoardDemandModel.ts",
    "export function contourTransformBoardViewRequested() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourWorkspaceOverlays.tsx",
    'import { Suspense } from "react"; const Picker = lazy(() => import("./ContourJoinDatasetPicker"));',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourJoinPanels.tsx",
    "export function ContourJoinBoard() {}",
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects eager Contour view catalogs, result controls, and workspace styles", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourWorkspacePrimaryBoards.tsx",
    'import { ContourWorkspacePrimaryBoardViews } from "./ContourWorkspacePrimaryBoardViews";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourWorkspacePrimaryBoardViews.tsx",
    [
      'import { ContourHistogramBoard } from "./ContourHistogramBoard";',
      'import { ContourSummaryBoard } from "./ContourSummaryBoardViews";',
      "export function ContourSummaryBoard() {}"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourSummaryBoardViews.tsx",
    'import { ContourChartBoard } from "./ContourChartDashboardBoardViews";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourWorkspaceResultDataBars.tsx",
    'import { ContourWorkspaceBoardResultDataBars } from "./ContourWorkspaceBoardResultDataBars";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/AnalysisView.css",
    '@import "./styles/contour-workspace-shell.css"; @import "./styles/contour-responsive.css";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourAnalysisWorkspace.tsx",
    [
      'import { ContourWorkspacePrimaryBoardViews } from "./ContourWorkspacePrimaryBoardViews";',
      'import { ContourWorkspaceBoardResultDataBars } from "./ContourWorkspaceBoardResultDataBars";',
      'import { ContourWorkspaceSecondaryBoards } from "./ContourWorkspaceSecondaryBoards";',
      'import { ContourWorkspaceTransformBoards } from "./ContourWorkspaceTransformBoards";',
      'import { ContourTextBoard as LazyContourTextBoard } from "./lazyContourTransformBoards";',
      'import { ContourTextBoard } from "./ContourTextBoard";',
      "const transform = <ContourTextBoard />;",
      "export function ContourAnalysisWorkspace() {}"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourWorkspaceTransformBoards.tsx",
    'import { ContourTextBoard } from "./ContourTextBoard";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/models/ContourSecondaryBoardDemandModel.ts",
    'import { Button } from "@blueprintjs/core";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/models/ContourTransformBoardDemandModel.ts",
    'import { Button } from "@blueprintjs/core";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/lazyContourTransformBoards.ts",
    'import { ContourTextBoard } from "./ContourTextBoard";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/models/ContourTextModel.ts",
    'import { Button } from "@blueprintjs/core"; const view = <ContourTextBoard />;',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourTextBoard.tsx",
    "export function ContourTextBoard() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/models/ContourExpressionModel.ts",
    'import { Button } from "@blueprintjs/core";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourExpressionBoard.tsx",
    "export function ContourExpressionBoard() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourWorkspaceOverlays.tsx",
    'import { ContourJoinDatasetPicker } from "./ContourJoinDatasetPicker";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/components/ContourJoinPanels.tsx",
    "export function ContourJoinDatasetPicker() {}",
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourWorkspacePrimaryBoards.tsx: Contour primary board view catalog must not return to the source-only workspace graph"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourWorkspacePrimaryBoardViews.tsx: optional Contour boards must not return to the deferred primary view catalog"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourWorkspacePrimaryBoardViews.tsx: Contour primary board families must not collapse into the deferred catalog"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourWorkspacePrimaryBoardViews.tsx: Contour primary board implementations must remain owned by interaction families"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourSummaryBoardViews.tsx: Contour primary board family must own ContourSummaryBoard"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourSummaryBoardViews.tsx: Contour primary board families must remain independently loadable"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourWorkspaceResultDataBars.tsx: Contour board result and data controls must not return to the source-only workspace graph"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/AnalysisView.css: Analysis home must not preload Contour workspace styles (contour-workspace-shell.css)"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourAnalysisWorkspace.tsx: lazy Contour workspace must own its full workspace stylesheet"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourAnalysisWorkspace.tsx: Contour workspace composition must depend on lightweight shells, not deferred implementations (./ContourWorkspacePrimaryBoardViews)"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourAnalysisWorkspace.tsx: Contour workspace composition must delegate the derived table and result-handoff chain"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourAnalysisWorkspace.tsx: Contour secondary board implementations must not return to the source-only workspace graph"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourAnalysisWorkspace.tsx: Contour transform rendering must remain behind its source-only demand boundary"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourAnalysisWorkspace.tsx: lazy Contour transform boards must retain an in-canvas Suspense fallback"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourAnalysisWorkspace.tsx: Contour transform rendering must not return to the source-only workspace graph"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourAnalysisWorkspace.tsx: Contour transform view wiring must remain owned by the deferred renderer"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourAnalysisWorkspace.tsx: Contour transform implementations must not return to the default workspace graph"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourWorkspaceTransformBoards.tsx: Contour transform renderer must resolve implementations through the lazy interaction catalog"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourWorkspaceTransformBoards.tsx: Contour transform renderer must not statically import board implementations"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/lazyContourTransformBoards.ts: Contour transform board catalog must not statically import board implementations"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/models/ContourTextModel.ts: Contour transform model must remain UI-framework independent"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourTextBoard.tsx: Contour transform board must delegate state and table logic to its pure model (../models/ContourTextModel)"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/models/ContourExpressionModel.ts: Contour transform model must remain UI-framework independent"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourExpressionBoard.tsx: Contour transform board must delegate state and table logic to its pure model (../models/ContourExpressionModel)"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/models/ContourSecondaryBoardDemandModel.ts: Contour board demand model must remain UI-framework independent"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/models/ContourTransformBoardDemandModel.ts: Contour board demand model must remain UI-framework independent"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourWorkspaceOverlays.tsx: Contour join dataset picker must not return to the default workspace graph"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/components/ContourJoinPanels.tsx: Contour join board and dataset picker must remain separate interaction modules"));
});

test("checkFoundryPlatformFrontendContract accepts interaction-scoped Control Panel views", () => {
  const errors = [];
  const deferredViews = [
    "../model-registry/ModelRegistry",
    "../long-turn-memory/LongTurnMemoryPanel",
    "../panels/ActionRegistryPanel",
    "../panels/ApprovalsPanel",
    "../panels/AuditLogPanel",
    "../panels/authentication/AuthenticationPanel",
    "../panels/CodeWorkbookProfilesPanel",
    "../panels/ContentSecurityPolicyPanel",
    "../panels/ContactInformationPanel",
    "../panels/DataConnectionGovernancePanel",
    "../panels/EmailSettingsPanel",
    "../panels/FoundrySuitePanel",
    "../panels/GovernanceOverviewPanel",
    "../panels/LogicGovernancePanel",
    "../panels/ModelingObjectivePanel",
    "../panels/NetworkEgressPanel",
    "../panels/ObjectDatabasesPanel",
    "../panels/permissions/OrganizationPermissionsPanel",
    "../panels/PersistencePanel",
    "../panels/PlatformExperiencePanel",
    "../panels/PluginRegistryPanel",
    "../panels/ResourceManagementPanel",
    "../panels/RuntimeCapabilitiesPanel",
    "../panels/service-accounts/ServiceAccountsPanel",
    "../panels/SessionManagementPanel",
    "../panels/SimulationPlanningPanel",
    "../panels/ToolboxRegistryPanel",
    "../panels/UserActivityMetricsPanel"
  ];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/shell/lazyControlPanelViews.ts",
    deferredViews.map((view, index) => `const View${index} = lazy(() => import("${view}"));`).join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/ControlPanel.tsx",
    [
      'import { Suspense } from "react";',
      'import { ControlPanelApprovals } from "./shell/lazyControlPanelViews";',
      'import type { CredentialWritePermissions } from "./model-registry/ModelRegistry";',
      'import { providerConnectionsForModels } from "./model-registry/ModelRegistryModel";',
      "export function ControlPanel() {}"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/ControlPanel.css",
    '@import "./styles/ControlPanelShell.css";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/long-turn-memory/LongTurnMemoryPanel.tsx",
    'import "./LongTurnMemory.css";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/model-registry/ModelRegistry.tsx",
    'import { providerDefaultsForKind } from "./ModelRegistryModel"; export function ModelRegistry() {}',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/vite.config.ts",
    [
      "agent-studio-diagnostic-focus.ts",
      "agent-studio-diagnostic-payload.ts",
      "app-agent-diagnostic-runtime",
      "notepad-document-runtime",
      "vendor-notepad-collaboration",
      "vendor-notepad-editor",
      "vendor-maplibre"
    ].join("\n"),
    errors
  );

  const boundaryErrors = errors.filter((error) => /non-default Control Panel|Control Panel view rendering|pure model-registry|Control Panel home must not preload Long Turn Memory|lazy Long Turn Memory|model-registry UI|model-registry state helper|Control Panel dynamic views/u.test(error));
  assert.deepEqual(boundaryErrors, []);
});

test("checkFoundryPlatformFrontendContract rejects eager Control Panel views and styles", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/shell/lazyControlPanelViews.ts",
    'const View = lazy(() => import("../panels/ApprovalsPanel"));',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/ControlPanel.tsx",
    [
      'import { ControlPanelApprovals } from "./panels/ApprovalsPanel";',
      'import { ControlPanelLongTurnMemory } from "./long-turn-memory/LongTurnMemoryPanel";',
      'import { ModelRegistry } from "./model-registry/ModelRegistry";',
      "export function ControlPanel() {}"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/ControlPanel.css",
    '@import "./long-turn-memory/LongTurnMemory.css";',
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/long-turn-memory/LongTurnMemoryPanel.tsx",
    "export function ControlPanelLongTurnMemory() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/model-registry/ModelRegistry.tsx",
    [
      "export function newRegisteredModel() {}",
      "export function newProviderConnection() {}",
      "export function providerConnectionsForModels() {}",
      "export function ModelRegistry() {}"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/vite.config.ts",
    [
      "agent-studio-diagnostic-focus.ts",
      "agent-studio-diagnostic-payload.ts",
      "app-agent-diagnostic-runtime",
      "notepad-document-runtime",
      "vendor-notepad-collaboration",
      "vendor-notepad-editor",
      "vendor-maplibre",
      "/control-panel/panels/",
      "/control-panel/model-registry/"
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/control-panel/ControlPanel.tsx: non-default Control Panel views must not return to the home route graph"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/ControlPanel.css: Control Panel home must not preload Long Turn Memory styles"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/long-turn-memory/LongTurnMemoryPanel.tsx: lazy Long Turn Memory view must own its stylesheet"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/model-registry/ModelRegistry.tsx: model-registry state helper must stay in ModelRegistryModel (providerConnectionsForModels)"));
  assert(errors.includes("apps/foundry-web/vite.config.ts: Control Panel dynamic views must not be collapsed by a directory-wide manual chunk (/control-panel/panels/)"));
});

test("checkFoundryPlatformFrontendContract rejects Control Panel root directory sprawl", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/LoosePanel.tsx",
    "export function LoosePanel() {}",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/ControlPanel.css",
    ".control-panel-loose-rule { display: block; }",
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/control-panel/LoosePanel.tsx: Control Panel root must only contain the feature entrypoint and stylesheet aggregator"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/ControlPanel.css: Control Panel root stylesheet must remain an import-only aggregator"));
});

test("checkFoundryPlatformFrontendContract rejects unscoped AI design JSON shell opens", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      "const WorkspaceBanner = lazy(() => import(\"../components/layout/WorkspaceBanner\"));",
      "onOpenDesignJson={() => window.open(withProjectIdQuery(\"/api/ai/design\", projectContext?.id), \"_blank\", \"noopener,noreferrer\")}"
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/app/App.tsx: App shell must not open project-scoped AI design JSON without an explicit project context (projectScopedDesignJsonPath(projectContext?.id))"));
  assert(errors.includes("apps/foundry-web/src/app/App.tsx: App shell must not open project-scoped AI design JSON without an explicit project context (canOpenDesignJson={Boolean(designJsonPath)})"));
  assert(errors.includes("apps/foundry-web/src/app/App.tsx: App shell must not pass an optional project id into the AI design JSON URL"));
});

test("checkFoundryPlatformFrontendContract accepts project-scoped AI design JSON shell opens", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await load(); }",
      "onInstalled: handleMarketplaceInstalled",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));',
      "const designJsonPath = projectScopedDesignJsonPath(projectContext?.id);",
      "canOpenDesignJson={Boolean(designJsonPath)}",
      "if (!designJsonPath) return;",
      "window.open(designJsonPath, \"_blank\", \"noopener,noreferrer\");"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects search result routing in the app shell", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await load(); }",
      "onInstalled: handleMarketplaceInstalled",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));',
      "type SearchResult = PlatformSearchResponse[\"results\"][number];",
      "const searchTargetSections: readonly SectionId[] = [\"overview\", \"files\"];",
      "function sectionForSearchResult(result: SearchResult): SectionId { return \"overview\"; }",
      "function selectionForSearchResult(result: SearchResult): Selection { return null; }",
      "function projectIdForSearchResult(result: SearchResult): string | null { return null; }"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/app/App.tsx: App shell search result routing must live in AppModel, not the shell component (type SearchResult = PlatformSearchResponse[\"results\"][number];)",
    "apps/foundry-web/src/app/App.tsx: App shell search result routing must live in AppModel, not the shell component (const searchTargetSections: readonly SectionId[])",
    "apps/foundry-web/src/app/App.tsx: App shell search result routing must live in AppModel, not the shell component (function sectionForSearchResult()",
    "apps/foundry-web/src/app/App.tsx: App shell search result routing must live in AppModel, not the shell component (function selectionForSearchResult()",
    "apps/foundry-web/src/app/App.tsx: App shell search result routing must live in AppModel, not the shell component (function projectIdForSearchResult()"
  ]);
});

test("checkFoundryPlatformFrontendContract accepts search result routing through AppModel", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await load(); }",
      "onInstalled: handleMarketplaceInstalled",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));',
      "sectionForSearchResult,",
      "selectionForSearchResult,",
      "projectIdForSearchResult,",
      "type SearchResult,"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects marketplace installation draft selection in the app shell", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await load(); }",
      "onInstalled: handleMarketplaceInstalled",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));',
      'import { draftObjectsFromWorkspace } from "../shared/foundry-draft-model";',
      "function marketplaceInstallationDraftIds() {}",
      "function marketplaceInstallationDraft() {}",
      "function marketplaceInstallationSelection() {}",
      "async function handleOpenMarketplaceInstallation() { marketplaceInstallationSelection(); }"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/app/App.tsx: App shell marketplace installation draft selection must load from MarketplaceInstallationModel on demand (../shared/foundry-draft-model)",
    "apps/foundry-web/src/app/App.tsx: App shell marketplace installation draft selection must load from MarketplaceInstallationModel on demand (function marketplaceInstallationDraftIds()",
    "apps/foundry-web/src/app/App.tsx: App shell marketplace installation draft selection must load from MarketplaceInstallationModel on demand (function marketplaceInstallationDraft()",
    "apps/foundry-web/src/app/App.tsx: App shell marketplace installation draft selection must load from MarketplaceInstallationModel on demand (function marketplaceInstallationSelection()",
    "apps/foundry-web/src/app/App.tsx: App shell must dynamically import MarketplaceInstallationModel when opening marketplace installations"
  ]);
});

test("checkFoundryPlatformFrontendContract accepts on-demand marketplace installation selection", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await load(); }",
      "onInstalled: handleMarketplaceInstalled",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));',
      "async function handleOpenMarketplaceInstallation() {",
      "  const { marketplaceInstallationSelection } = await import(\"./MarketplaceInstallationModel\");",
      "  marketplaceInstallationSelection();",
      "}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects static create-object-type runtime imports in the app shell", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await load(); }",
      "onInstalled: handleMarketplaceInstalled",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));',
      'async function handleOpenMarketplaceInstallation() { const model = await import("./MarketplaceInstallationModel"); }',
      'import { createObjectTypeInitialStateFromSelection } from "../shared/create-object-type-model";',
      "function handleSelect(nextSelection) {",
      "  if (nextSelection?.type === \"datasetObjectCreateRequest\") createObjectTypeInitialStateFromSelection(nextSelection);",
      "}"
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/app/App.tsx: App shell must load create-object-type runtime model on demand, not through a static runtime import"));
  assert(errors.includes("apps/foundry-web/src/app/App.tsx: App shell must dynamically import create-object-type initial state logic only for dataset object create selections"));
});

test("checkFoundryPlatformFrontendContract accepts on-demand create-object-type initial state loading", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/App.tsx",
    [
      "renderRegisteredSection",
      "PlatformAuthSessionResponse",
      "async function handleMarketplaceInstalled() { await load(); }",
      "onInstalled: handleMarketplaceInstalled",
      'const PublicMarketingApp = lazy(() => import("./PublicMarketingApp"));',
      'const InspectorPane = lazy(() => import("../components/layout/InspectorPane"));',
      'const ObjectPreviewDock = lazy(() => import("../components/layout/ObjectPreviewDock"));',
      'const ManagerNavigation = lazy(() => import("../components/layout/ManagerNavigation"));',
      'const WorkspaceBanner = lazy(() => import("../components/layout/WorkspaceBanner"));',
      'async function handleOpenMarketplaceInstallation() { const model = await import("./MarketplaceInstallationModel"); }',
      'import type { CreateObjectTypeInitialState } from "../shared/create-object-type-model";',
      "function handleSelect(nextSelection) {",
      "  if (nextSelection?.type === \"datasetObjectCreateRequest\") {",
      "    void import(\"../shared/create-object-type-model\").then(({ createObjectTypeInitialStateFromSelection }) => createObjectTypeInitialStateFromSelection(nextSelection));",
      "  }",
      "}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects ontology workspace logic in AppModel", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/AppModel.ts",
    [
      'import { withProjectResourceQuery } from "../shared/project-query";',
      'import { actionOntologyObjectTypes } from "../shared/ontology-relations";',
      "import type { FoundryConfigDraftAction } from \"../shared/types\";",
      "export function objectTypeDeletionImpact() {}",
      "export function draftMatchesProject() {}",
      "export function replaceDraftObjectsForProject() {}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/app/AppModel.ts: AppModel must stay shell-scoped; ontology workspace draft and deletion logic belongs in OntologyWorkspaceModel (../shared/ontology-relations)",
    "apps/foundry-web/src/app/AppModel.ts: AppModel must stay shell-scoped; ontology workspace draft and deletion logic belongs in OntologyWorkspaceModel (withProjectResourceQuery)",
    "apps/foundry-web/src/app/AppModel.ts: AppModel must stay shell-scoped; ontology workspace draft and deletion logic belongs in OntologyWorkspaceModel (FoundryConfigDraftAction)",
    "apps/foundry-web/src/app/AppModel.ts: AppModel must stay shell-scoped; ontology workspace draft and deletion logic belongs in OntologyWorkspaceModel (objectTypeDeletionImpact)",
    "apps/foundry-web/src/app/AppModel.ts: AppModel must stay shell-scoped; ontology workspace draft and deletion logic belongs in OntologyWorkspaceModel (draftMatchesProject)",
    "apps/foundry-web/src/app/AppModel.ts: AppModel must stay shell-scoped; ontology workspace draft and deletion logic belongs in OntologyWorkspaceModel (replaceDraftObjectsForProject)"
  ]);
});

test("checkFoundryPlatformFrontendContract accepts shell-scoped AppModel helpers", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/AppModel.ts",
    [
      'import { withProjectIdQuery } from "../shared/project-query";',
      'import { projectBindingFromUnknown } from "../shared/project-binding-model";',
      "export function emptyFoundryData() {}",
      "export function selectionProjectResourceScope() {}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects unscoped Foundry Config runtime workspace loads", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts",
    [
      "\"foundryConfig\"",
      "/api/assets/graph?limit=200",
      "core.asset-graph",
      "assetGraph",
      "const foundryConfig = await optionalGet<FoundryConfigWorkspaceResponse>(",
      "  hasRuntimeService(runtime, \"foundryConfig\"),",
      "  withProjectIdQuery(\"/api/foundry-config/workspace\", requestProjectId)",
      ");"
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts: Foundry runtime data hook must not load project-scoped Foundry Config workspace data without a project context (PROJECT_SCOPED_RUNTIME_DATA_DEPENDENCIES)"));
  assert(errors.includes("apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts: Foundry runtime data hook must not load project-scoped Foundry Config workspace data without a project context (hasRuntimeService(runtime, \"foundryConfig\") && Boolean(requestProjectId))"));
  assert(errors.includes("apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts: Foundry runtime data hook must not load project-scoped Foundry Config workspace data without a project context (if (!requestProjectId) return null;)"));
});

test("checkFoundryPlatformFrontendContract accepts project-scoped Foundry Config runtime workspace loads", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts",
    [
      "const PROJECT_SCOPED_RUNTIME_DATA_DEPENDENCIES = new Set<FoundryRuntimeDataDependency>([",
      "  \"foundryConfig\",",
      "  \"dataConnection\",",
      "  \"applicationRegistry\"",
      "]);",
      "/api/assets/graph?limit=200",
      "core.asset-graph",
      "assetGraph",
      "const foundryConfig = await optionalGet<FoundryConfigWorkspaceResponse>(",
      "  hasRuntimeService(runtime, \"foundryConfig\") && Boolean(requestProjectId),",
      "  withProjectIdQuery(\"/api/foundry-config/workspace\", requestProjectId)",
      ");",
      "const applicationRegistry = await optionalGet<FoundryData[\"applicationRegistry\"]>(",
      "  hasRuntimeService(runtime, \"applications\") && Boolean(requestProjectId),",
      "  withProjectIdQuery(\"/api/apps?limit=50\", requestProjectId)",
      ");",
      "const dataConnection = await optionalGet<FoundryData[\"dataConnection\"]>(",
      "  hasRuntimeService(runtime, \"dataConnection\") && Boolean(requestProjectId),",
      "  withProjectIdQuery(\"/api/data-connection\", requestProjectId)",
      ");",
      "if (!requestProjectId) return null;"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects unscoped application registry runtime loads", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts",
    [
      "const PROJECT_SCOPED_RUNTIME_DATA_DEPENDENCIES = new Set<FoundryRuntimeDataDependency>([",
      "  \"foundryConfig\",",
      "  \"dataConnection\"",
      "]);",
      "/api/assets/graph?limit=200",
      "core.asset-graph",
      "assetGraph",
      "hasRuntimeService(runtime, \"foundryConfig\") && Boolean(requestProjectId)",
      "if (!requestProjectId) return null;",
      "const applicationRegistry = await optionalGet<FoundryData[\"applicationRegistry\"]>(",
      "  hasRuntimeService(runtime, \"applications\"),",
      "  withProjectIdQuery(\"/api/apps?limit=50\", requestProjectId)",
      ");",
      "const dataConnection = await optionalGet<FoundryData[\"dataConnection\"]>(",
      "  hasRuntimeService(runtime, \"dataConnection\") && Boolean(requestProjectId),",
      "  withProjectIdQuery(\"/api/data-connection\", requestProjectId)",
      ");"
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts: Foundry runtime data hook must not load the project application registry without a project context (hasRuntimeService(runtime, \"applications\") && Boolean(requestProjectId))"));
});

test("checkFoundryPlatformFrontendContract accepts project-scoped application registry runtime loads", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts",
    [
      "const PROJECT_SCOPED_RUNTIME_DATA_DEPENDENCIES = new Set<FoundryRuntimeDataDependency>([",
      "  \"foundryConfig\",",
      "  \"dataConnection\",",
      "  \"applicationRegistry\"",
      "]);",
      "/api/assets/graph?limit=200",
      "core.asset-graph",
      "assetGraph",
      "hasRuntimeService(runtime, \"foundryConfig\") && Boolean(requestProjectId)",
      "if (!requestProjectId) return null;",
      "const applicationRegistry = await optionalGet<FoundryData[\"applicationRegistry\"]>(",
      "  hasRuntimeService(runtime, \"applications\") && Boolean(requestProjectId),",
      "  withProjectIdQuery(\"/api/apps?limit=50\", requestProjectId)",
      ");",
      "const dataConnection = await optionalGet<FoundryData[\"dataConnection\"]>(",
      "  hasRuntimeService(runtime, \"dataConnection\") && Boolean(requestProjectId),",
      "  withProjectIdQuery(\"/api/data-connection\", requestProjectId)",
      ");"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects unscoped Data Connection runtime loads", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts",
    [
      "const PROJECT_SCOPED_RUNTIME_DATA_DEPENDENCIES = new Set<FoundryRuntimeDataDependency>([",
      "  \"foundryConfig\",",
      "  \"applicationRegistry\"",
      "]);",
      "/api/assets/graph?limit=200",
      "core.asset-graph",
      "assetGraph",
      "hasRuntimeService(runtime, \"foundryConfig\") && Boolean(requestProjectId)",
      "hasRuntimeService(runtime, \"applications\") && Boolean(requestProjectId)",
      "if (!requestProjectId) return null;",
      "const dataConnection = await optionalGet<FoundryData[\"dataConnection\"]>(",
      "  hasRuntimeService(runtime, \"dataConnection\"),",
      "  withProjectIdQuery(\"/api/data-connection\", requestProjectId)",
      ");"
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts: Foundry runtime data hook must not load project-scoped Data Connection registries without a project context (PROJECT_SCOPED_RUNTIME_DATA_DEPENDENCIES includes \"dataConnection\")"));
  assert(errors.includes("apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts: Foundry runtime data hook must not load project-scoped Data Connection registries without a project context (hasRuntimeService(runtime, \"dataConnection\") && Boolean(requestProjectId))"));
});

test("checkFoundryPlatformFrontendContract rejects direct Control Panel Data Connection registry loads", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/NetworkEgressPanel.tsx",
    [
      "import { withProjectIdQuery } from \"../../../shared/project-query\";",
      "apiGet<DataConnectionRegistryResponse>(withProjectIdQuery(\"/api/data-connection\", projectId))"
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/control-panel/panels/NetworkEgressPanel.tsx: Control Panel panels must load Data Connection registries through loadProjectDataConnectionRegistry so missing project context cannot trigger an unscoped registry read"));
});

test("checkFoundryPlatformFrontendContract rejects Control Panel governance views without active project props", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/ControlPanel.tsx",
    [
      "function draftAipControlSettings() {}",
      "settings: draftAipControlSettings",
      "apiPost<AipLlmConnectionTestResponse>(\"/api/aip-control/llm/probe\"",
      "<ControlPanelLongTurnMemory projectId={projectId}",
      "<ControlPanelActionRegistry authSession={authSession} onNavigate={onNavigate} />",
      "<ControlPanelLogicGovernance authSession={authSession} onNavigate={onNavigate} />",
      "<ControlPanelToolboxRegistry authSession={authSession} onNavigate={onNavigate} />",
      "<ControlPanelModelingObjective models={models} />",
      "<ControlPanelRuntimeCapabilities authSession={authSession} />"
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/control-panel/ControlPanel.tsx: Control Panel runtime governance views must receive the active project scope (<ControlPanelActionRegistry authSession={authSession} projectId={projectId})"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/ControlPanel.tsx: Control Panel runtime governance views must receive the active project scope (<ControlPanelLogicGovernance authSession={authSession} projectId={projectId})"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/ControlPanel.tsx: Control Panel runtime governance views must receive the active project scope (<ControlPanelToolboxRegistry authSession={authSession} projectId={projectId})"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/ControlPanel.tsx: Control Panel runtime governance views must receive the active project scope (models={models}\n              projectId={projectId})"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/ControlPanel.tsx: Control Panel runtime governance views must receive the active project scope (<ControlPanelRuntimeCapabilities authSession={authSession} projectId={projectId})"));
});

test("checkFoundryPlatformFrontendContract rejects unscoped Control Panel governance registry reads", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/ActionRegistryPanel.tsx",
    [
      "apiGet<ActionTypeRegistryResponse>(\"/api/action-types\")",
      "apiGet<RuntimeCapabilitiesResponse>(\"/api/runtime/capabilities\")"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/ToolboxRegistryPanel.tsx",
    [
      "apiGet<ToolboxResponse>(\"/api/toolboxes\")",
      "apiGet<ActionTypeRegistryResponse>(\"/api/action-types\")",
      "apiGet<RuntimeCapabilitiesResponse>(\"/api/runtime/capabilities\")"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/LogicGovernancePanel.tsx",
    [
      "apiGet<LogicRegistryResponse>(\"/api/logic/functions\")",
      "apiGet<LogicRunsResponse>(\"/api/logic/runs?limit=50\")",
      "apiGet<LogicEvalRunsResponse>(\"/api/logic/eval-runs?limit=50\")"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/GovernanceOverviewPanel.tsx",
    [
      "loadProjectDataConnectionRegistry(projectId)",
      "apiGet<RuntimeCapabilitiesResponse>(\"/api/runtime/capabilities\")"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/RuntimeCapabilitiesPanel.tsx",
    "apiGet<RuntimeCapabilitiesResponse>(\"/api/runtime/capabilities?includeValidation=true\")",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/FoundrySuitePanel.tsx",
    [
      "loadProjectDataConnectionRegistry(projectId)",
      "apiGet<RuntimeCapabilitiesResponse>(\"/api/runtime/capabilities\")"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/ContentSecurityPolicyPanel.tsx",
    [
      "loadProjectDataConnectionRegistry(projectId)",
      "apiGet<RuntimeCapabilitiesResponse>(\"/api/runtime/capabilities\")"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/ModelingObjectivePanel.tsx",
    "apiGet<RuntimeCapabilitiesResponse>(\"/api/runtime/capabilities\")",
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/control-panel/panels/ActionRegistryPanel.tsx: Action Registry governance must not load project-sensitive registries without active project scope (apiGet<ActionTypeRegistryResponse>(\"/api/action-types\"))"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/panels/ToolboxRegistryPanel.tsx: Toolbox Registry governance must not load project-sensitive registries without active project scope (apiGet<RuntimeCapabilitiesResponse>(\"/api/runtime/capabilities\"))"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/panels/LogicGovernancePanel.tsx: Logic Governance must not load project-sensitive logic data without active project scope (apiGet<LogicEvalRunsResponse>(\"/api/logic/eval-runs?limit=50\"))"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/panels/GovernanceOverviewPanel.tsx: Governance Overview must not load runtime capabilities without active project scope"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/panels/RuntimeCapabilitiesPanel.tsx: Runtime Capabilities validation must not load business capabilities without active project scope"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/panels/FoundrySuitePanel.tsx: Foundry Suite must not load runtime capabilities without active project scope"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/panels/ContentSecurityPolicyPanel.tsx: Content Security Policy must not load runtime capabilities without active project scope"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/panels/ModelingObjectivePanel.tsx: Modeling Objective must not load runtime capabilities without active project scope"));
});

test("checkFoundryPlatformFrontendContract accepts project-scoped Control Panel governance registry reads", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/ActionRegistryPanel.tsx",
    [
      "projectId?: string | null",
      "withProjectIdQuery(\"/api/action-types\", projectId)",
      "withProjectIdQuery(\"/api/runtime/capabilities\", projectId)"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/ToolboxRegistryPanel.tsx",
    [
      "projectId?: string | null",
      "fetchToolboxRegistry()",
      "withProjectIdQuery(\"/api/action-types\", projectId)",
      "withProjectIdQuery(\"/api/runtime/capabilities\", projectId)"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/LogicGovernancePanel.tsx",
    [
      "projectId?: string | null",
      "withProjectIdQuery(\"/api/logic/functions\", projectId)",
      "withProjectIdQuery(\"/api/logic/runs?limit=50\", projectId)",
      "withProjectIdQuery(\"/api/logic/eval-runs?limit=50\", projectId)"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/GovernanceOverviewPanel.tsx",
    [
      "withProjectIdQuery(\"/api/runtime/capabilities\", projectId)",
      "loadProjectDataConnectionRegistry(projectId)"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/RuntimeCapabilitiesPanel.tsx",
    [
      "projectId?: string | null",
      "withProjectIdQuery(\"/api/runtime/capabilities?includeValidation=true\", projectId)"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/FoundrySuitePanel.tsx",
    [
      "projectId?: string | null",
      "withProjectIdQuery(\"/api/runtime/capabilities\", projectId)",
      "loadProjectDataConnectionRegistry(projectId)"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/ContentSecurityPolicyPanel.tsx",
    [
      "projectId?: string | null",
      "withProjectIdQuery(\"/api/runtime/capabilities\", projectId)",
      "loadProjectDataConnectionRegistry(projectId)"
    ].join("\n"),
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/ModelingObjectivePanel.tsx",
    [
      "projectId?: string | null",
      "withProjectIdQuery(\"/api/runtime/capabilities\", projectId)"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects Control Panel Resource Management per-project list reads", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/ResourceManagementPanel.tsx",
    [
      "import type { PlatformProjectListResponse, PlatformProjectResourceListResponse } from \"../../../shared/types\";",
      "const projectResult = await apiGet<PlatformProjectListResponse>(\"/api/projects?limit=200\");",
      "const encodedProjectId = encodeURIComponent(project.projectId);",
      "apiGet<PlatformProjectResourceListResponse>(`/api/projects/${encodedProjectId}/resources?limit=500`);"
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("Control Panel Resource Management must load inventory through the Resource Management summary contract")));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/panels/ResourceManagementPanel.tsx: Control Panel Resource Management must not rebuild inventory with per-project resource list reads (PlatformProjectListResponse)"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/panels/ResourceManagementPanel.tsx: Control Panel Resource Management must not rebuild inventory with per-project resource list reads (PlatformProjectResourceListResponse)"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/panels/ResourceManagementPanel.tsx: Control Panel Resource Management must not rebuild inventory with per-project resource list reads (/api/projects?limit=200)"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/panels/ResourceManagementPanel.tsx: Control Panel Resource Management must not rebuild inventory with per-project resource list reads (/api/projects/${encodedProjectId}/resources)"));
});

test("checkFoundryPlatformFrontendContract accepts Control Panel Resource Management summary loads", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/panels/ResourceManagementPanel.tsx",
    [
      "const summary = await apiGet<ResourceManagementSummaryResponse>(\"/api/resource-management/summary\");",
      "summary.resourceRows.forEach(({ project, resource }) => { entries.set(project.projectId, resource); });",
      "setProjects(summary.projectRecords);",
      "apiPatch<PlatformProjectResourceResponse>(`/api/projects/${encodeURIComponent(row.resource.projectId)}/resources/${encodeURIComponent(row.resource.resourceId)}`, { status: nextStatus });"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects Resource Management page per-project list fallbacks", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/resource-management/ResourceManagement.tsx",
    [
      "import type { PlatformProjectListResponse, PlatformProjectResourceListResponse } from \"../../shared/types\";",
      "const loadResourceInventoryFallback = useCallback(async () => {",
      "  const projectResult = await apiGet<PlatformProjectListResponse>(\"/api/projects?limit=200\");",
      "  const encodedProjectId = encodeURIComponent(project.projectId);",
      "  apiGet<PlatformProjectResourceListResponse>(`/api/projects/${encodedProjectId}/resources?limit=500`);",
      "});"
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("Resource Management page must load inventory through the Resource Management summary contract")));
  assert(errors.includes("apps/foundry-web/src/features/resource-management/ResourceManagement.tsx: Resource Management page must not fall back to per-project resource list reads (loadResourceInventoryFallback)"));
  assert(errors.includes("apps/foundry-web/src/features/resource-management/ResourceManagement.tsx: Resource Management page must not fall back to per-project resource list reads (PlatformProjectListResponse)"));
  assert(errors.includes("apps/foundry-web/src/features/resource-management/ResourceManagement.tsx: Resource Management page must not fall back to per-project resource list reads (PlatformProjectResourceListResponse)"));
  assert(errors.includes("apps/foundry-web/src/features/resource-management/ResourceManagement.tsx: Resource Management page must not fall back to per-project resource list reads (/api/projects?limit=200)"));
  assert(errors.includes("apps/foundry-web/src/features/resource-management/ResourceManagement.tsx: Resource Management page must not fall back to per-project resource list reads (/api/projects/${encodedProjectId}/resources)"));
});

test("checkFoundryPlatformFrontendContract accepts Resource Management page summary loads", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/resource-management/ResourceManagement.tsx",
    [
      "const summary = await apiGet<ResourceManagementSummaryResponse>(\"/api/resource-management/summary\");",
      "summary.resourceRows.forEach(({ project, resource }) => { entries.set(project.projectId, resource); });",
      "setInventoryProjects(summary.projectRecords);",
      "apiPatch<PlatformProjectResourceResponse>(`/api/projects/${encodeURIComponent(resourceAction.resource.projectId)}/resources/${encodeURIComponent(resourceAction.resource.resourceId)}`, { status: nextStatus });"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects Data Connection source wizard demo project defaults", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/data-connection/source-creation/useSourceCreationWizardController.ts",
    [
      "import { sourceProjectPickerItems } from \"./sourceCreationModel\";",
      "const projectItems = projectLocationItems.length ? projectLocationItems : sourceProjectPickerItems;",
      "const defaultProject = projectItems[0] ?? sourceProjectPickerItems[0];"
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("Data Connection source wizard project choices must use active project locations or an explicit project-required placeholder")));
  assert(errors.includes("apps/foundry-web/src/features/data-connection/source-creation/useSourceCreationWizardController.ts: Data Connection source wizard runtime defaults must not fall back to demo project picker items"));
});

test("checkFoundryPlatformFrontendContract accepts Data Connection source wizard project-required defaults", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/data-connection/source-creation/useSourceCreationWizardController.ts",
    [
      "import { sourceProjectPickerRuntimeItems } from \"./sourceCreationModel\";",
      "const projectItems = sourceProjectPickerRuntimeItems(projectLocationItems);",
      "const defaultProject = projectItems[0] ?? sourceProjectPickerRuntimeItems([])[0];",
      "if (!projectId) throw new Error(\"Project scope is required\");",
      "const request = sourceRequestFromWizard({ projectId });",
      "await createDataConnectionSource(request);"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects Data Connection picker helper demo defaults", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/data-connection/source-creation/sourceCreationModel.ts",
    [
      "export function filterSourceProjectPickerItems({ items = sourceProjectPickerItems }: { items?: SourceProjectPickerItem[] }) {",
      "  return items;",
      "}"
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/data-connection/source-creation/sourceCreationModel.ts: Data Connection source picker helpers must require explicit runtime project items instead of defaulting to demo project picker items"));
});

test("checkFoundryPlatformFrontendContract rejects source creation runtime demo project imports", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/data-connection/source-creation/SourceTypeCatalog.tsx",
    "import { sourceProjectPickerItems } from \"./sourceCreationModel\";",
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/data-connection/source-creation/SourceTypeCatalog.tsx: Data Connection source creation runtime files must not import demo project picker items"));
});

test("checkFoundryPlatformFrontendContract rejects source wizard project draft list scans", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/data-connection/source-creation/sourceWizardProjectDraftResource.ts",
    [
      "import type { PlatformProjectResourceListResponse } from \"../../../shared/types\";",
      "async function loadSourceWizardProjectDraftResources(projectId: string) {",
      "  return apiGet<PlatformProjectResourceListResponse>(`/api/projects/${encodeURIComponent(projectId)}/resources?limit=500`);",
      "}"
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("Data Connection source wizard project drafts must use the deterministic project resource id contract")));
  assert(errors.includes("apps/foundry-web/src/features/data-connection/source-creation/sourceWizardProjectDraftResource.ts: Data Connection source wizard project drafts must not scan project resource lists (PlatformProjectResourceListResponse)"));
  assert(errors.includes("apps/foundry-web/src/features/data-connection/source-creation/sourceWizardProjectDraftResource.ts: Data Connection source wizard project drafts must not scan project resource lists (loadSourceWizardProjectDraftResources)"));
  assert(errors.includes("apps/foundry-web/src/features/data-connection/source-creation/sourceWizardProjectDraftResource.ts: Data Connection source wizard project drafts must not scan project resource lists (resources?limit=)"));
});

test("checkFoundryPlatformFrontendContract accepts source wizard deterministic project draft resources", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/data-connection/source-creation/sourceWizardProjectDraftResource.ts",
    [
      "function sourceWizardProjectDraftResourcePath(request) {",
      "  return `/api/projects/${encodeURIComponent(request.projectId)}/resources/${encodeURIComponent(sourceWizardProjectDraftResourceId(request))}`;",
      "}",
      "const response = await apiGet<PlatformProjectResourceResponse>(sourceWizardProjectDraftResourcePath(request));",
      "const response = await apiPatch<PlatformProjectResourceResponse>(resourcePath, body);",
      "await apiDelete<PlatformProjectResourceResponse>(sourceWizardProjectDraftResourcePath({ projectId, sourceTypeId }), {});"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects Data Connection sync configuration list scans", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/data-connection/shared/sourceLiveSyncConfigurationResource.ts",
    [
      "import type { PlatformProjectResourceListResponse } from \"../../../shared/types\";",
      "async function loadSourceLiveSyncConfigurationResources(projectId: string) {",
      "  return apiGet<PlatformProjectResourceListResponse>(`/api/projects/${encodeURIComponent(projectId)}/resources?limit=500`);",
      "}"
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("Data Connection sync configurations must use the deterministic project resource id contract")));
  assert(errors.includes("apps/foundry-web/src/features/data-connection/shared/sourceLiveSyncConfigurationResource.ts: Data Connection sync configurations must not scan project resource lists (PlatformProjectResourceListResponse)"));
  assert(errors.includes("apps/foundry-web/src/features/data-connection/shared/sourceLiveSyncConfigurationResource.ts: Data Connection sync configurations must not scan project resource lists (loadSourceLiveSyncConfigurationResources)"));
  assert(errors.includes("apps/foundry-web/src/features/data-connection/shared/sourceLiveSyncConfigurationResource.ts: Data Connection sync configurations must not scan project resource lists (resources?limit=)"));
});

test("checkFoundryPlatformFrontendContract accepts deterministic Data Connection sync configuration resources", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/data-connection/shared/sourceLiveSyncConfigurationResource.ts",
    [
      "function sourceLiveSyncConfigurationResourcePath(request) {",
      "  return `/api/projects/${encodeURIComponent(request.projectId)}/resources/${encodeURIComponent(sourceLiveSyncConfigurationResourceId(request))}`;",
      "}",
      "const response = await apiGet<PlatformProjectResourceResponse>(sourceLiveSyncConfigurationResourcePath(request));",
      "const response = await apiPatch<PlatformProjectResourceResponse>(resourcePath, body);"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects Data Connection client untyped project resource scans", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/data-connection/shared/services/dataConnectionClient.ts",
    [
      "import type { PlatformProjectResourceListResponse } from \"../../../shared/types\";",
      "export function loadProjectResources(projectId: string): Promise<PlatformProjectResourceListResponse> {",
      "  return apiGet<PlatformProjectResourceListResponse>(`/api/projects/${encodeURIComponent(projectId)}/resources`);",
      "}"
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("Data Connection project resource reads must page bounded typed resources through the cursor contract")));
  assert(errors.includes("apps/foundry-web/src/features/data-connection/shared/services/dataConnectionClient.ts: Data Connection project resource reads must not scan untyped project resource lists (export function loadProjectResources)"));
  assert(errors.includes("apps/foundry-web/src/features/data-connection/shared/services/dataConnectionClient.ts: Data Connection project resource reads must not scan untyped project resource lists (apiGet<PlatformProjectResourceListResponse>(`/api/projects/${encodeURIComponent(projectId)}/resources`))"));
});

test("checkFoundryPlatformFrontendContract accepts typed Data Connection project resource pages", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/data-connection/shared/services/dataConnectionClient.ts",
    [
      "export interface LoadDataConnectionProjectResourcesOptions {",
      "  resourceTypes: readonly string[];",
      "}",
      "export async function loadDataConnectionProjectResources(projectId, { resourceTypes }) {",
      "  return { resources: uniqueResources(pages.flat()) };",
      "}",
      "const DATA_CONNECTION_PROJECT_RESOURCE_PAGE_LIMIT = 100;",
      "async function loadDataConnectionProjectResourcePages(projectId, resourceType) {",
      "  return loadAllProjectResources({",
      "    filters: { resourceType },",
      "    pageSize: limitPerType,",
      "    signal",
      "  });",
      "}",
      "loadAllProjectResources",
      "apiGet<DataConnectionSourceSchemaResponse>;",
      "apiPost<DataConnectionSourcePreviewResponse>;",
      "apiGet<DataConnectionOperationsResponse>;",
      "apiPost<DataConnectionOperationResponse>;",
      "apiPost<DataConnectionSyncRunResponse>;",
      "apiPost<PlatformProjectResourceResponse>;",
      "\"/api/data-connection/operations\";",
      "\"/api/data-connection/syncs/run\";"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects Analysis project resource list scans", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/services/analysisService.ts",
    [
      "export function loadAnalysisProjectResources(projectId: string, limit = 500) {",
      "  return apiGet<PlatformProjectResourceListResponse>(`/api/projects/${encodeURIComponent(projectId)}/resources?limit=${encodeURIComponent(String(limit))}`);",
      "}"
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("Analysis project resources must page typed resources through the cursor contract plus exact resource reads")));
  assert(errors.includes("apps/foundry-web/src/features/analysis/services/analysisService.ts: Analysis project resources must not scan wide project resource lists (limit = 500)"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/services/analysisService.ts: Analysis project resources must not scan wide project resource lists (resources?limit=)"));
  assert(errors.includes("apps/foundry-web/src/features/analysis/services/analysisService.ts: Analysis project resources must not scan wide project resource lists (loadAnalysisProjectResources(projectId: string, limit)"));
});

test("checkFoundryPlatformFrontendContract accepts typed Analysis resource pages and exact reads", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/analysis/services/analysisService.ts",
    [
      "import type { AnalysisWorkspaceResponse } from \"#shared/analysis\";",
      "export function loadAnalysisWorkspace(locale: string, projectId?: string): Promise<AnalysisWorkspaceResponse> {",
      "  return apiGet<AnalysisWorkspaceResponse>(`/api/analysis?${params.toString()}`);",
      "}",
      "const ANALYSIS_PROJECT_RESOURCE_PAGE_LIMIT = 8;",
      "limitPerType = 8",
      "resourceTypes = [\"upload-files\", \"runtime-analysis\"]",
      "async function loadAnalysisProjectResourcePages(projectId, resourceType) {",
      "  return loadAllProjectResources({",
      "    filters: { resourceType },",
      "    pageSize: limitPerType,",
      "    signal",
      "  });",
      "}",
      "function loadAnalysisProjectResource(projectId: string, resourceId: string) {",
      "  return apiGet<PlatformProjectResourceResponse>(`/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}`);",
      "}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects Notepad project resource list scans", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/notepad/model/notepadProjectResources.ts",
    "return apiGet<PlatformProjectResourceListResponse>(`/api/projects/${encodeURIComponent(project.id)}/resources?limit=500`);",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/notepad/model/notepadKnowledgeSources.ts",
    "return apiGet<PlatformProjectResourceListResponse>(`/api/projects/${encodeURIComponent(projectId)}/resources?limit=500`);",
    errors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/agent-studio/model/documentationKnowledgeSources.ts",
    "return apiGet<PlatformProjectResourceListResponse>(`/api/projects/${encodeURIComponent(projectId)}/resources?limit=500`);",
    errors
  );

  assert(errors.some((error) => error.includes("Notepad project documents must page bounded runtime-notepad resources through the cursor contract")));
  assert(errors.includes("apps/foundry-web/src/features/notepad/model/notepadProjectResources.ts: Notepad project documents must not scan wide project resource lists"));
  assert(errors.some((error) => error.includes("Notepad knowledge sources must page bounded runtime-notepad resources through the cursor contract")));
  assert(errors.includes("apps/foundry-web/src/features/notepad/model/notepadKnowledgeSources.ts: Notepad knowledge sources must not scan wide project resource lists"));
  assert(errors.some((error) => error.includes("Agent Studio documentation sources must page bounded typed project resources through the cursor contract")));
  assert(errors.includes("apps/foundry-web/src/features/agent-studio/model/documentationKnowledgeSources.ts: Agent Studio documentation sources must not scan wide project resource lists"));
});

test("checkFoundryPlatformFrontendContract accepts typed Notepad and Agent Studio documentation resource pages", () => {
  const notepadErrors = [];
  const agentErrors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/notepad/model/notepadProjectResources.ts",
    [
      "RUNTIME_NOTEPAD_RESOURCE_TYPE",
      "const NOTEPAD_PROJECT_RESOURCE_PAGE_LIMIT = 100;",
      "async function loadNotepadProjectResourcePages(projectId) {",
      "  return loadAllProjectResources({",
      "    filters: { resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE },",
      "    pageSize: NOTEPAD_PROJECT_RESOURCE_PAGE_LIMIT,",
      "    signal",
      "  });",
      "}",
      "loadAllProjectResources"
    ].join("\n"),
    notepadErrors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/notepad/model/notepadKnowledgeSources.ts",
    [
      "RUNTIME_NOTEPAD_RESOURCE_TYPE",
      "const NOTEPAD_KNOWLEDGE_SOURCE_PAGE_LIMIT = 100;",
      "async function loadNotepadKnowledgeSourceResourcePages(projectId) {",
      "  return loadAllProjectResources({",
      "    filters: { resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE },",
      "    pageSize: NOTEPAD_KNOWLEDGE_SOURCE_PAGE_LIMIT,",
      "    signal",
      "  });",
      "}",
      "loadAllProjectResources"
    ].join("\n"),
    notepadErrors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/agent-studio/model/documentationKnowledgeSources.ts",
    [
      "RUNTIME_NOTEPAD_RESOURCE_TYPE",
      "[\"upload-files\", RUNTIME_NOTEPAD_RESOURCE_TYPE]",
      "const PROJECT_KNOWLEDGE_SOURCE_PAGE_LIMIT = 100;",
      "async function loadProjectKnowledgeResourcePages(projectId, resourceType) {",
      "  return loadAllProjectResources({",
      "    filters: { resourceType },",
      "    pageSize: PROJECT_KNOWLEDGE_SOURCE_PAGE_LIMIT,",
      "    signal",
      "  });",
      "}",
      "loadAllProjectResources",
      "function uniqueResources(resources) {}"
    ].join("\n"),
    agentErrors
  );

  assert.deepEqual(notepadErrors, []);
  assert.deepEqual(agentErrors, []);
});

test("checkFoundryPlatformFrontendContract protects shared cursor pagination boundaries", () => {
  const projectResourceErrors = [];
  const cursorErrors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/shared/projectResourcePagination.ts",
    [
      "collectCursorPages",
      "encodeURIComponent(projectId)",
      "Object.entries(filters)",
      "params.set(\"cursor\", cursor)",
      "apiGet<PlatformProjectResourceListResponse>",
      "nextCursor: (page) => page.page.nextCursor",
      "maxItems,\n    maxPages",
      "loadAllProjectResourceFiles",
      "apiGet<PlatformProjectResourceFileListResponse>",
      "maxItems: maxFiles",
      "signal"
    ].join("\n"),
    projectResourceErrors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/shared/cursorPagination.ts",
    [
      "DEFAULT_CURSOR_PAGE_LIMIT",
      "options.signal?.throwIfAborted()",
      "seenCursors.has(key)",
      "exceeded the ${maxPages}-page safety limit",
      "exceeded the ${options.maxItems}-item safety limit",
      "returned a repeated cursor"
    ].join("\n"),
    cursorErrors
  );

  assert.deepEqual(projectResourceErrors, []);
  assert.deepEqual(cursorErrors, []);
});

test("checkFoundryPlatformFrontendContract protects Vertex and Gotham cursor consumers", () => {
  const vertexClientErrors = [];
  const vertexControllerErrors = [];
  const gothamErrors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/vertex/client/vertexClient.ts",
    ["loadAllProjectResources", 'context: "Vertex graph directory"', "maxItems: 100_000", "signal"].join("\n"),
    vertexClientErrors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/vertex/controllers/useVertexController.ts",
    ["refreshAbortRef", "controller.signal", "refreshAbortRef.current?.abort()"].join("\n"),
    vertexControllerErrors
  );
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/gotham/services/gothamObjectSetHistoryFrameClient.ts",
    ["collectCursorPages", "maxPages: policy.maxPages", "loadedMembers >= policy.maxObjects", "signal"].join("\n"),
    gothamErrors
  );

  assert.deepEqual(vertexClientErrors, []);
  assert.deepEqual(vertexControllerErrors, []);
  assert.deepEqual(gothamErrors, []);
});

test("checkFoundryPlatformFrontendContract protects Map Saved ObjectSet pagination", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/map/model/resource/savedObjectSetPagination.ts",
    [
      "collectCursorPages",
      "objectIdsHasMore",
      "nextObjectIdsCursor?.trim()",
      "maxItems: options.maxItems",
      "signal: options.signal"
    ].join("\n"),
    errors
  );
  for (const file of [
    "apps/foundry-web/src/features/map/runtime/overlays/mapObjectOverlayResolver.ts",
    "apps/foundry-web/src/features/map/model/templates/mapTemplateInstantiation.ts"
  ]) {
    checkFoundryPlatformFrontendContract(file, "collectSavedObjectSetItems", errors);
  }
  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects inline Map Saved ObjectSet pagination", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/map/runtime/overlays/mapObjectOverlayResolver.ts",
    "const seenCursors = new Set();",
    errors
  );
  assert.match(errors.join("\n"), /delegate pagination to the shared model boundary/);
});

test("checkFoundryPlatformFrontendContract rejects Data Connection explorer demo Postgres fallbacks", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/data-connection/dataConnectionModel.tsx",
    "const origin = previewOrigin ?? \"public.foundry_platform_connector_demo\";",
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/data-connection/dataConnectionModel.tsx: Data Connection explorer runtime fallbacks must not synthesize demo Postgres table names"));
});

test("checkFoundryPlatformFrontendContract rejects unscoped local ontology draft fallbacks", () => {
  const modelErrors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/OntologyWorkspaceModel.ts",
    [
      "export function draftMatchesProject(draft, projectId) { return !projectId || draft.projectBinding?.projectId === projectId; }",
      "export function replaceDraftObjectsForProject(current, projectId, drafts) {",
      "  if (!projectId) return drafts;",
      "}"
    ].join("\n"),
    modelErrors
  );
  assert(modelErrors.includes("apps/foundry-web/src/app/OntologyWorkspaceModel.ts: Ontology workspace model must keep local draft fallbacks scoped to an explicit project (return Boolean(projectId && scopedProjectId === projectId);)"));
  assert(modelErrors.includes("apps/foundry-web/src/app/OntologyWorkspaceModel.ts: Ontology workspace model must keep local draft fallbacks scoped to an explicit project (if (!projectId) return current;)"));

  const actionErrors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/hooks/useOntologyWorkspaceActions.ts",
    [
      "FoundryConfigDraftResponse",
      "FoundryConfigDraftValidationResponse",
      "async function handleNewDraftObject() { const binding = currentProjectBinding(); options.setLocalDraftObjects((items) => [...items, draft]); }",
      "async function handleSaveObjectTypeConfig() { const binding = currentProjectBinding(); options.setLocalDraftObjects((items) => [...items, draftObject]); }"
    ].join("\n"),
    actionErrors
  );
  assert(actionErrors.includes("apps/foundry-web/src/app/hooks/useOntologyWorkspaceActions.ts: ontology workspace actions must not create unscoped local fallback drafts without a project binding (options.setWorkspaceNotice(options.i18n.t(\"workspace.platformDraftRequired\"));)"));
  assert(actionErrors.includes("apps/foundry-web/src/app/hooks/useOntologyWorkspaceActions.ts: ontology workspace actions must not create unscoped local fallback drafts without a project binding (projectBinding: binding)"));
  assert(actionErrors.includes("apps/foundry-web/src/app/hooks/useOntologyWorkspaceActions.ts: ontology workspace actions must guard both create and save fallback paths against missing project binding"));
});

test("checkFoundryPlatformFrontendContract accepts project-scoped local ontology draft fallbacks", () => {
  const modelErrors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/OntologyWorkspaceModel.ts",
    [
      "export function draftMatchesProject(draft, projectId) {",
      "  const scopedProjectId = draftProjectId(draft);",
      "  return Boolean(projectId && scopedProjectId === projectId);",
      "}",
      "export function replaceDraftObjectsForProject(current, projectId, drafts) {",
      "  if (!projectId) return current;",
      "}"
    ].join("\n"),
    modelErrors
  );
  assert.deepEqual(modelErrors, []);

  const actionErrors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/app/hooks/useOntologyWorkspaceActions.ts",
    [
      "FoundryConfigDraftResponse",
      "FoundryConfigDraftValidationResponse",
      "if (!binding) {",
      "  options.setWorkspaceNotice(options.i18n.t(\"workspace.platformDraftRequired\"));",
      "}",
      "projectBinding: binding",
      "if (!binding) {",
      "  options.setWorkspaceNotice(options.i18n.t(\"workspace.platformDraftRequired\"));",
      "}"
    ].join("\n"),
    actionErrors
  );
  assert.deepEqual(actionErrors, []);
});

test("checkFoundryPlatformFrontendContract rejects Files create menu registry section drift", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/files/model/filesProjectModel.ts",
    [
      "function normalizeNewResourceSection(id, section) {",
      "  if (id === DATA_PIPELINE_RESOURCE_TYPE) return \"pipeline\";",
      "  return isSectionId(section) ? section : undefined;",
      "}",
      "export function newResourceItemsFromRegistry() {}"
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/files/model/filesProjectModel.ts: Files create menu registry mapping must normalize backend resource descriptors to valid workspace sections (if (id === \"action-type\") return \"ontology\";)"));
});

test("checkFoundryPlatformFrontendContract accepts Files create menu registry section normalization", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/files/model/filesProjectModel.ts",
    [
      "function normalizeNewResourceSection(id, section) {",
      "  if (id === \"action-type\") return \"ontology\";",
      "  if (id === DATA_PIPELINE_RESOURCE_TYPE) return \"pipeline\";",
      "  return isSectionId(section) ? section : undefined;",
      "}",
      "export function newResourceItemsFromRegistry() {}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects Files project resource directory reads without cursor paging", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/files/controllers/useFilesExplorerData.ts",
    [
      "import type { CodeRepositoriesResponse } from \"../../../shared/types\";",
      "async function loadProjectResources(projectId) {",
      "  return apiGet(`/api/projects/${encodeURIComponent(projectId)}/resources`);",
      "}"
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("Files project resource directory reads must page through the project resource cursor contract")));
});

test("checkFoundryPlatformFrontendContract accepts Files project resource cursor directory reads", () => {
  const errors = [];

  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/files/controllers/useFilesExplorerData.ts",
    [
      "import type { CodeRepositoriesResponse } from \"../../../shared/types\";",
      "const FILES_PROJECT_RESOURCE_PAGE_LIMIT = 100;",
      "async function loadFilesProjectResourceDirectory(projectId) {",
      "  let cursor;",
      "  const params = new URLSearchParams({ limit: String(FILES_PROJECT_RESOURCE_PAGE_LIMIT) });",
      "  if (cursor) params.set(\"cursor\", cursor);",
      "  const page = await apiGet(`/api/projects/${encodeURIComponent(projectId)}/resources?${params.toString()}`);",
      "  cursor = page.nextCursor;",
      "}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects AIP Control probes that persist draft settings first", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/ControlPanel.tsx",
    [
      "async function testDefaultModelConnection() {",
      "  const saved = await persistSettings();",
      "  await apiPost<AipLlmConnectionTestResponse>(\"/api/aip-control/llm/probe\", { modelId: saved?.settings.defaultChatModelId });",
      "  }",
      "async function testRegisteredModelConnection() {",
      "  await persistSettings();",
      "  await apiPost<AipLlmConnectionTestResponse>(\"/api/aip-control/llm/probe\", { modelId: \"example\" });",
      "  }"
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/control-panel/ControlPanel.tsx: AIP Control model probes must use draft settings without persisting first (function draftAipControlSettings)"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/ControlPanel.tsx: AIP Control model probes must use draft settings without persisting first (settings: draftAipControlSettings)"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/ControlPanel.tsx: testDefaultModelConnection must not save AIP settings before probing the draft model"));
  assert(errors.includes("apps/foundry-web/src/features/control-panel/ControlPanel.tsx: testRegisteredModelConnection must not save AIP settings before probing the draft model"));
});

test("checkFoundryPlatformFrontendContract accepts draft-only AIP Control probes", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/ControlPanel.tsx",
    [
      'import "../../styles/vendor/blueprint-deferred-forms.scss";',
      "function draftAipControlSettings() { return {}; }",
      "async function testDefaultModelConnection() {",
      "  await apiPost<AipLlmConnectionTestResponse>(\"/api/aip-control/llm/probe\", {",
      "    modelId,",
      "    settings: draftAipControlSettings()",
      "  });",
      "  }",
      "async function testRegisteredModelConnection() {",
      "  await apiPost<AipLlmConnectionTestResponse>(\"/api/aip-control/llm/probe\", {",
      "    modelId,",
      "    settings: draftAipControlSettings()",
      "  });",
      "  }",
      "<ControlPanelLongTurnMemory projectId={projectId} onOpenAgentStudio={() => onNavigate(\"agentStudio\")} />",
      "<ControlPanelActionRegistry authSession={authSession} projectId={projectId} onNavigate={onNavigate} />",
      "<ControlPanelLogicGovernance authSession={authSession} projectId={projectId} onNavigate={onNavigate} />",
      "<ControlPanelToolboxRegistry authSession={authSession} projectId={projectId} onNavigate={onNavigate} />",
      "<ControlPanelModelingObjective",
      "models={models}",
      "              projectId={projectId}",
      "<ControlPanelRuntimeCapabilities authSession={authSession} projectId={projectId} />"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects Long Turn Memory demo-scope runtime defaults", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/long-turn-memory/longTurnMemoryRuntime.ts",
    [
      "export const DEFAULT_SCOPE = { projectId: OFFICIAL_DEMO_PROJECT_ID };",
      "export function useLongTurnMemoryRuntime(labels: LongTurnMemoryRuntimeLabels) {",
      "  const [scope] = useState<LongTurnMemoryScopeInput>(DEFAULT_SCOPE);",
      "}"
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("Long Turn Memory runtime scope must be initialized from the active project context")));
  assert(errors.some((error) => error.includes("Long Turn Memory runtime must not default runtime API reads to demo project scope")));
});

test("checkFoundryPlatformFrontendContract accepts project-scoped Long Turn Memory runtime defaults", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/long-turn-memory/longTurnMemoryRuntime.ts",
    [
      "export function longTurnMemoryScopeFromProject(projectId: string | null | undefined) { return { projectId: projectId?.trim() ?? \"\" }; }",
      "export function useLongTurnMemoryRuntime(labels: LongTurnMemoryRuntimeLabels, projectId: string | null | undefined) {",
      "  const initialProjectId = projectId?.trim() ?? \"\";",
      "  const [scope] = useState<LongTurnMemoryScopeInput>(() => longTurnMemoryScopeFromProject(initialProjectId));",
      "}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkFoundryPlatformFrontendContract rejects Long Turn Memory panels without active project scope", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/ControlPanel.tsx",
    [
      'import "../../styles/vendor/blueprint-deferred-forms.scss";',
      "function draftAipControlSettings() { return {}; }",
      "async function testDefaultModelConnection() { await apiPost<AipLlmConnectionTestResponse>(\"/api/aip-control/llm/probe\", { settings: draftAipControlSettings() }); }",
      "async function testRegisteredModelConnection() { await apiPost<AipLlmConnectionTestResponse>(\"/api/aip-control/llm/probe\", { settings: draftAipControlSettings() }); }",
      "<ControlPanelLongTurnMemory onOpenAgentStudio={() => onNavigate(\"agentStudio\")} />"
    ].join("\n"),
    errors
  );

  assert(errors.includes("apps/foundry-web/src/features/control-panel/ControlPanel.tsx: Long Turn Memory must receive the active Control Panel project instead of falling back to a demo scope"));
});

test("checkFoundryPlatformFrontendContract accepts active-project Long Turn Memory panels", () => {
  const errors = [];
  checkFoundryPlatformFrontendContract(
    "apps/foundry-web/src/features/control-panel/ControlPanel.tsx",
    [
      'import "../../styles/vendor/blueprint-deferred-forms.scss";',
      "function draftAipControlSettings() { return {}; }",
      "async function testDefaultModelConnection() { await apiPost<AipLlmConnectionTestResponse>(\"/api/aip-control/llm/probe\", { settings: draftAipControlSettings() }); }",
      "async function testRegisteredModelConnection() { await apiPost<AipLlmConnectionTestResponse>(\"/api/aip-control/llm/probe\", { settings: draftAipControlSettings() }); }",
      "<ControlPanelLongTurnMemory projectId={projectId} onOpenAgentStudio={() => onNavigate(\"agentStudio\")} />",
      "<ControlPanelActionRegistry authSession={authSession} projectId={projectId} onNavigate={onNavigate} />",
      "<ControlPanelLogicGovernance authSession={authSession} projectId={projectId} onNavigate={onNavigate} />",
      "<ControlPanelToolboxRegistry authSession={authSession} projectId={projectId} onNavigate={onNavigate} />",
      "<ControlPanelModelingObjective",
      "models={models}",
      "              projectId={projectId}",
      "<ControlPanelRuntimeCapabilities authSession={authSession} projectId={projectId} />"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});
