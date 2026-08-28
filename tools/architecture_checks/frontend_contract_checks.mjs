import { readFileSync } from "node:fs";
import path from "node:path";
import { isPlatformRouteContributionSource } from "./platform_feature_check_helpers.mjs";

const CONTOUR_TRANSFORM_MODEL_SUFFIXES = [
  "CombineColumns",
  "DuplicateColumn",
  "Export",
  "Expression",
  "Macro",
  "Obfuscate",
  "RemoveColumns",
  "RemoveDuplicates",
  "RenameColumns",
  "ReorderColumns",
  "SortRows",
  "SplitColumn",
  "Text",
  "UngroupRows",
  "UnionRows",
  "UnpivotColumns"
];
const CONTOUR_TRANSFORM_BOARD_NAMES = CONTOUR_TRANSFORM_MODEL_SUFFIXES.map((suffix) => `Contour${suffix}Board`);
const CONTOUR_TRANSFORM_SUFFIX_PATTERN = CONTOUR_TRANSFORM_MODEL_SUFFIXES.join("|");
const CONTOUR_TRANSFORM_STATIC_BOARD_IMPORT = new RegExp(
  String.raw`^import(?!\s+type\b)[^;]*from\s*["']\.\/Contour(?:${CONTOUR_TRANSFORM_SUFFIX_PATTERN})Board["']`,
  "mu"
);
const CONTOUR_TRANSFORM_MODEL_FILE = new RegExp(
  String.raw`^apps\/foundry-web\/src\/features\/analysis\/models\/Contour(?:${CONTOUR_TRANSFORM_SUFFIX_PATTERN})Model\.ts$`,
  "u"
);
const CONTOUR_TRANSFORM_BOARD_FILE = new RegExp(
  String.raw`^apps\/foundry-web\/src\/features\/analysis\/components\/Contour(${CONTOUR_TRANSFORM_SUFFIX_PATTERN})Board\.tsx$`,
  "u"
);

function sourceWithoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
}

function cssRuleBlock(source, selector) {
  const start = source.indexOf(`${selector} {`);
  if (start < 0) return "";
  const open = source.indexOf("{", start);
  const close = source.indexOf("}", open);
  if (open < 0 || close < 0) return "";
  return source.slice(open + 1, close);
}

function isAnyFile(file, candidates) {
  return candidates.includes(file);
}

function isFoundryAppShellFile(file) {
  return isAnyFile(file, [
    "apps/foundry-web/src/App.tsx",
    "apps/foundry-web/src/app/App.tsx"
  ]);
}

function isFoundryAppEntryFile(file) {
  return file === "apps/foundry-web/src/app/AppEntry.tsx";
}

function isFoundryAppModelFile(file) {
  return isAnyFile(file, [
    "apps/foundry-web/src/AppModel.ts",
    "apps/foundry-web/src/app/AppModel.ts"
  ]);
}

function isOntologyWorkspaceModelFile(file) {
  return isAnyFile(file, [
    "apps/foundry-web/src/app/OntologyWorkspaceModel.ts"
  ]);
}

function isFoundryWebSourceFile(file) {
  return file.startsWith("apps/foundry-web/src/");
}

function isFoundryAppSourceFile(file) {
  return file.startsWith("apps/foundry-web/src/app/");
}

function isFrontendTestFile(file) {
  return file.includes(".test.") || file.includes(".spec.");
}

function checkDataConnectionSourceSecurityUx(file, source, errors) {
  if (file === "apps/foundry-web/src/features/data-connection/shared/services/dataConnectionClient.ts"
    && source.includes("updateDataConnectionSourceSecurity")
    && !source.includes("/security")) {
    errors.push(`${file}: Source security UX must use the governed Data Connection policy endpoint`);
  }
  if (file === "apps/foundry-web/src/features/data-connection/panels/source-live/SourceLivePage.tsx"
    && source.includes("sourceSecurity")) {
    for (const token of ["renderSourceSecurityCard", "updateDataConnectionSourceSecurity", "sourceSecurityPolicy"]) {
      if (!source.includes(token)) errors.push(`${file}: Source overview must expose consistent policy and marking management (${token})`);
    }
  }
}

function isFeatureModelSourceFile(file) {
  return file.startsWith("apps/foundry-web/src/features/")
    && /(?:^|\/)[A-Za-z0-9]+Model\.tsx?$/.test(file);
}

const appShellLazyComponents = [
  {
    name: "InspectorPane",
    specifier: "../components/layout/InspectorPane"
  },
  {
    name: "ObjectPreviewDock",
    specifier: "../components/layout/ObjectPreviewDock"
  },
  {
    name: "ManagerNavigation",
    specifier: "../components/layout/ManagerNavigation"
  },
  {
    name: "WorkspaceBanner",
    specifier: "../components/layout/WorkspaceBanner"
  }
];

const appEntryLazyComponents = [
  { name: "FoundryWorkspaceApp", specifier: "./App" },
  { name: "PublicMarketingApp", specifier: "./PublicMarketingApp" },
  { name: "AgentLiteSessionPage", specifier: "../features/agent-lite/AgentLiteSessionPage" }
];

const bannedFeatureModelEntrypoints = new Set([
  "apps/foundry-web/src/features/action-types",
  "apps/foundry-web/src/features/action-types/index",
  "apps/foundry-web/src/features/action-types/model",
  "apps/foundry-web/src/features/foundry",
  "apps/foundry-web/src/features/foundry/index",
  "apps/foundry-web/src/features/foundry/model",
  "apps/foundry-web/src/features/ontology",
  "apps/foundry-web/src/features/ontology/index",
  "apps/foundry-web/src/features/ontology/model"
]);

const bannedFeatureLocalSharedHelperEntrypoints = new Map([
  [
    "apps/foundry-web/src/features/control-panel/aipModelSettings",
    "apps/foundry-web/src/shared/aip-model-settings"
  ]
]);

function stripSourceExtension(value) {
  return value.replace(/\.(?:tsx?|jsx?)$/, "");
}

function resolvedRelativeImport(file, specifier) {
  if (!specifier.startsWith(".")) return null;
  return stripSourceExtension(path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier)));
}

function checkFeatureModelEntrypoints(file, source, errors) {
  if (bannedFeatureModelEntrypoints.has(stripSourceExtension(file))) {
    errors.push(`${file}: feature model bridge entrypoints are not allowed; move shared logic into apps/foundry-web/src/shared/*-model.ts and import it directly`);
  }
  for (const match of source.matchAll(/\bexport\s+(?:type\s+)?(?:\*|\{[\s\S]*?\})\s+from\s*["']([^"']+)["']/g)) {
    const target = resolvedRelativeImport(file, match[1]);
    if (
      isFeatureModelSourceFile(file) &&
      target?.startsWith("apps/foundry-web/src/shared/") &&
      target.endsWith("-model")
    ) {
      errors.push(`${file}: feature model files must not re-export shared model helpers; import ${match[1]} directly from callers`);
    }
  }
  for (const match of source.matchAll(/\bfrom\s*["']([^"']+)["']/g)) {
    const target = resolvedRelativeImport(file, match[1]);
    if (target && bannedFeatureModelEntrypoints.has(target)) {
      errors.push(`${file}: import shared model helpers directly from apps/foundry-web/src/shared/*-model.ts, not ${match[1]}`);
    }
  }
  for (const match of source.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)) {
    const target = resolvedRelativeImport(file, match[1]);
    if (target && bannedFeatureModelEntrypoints.has(target)) {
      errors.push(`${file}: import shared model helpers directly from apps/foundry-web/src/shared/*-model.ts, not ${match[1]}`);
    }
  }
}

function checkFeatureLocalSharedHelperEntrypoints(file, source, errors) {
  const normalizedFile = stripSourceExtension(file);
  const replacement = bannedFeatureLocalSharedHelperEntrypoints.get(normalizedFile);
  if (replacement) {
    errors.push(`${file}: cross-feature model helpers must live in ${replacement}, not a feature-local module`);
  }
  for (const match of source.matchAll(/\bfrom\s*["']([^"']+)["']/g)) {
    const target = resolvedRelativeImport(file, match[1]);
    const targetReplacement = target ? bannedFeatureLocalSharedHelperEntrypoints.get(target) : undefined;
    if (targetReplacement) {
      errors.push(`${file}: import platform model helpers from ${targetReplacement}, not ${match[1]}`);
    }
  }
  for (const match of source.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)) {
    const target = resolvedRelativeImport(file, match[1]);
    const targetReplacement = target ? bannedFeatureLocalSharedHelperEntrypoints.get(target) : undefined;
    if (targetReplacement) {
      errors.push(`${file}: import platform model helpers from ${targetReplacement}, not ${match[1]}`);
    }
  }
}

function checkFeatureLayerImports(file, source, errors) {
  if (!file.startsWith("apps/foundry-web/src/features/")) return;
  const normalizedFile = stripSourceExtension(file);
  for (const match of source.matchAll(/\bfrom\s*["']([^"']+)["']/g)) {
    checkFeatureLayerImport(file, normalizedFile, match[1], errors);
  }
  for (const match of source.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)) {
    checkFeatureLayerImport(file, normalizedFile, match[1], errors);
  }
}

function checkFeatureLayerImport(file, normalizedFile, specifier, errors) {
  const target = resolvedRelativeImport(file, specifier);
  if (!target) return;
  if (target.startsWith("apps/foundry-web/src/app/")) {
    errors.push(`${file}: feature modules must not import app-layer helpers; move shared logic into apps/foundry-web/src/shared/* and import it directly instead of ${specifier}`);
  }
  if (
    target === "apps/foundry-web/src/features/ontology/app/OntologyModel" &&
    !normalizedFile.startsWith("apps/foundry-web/src/features/ontology/app/")
  ) {
    errors.push(`${file}: ontology subfeatures must not import app-level OntologyModel helpers; move shared logic into apps/foundry-web/src/shared/*-model.ts and import it directly`);
  }
}

function checkAppShellLazyImports(file, source, errors) {
  const components = isFoundryAppShellFile(file)
    ? appShellLazyComponents
    : isFoundryAppEntryFile(file)
      ? appEntryLazyComponents
      : [];
  for (const component of components) {
    if (source.includes(`import { ${component.name} } from "${component.specifier}"`)) {
      errors.push(`${file}: ${component.name} must be loaded with React.lazy instead of a static app-shell import`);
    }
    if (!source.includes(`const ${component.name} = lazy(() =>`) || !source.includes(`import("${component.specifier}")`)) {
      errors.push(`${file}: ${component.name} must remain a lazy app-shell component`);
    }
  }
}

function checkAppShellRouteModelImports(file, source, errors) {
  if (!isFoundryAppSourceFile(file)) return;
  if (source.includes("../features/aip-logic/aipLogicRoute") || source.includes("../../features/aip-logic/aipLogicRoute")) {
    errors.push(`${file}: App shell must import AIP Logic route parsing from shared/aip-logic-route, not the AIP Logic feature module`);
  }
  if (source.includes("../features/files/model/filesProjectModel") || source.includes("../../features/files/model/filesProjectModel")) {
    errors.push(`${file}: App shell must import project record helpers from shared/project-records, not the Files feature model`);
  }
  if (source.includes("../features/ontology/app/OntologyModel") || source.includes("../../features/ontology/app/OntologyModel")) {
    errors.push(`${file}: App shell must import ontology selection helpers from shared/selection-model, not the Ontology feature model`);
  }
  const ontologyFeatureModelImportPattern = /\bfrom\s*["'](?:\.\.\/|\.\.\/\.\.\/)features\/ontology\/[^"']*Model["']/g;
  for (const match of source.matchAll(ontologyFeatureModelImportPattern)) {
    errors.push(`${file}: App shell must import ontology model helpers from apps/foundry-web/src/shared/*-model.ts, not ${match[0].replace(/^\s*from\s*/, "")}`);
  }
  const actionTypesModelImportPattern = /\bimport\s*{([\s\S]*?)}\s*from\s*["'](?:\.\.\/|\.\.\/\.\.\/)features\/action-types\/model["']/g;
  for (const match of source.matchAll(actionTypesModelImportPattern)) {
    const importedNames = match[1];
    if (/\bdraftActionTypesFromWorkspace\b/.test(importedNames) || /\bmergeActionTypesWithDrafts\b/.test(importedNames) || /\bactionTypeFromFoundryDraft\b/.test(importedNames)) {
      errors.push(`${file}: App shell must import draft/runtime data helpers from shared/foundry-draft-model, not the Action Types feature model`);
    }
    if (/\bactionOntologyObjectTypes\b/.test(importedNames)) {
      errors.push(`${file}: App shell must import ontology relation helpers from shared/ontology-relations, not the Action Types feature model`);
    }
  }
  const foundryModelImportPattern = /\bimport\s*{([\s\S]*?)}\s*from\s*["'](?:\.\.\/|\.\.\/\.\.\/)features\/foundry\/model["']/g;
  for (const match of source.matchAll(foundryModelImportPattern)) {
    const importedNames = match[1];
    if (/\bdraftObjectsFromWorkspace\b/.test(importedNames) || /\bmergeObjectTypesWithDrafts\b/.test(importedNames) || /\bupsertDraftObject\b/.test(importedNames) || /\bobjectTypeFromFoundryDraft\b/.test(importedNames)) {
      errors.push(`${file}: App shell must import draft/runtime data helpers from shared/foundry-draft-model, not the Foundry feature model`);
    }
    if (/\bobjectTypeProperties\b/.test(importedNames)) {
      errors.push(`${file}: App shell must import object type property helpers from shared/ontology-object-model, not the Foundry feature model`);
    }
    if (/\bselectionDetailRows\b/.test(importedNames)) {
      errors.push(`${file}: App shell must import inspector row helpers from shared/inspector-model, not the Foundry feature model`);
    }
    if (/\bobjectTypeMatchesEndpoint\b/.test(importedNames) || /\bisRelatedLink\b/.test(importedNames)) {
      errors.push(`${file}: App shell must import ontology relation helpers from shared/ontology-relations, not the Foundry feature model`);
    }
  }
  const ontologyModelImportPattern = /\bimport\s*{([\s\S]*?)}\s*from\s*["'](?:\.\.\/|\.\.\/\.\.\/)features\/ontology\/model["']/g;
  for (const match of source.matchAll(ontologyModelImportPattern)) {
    const importedNames = match[1];
    if (/\bobjectSampleCount\b/.test(importedNames)) {
      errors.push(`${file}: App shell must import ontology relation helpers from shared/ontology-relations, not the Ontology feature model`);
    }
  }
}

function checkSqlStudioPanelBoundaries(file, source, errors) {
  if (file === "apps/foundry-web/src/features/sql-studio/model/sqlStudioRoute.ts") {
    const consumeBody = source.match(/export function consumeSqlStudioTableRouteTarget\([\s\S]*?\n\}/u)?.[0] ?? "";
    if (!consumeBody.includes("clearSqlStudioTableRouteTarget()")) {
      errors.push(`${file}: SQL Studio table route targets are one-shot commands and must be removed when consumed`);
    }
    return;
  }
  if (file === "apps/foundry-web/src/features/sql-studio/model/sqlStudioResultChart.ts") {
    for (const token of [
      "resultChartVegaLiteSpec",
      "resultChartNumericColumns",
      "pickResultChartNumericColumn",
      "pickResultChartLabelColumn",
      "aggregateResultChartRows",
      "aggregateResultHistogramRows",
      "resultChartSegmentColor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio result-chart model is missing ${token}`);
      }
    }
    for (const token of ["react", "useI18n", "@blueprintjs/core", "<div", "window."]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio result-chart semantics must remain framework-independent (${token})`);
      }
    }
    return;
  }
  if (file === "apps/foundry-web/src/features/sql-studio/model/sqlStudioProjectPicker.ts") {
    for (const token of [
      "sqlStudioProjectPickerRootItemId",
      "createSqlStudioProjectPickerItems",
      "deriveSqlStudioProjectPickerView",
      "selectSqlStudioProjectPickerItem",
      "openable: boolean",
      "`project:${workspace.project.id}`",
      "`folder:${folder.id}`",
      "`dataset:${table.rid}`"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio project-picker model is missing ${token}`);
      }
    }
    for (const token of ["react", "useI18n", "@blueprintjs/core", "<div", "window."]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio project-picker identity and filtering must remain framework-independent (${token})`);
      }
    }
    return;
  }
  if (file === "apps/foundry-web/src/features/sql-studio/panels/SqlStudioResultChart.tsx") {
    for (const token of [
      "../model/sqlStudioResultChart",
      "export function ResultChart",
      "function ResultPieChart",
      "function ResultChartTypeControl",
      "function ResultChartColumnMenu"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio result-chart renderer is missing ${token}`);
      }
    }
    if (source.includes("../SqlStudioPanels")) {
      errors.push(`${file}: SQL Studio result-chart renderer must not depend on the aggregate panel module`);
    }
    return;
  }
  if (file === "apps/foundry-web/src/features/sql-studio/panels/SqlStudioResultPane.tsx") {
    for (const token of [
      "export function ResultPane",
      "export function QueryResultPane",
      "export function SavedTableResultPane",
      "export function RunningBuildPane",
      "function ResultDownloadButton",
      "function ModeMismatchNotice",
      "./SqlStudioDataGrid",
      "./SqlStudioResultChart",
      "../model/sqlStudioResultData"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio result surface is missing ${token}`);
      }
    }
    if (source.includes("../SqlStudioPanels")) {
      errors.push(`${file}: SQL Studio result surface must not depend on the aggregate panel module`);
    }
    return;
  }
  if (file === "apps/foundry-web/src/features/sql-studio/panels/SqlStudioBuildView.tsx") {
    for (const token of [
      "export function BuildLoadingView",
      "export function BuildView",
      "function BuildStageDetailPanel",
      "function BuildJobStatusPanel",
      "function BuildProgressDetailsPanel",
      "function BuildCriticalPathPanel",
      "./SqlStudioCopyField",
      "./SqlStudioStatusFilterButton",
      "../model/sqlStudioFormatters"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio Build surface is missing ${token}`);
      }
    }
    if (source.includes("../SqlStudioPanels")) {
      errors.push(`${file}: SQL Studio Build surface must not depend on the aggregate panel module`);
    }
    return;
  }
  if (file === "apps/foundry-web/src/features/sql-studio/panels/SqlStudioStatusFilterButton.tsx") {
    for (const token of ["export type SqlStudioStatusFilter", "export function StatusFilterButton", "function StatusFilterMenu"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio shared status-filter control is missing ${token}`);
      }
    }
    if (source.includes("../SqlStudioPanels")) {
      errors.push(`${file}: SQL Studio shared status-filter control must not depend on the aggregate panel module`);
    }
    return;
  }
  if (file === "apps/foundry-web/src/features/sql-studio/panels/SqlStudioSaveWorksheetDialog.tsx") {
    for (const token of [
      "export function SaveWorksheetDialog",
      "existingNames.some",
      "collidesWithExistingResource",
      "SqlStudioWorksheetScope",
      "fileNameInputRef"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio worksheet save dialog is missing ${token}`);
      }
    }
    if (source.includes("../SqlStudioPanels")) {
      errors.push(`${file}: SQL Studio worksheet save dialog must not depend on the aggregate panel module`);
    }
    return;
  }
  if (file === "apps/foundry-web/src/features/sql-studio/panels/SqlStudioAiPanel.tsx") {
    for (const token of [
      "export function SqlAiPanel",
      "export interface SqlAiExchange",
      "export type SqlStudioSqlContext",
      "SqlStudioAiModelSelection",
      "SqlStudioAiSuggestionResponse",
      "SqlStudioSourceMode"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio AI panel contract is missing ${token}`);
      }
    }
    if (source.includes("../SqlStudioPanels")) {
      errors.push(`${file}: SQL Studio AI panel must not depend on the aggregate panel module`);
    }
    return;
  }
  if (file === "apps/foundry-web/src/features/sql-studio/panels/SqlStudioProjectPickerDialog.tsx") {
    for (const token of [
      "../model/sqlStudioProjectPicker",
      "export function ProjectPickerDialog",
      "selectedProjectItem?.id === item.id",
      "item.openable",
      "./SqlStudioCopyField"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio project-picker panel is missing ${token}`);
      }
    }
    if (source.includes("../SqlStudioPanels")) {
      errors.push(`${file}: SQL Studio project-picker panel must not depend on the aggregate panel module`);
    }
    return;
  }
  if (file === "apps/foundry-web/src/features/sql-studio/controller/useSqlStudioActions.ts") {
    const runBody = source.match(/async function runSql\([\s\S]*?\n  function cancelRun\(/u)?.[0] ?? "";
    const clearIndex = runBody.indexOf("setExecution(null)");
    const executeIndex = runBody.indexOf("await executeSqlStudioQuery(");
    if (clearIndex < 0 || executeIndex < 0 || clearIndex > executeIndex) {
      errors.push(`${file}: SQL Studio must clear the prior execution before starting a new backend query so failed runs cannot display stale results`);
    }
    const routeOpenBody = source.match(/function openTableRouteTarget\([\s\S]*?\n  function applyWorkspaceSession\(/u)?.[0] ?? "";
    if (!routeOpenBody.includes("openScratchpadEditorDocument(starterSql")) {
      errors.push(`${file}: routed SQL table opens must create an explicit scratchpad editor document instead of reusing an existing Monaco model`);
    }
    for (const token of [
      "editorDocumentPathRef.current",
      "sqlStudioScratchpadEditorPath",
      "sqlStudioWorksheetEditorPath"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio editor model identity contract is missing ${token}`);
      }
    }
    for (const token of [
      'activeWorksheetId ?? "scratchpad"',
      "suppressBlankEditorChangeRef",
      "setTimeout(() => {\n      suppressBlankEditorChangeRef"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio must reject stale editor events by document identity instead of retaining the fixed scratchpad/timer workaround (${token})`);
      }
    }
    return;
  }
  if (file === "apps/foundry-web/src/features/sql-studio/components/SqlStudioEditorSurface.tsx") {
    if (!source.includes("path={editorDocumentPath}")) {
      errors.push(`${file}: SQL Studio editor model identity contract is missing path={editorDocumentPath}`);
    }
    return;
  }
  if (file !== "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx") return;
  if (!source.includes("./panels/SqlStudioDataGrid")) {
    errors.push(`${file}: SQL Studio result-grid rendering must stay in panels/SqlStudioDataGrid.tsx`);
  }
  if (!source.includes("./model/sqlStudioResultData")) {
    errors.push(`${file}: SQL Studio result filtering, sorting, clipboard, and CSV helpers must stay in model/sqlStudioResultData.ts`);
  }
  if (!source.includes("./panels/SqlStudioResultChart")) {
    errors.push(`${file}: SQL Studio result-chart rendering must stay in panels/SqlStudioResultChart.tsx`);
  }
  if (!source.includes("./panels/SqlStudioResultPane")) {
    errors.push(`${file}: SQL Studio query, table, chart, and running-build result orchestration must stay in panels/SqlStudioResultPane.tsx`);
  }
  if (!source.includes("./panels/SqlStudioBuildView")) {
    errors.push(`${file}: SQL Studio Build rendering and interaction state must stay in panels/SqlStudioBuildView.tsx`);
  }
  if (!source.includes("./panels/SqlStudioStatusFilterButton")) {
    errors.push(`${file}: SQL Studio history and Build status filtering must share panels/SqlStudioStatusFilterButton.tsx`);
  }
  if (!source.includes("./panels/SqlStudioSaveWorksheetDialog")) {
    errors.push(`${file}: SQL Studio worksheet save UI must stay in panels/SqlStudioSaveWorksheetDialog.tsx`);
  }
  if (!source.includes("./panels/SqlStudioAiPanel")) {
    errors.push(`${file}: SQL Studio AI rendering and its public contracts must stay in panels/SqlStudioAiPanel.tsx`);
  }
  if (!source.includes("./panels/SqlStudioProjectPickerDialog")) {
    errors.push(`${file}: SQL Studio project-picker rendering must stay in panels/SqlStudioProjectPickerDialog.tsx`);
  }
  if (source.includes("./model/sqlStudioResultChart")) {
    errors.push(`${file}: SQL Studio aggregate panels must consume the result-chart renderer instead of its semantic model directly`);
  }
  if (source.includes("./model/sqlStudioProjectPicker")) {
    errors.push(`${file}: SQL Studio aggregate panels must consume the project-picker panel instead of its identity model directly`);
  }
  if (/\bfunction\s+(?:DataGrid|filterSqlStudioTableRows|compareSqlStudioResultCells|resultRowsCsv)\b/u.test(source)) {
    errors.push(`${file}: SQL Studio result-grid implementation must not be folded back into the aggregate panel module`);
  }
  if (/\bfunction\s+(?:resultChartVegaLiteSpec|resultChartNumericColumns|pickResultChartNumericColumn|pickResultChartLabelColumn|aggregateResultChartRows|aggregateResultHistogramRows|formatResultChartBinLabel|resultChartSegmentColor|resultChartMetricScore|resultChartLabelScore|compareResultChartLabels)\b/u.test(source)) {
    errors.push(`${file}: SQL Studio result-chart semantics must not be folded back into the aggregate panel module`);
  }
  if (/\bfunction\s+(?:ResultChart|ResultPieChart|ResultChartTypeControl|ResultChartColumnMenu)\b/u.test(source)) {
    errors.push(`${file}: SQL Studio result-chart rendering must not be folded back into the aggregate panel module`);
  }
  if (/\bfunction\s+(?:ResultPane|QueryResultPane|SavedTableResultPane|RunningBuildPane|ResultDownloadButton|ModeMismatchNotice|isSqlStudioObjectQuerySql|isSqlStudioObjectRunnableSql|selectQuerySql|safeDownloadName)\b/u.test(source)) {
    errors.push(`${file}: SQL Studio result-surface orchestration must not be folded back into the aggregate panel module`);
  }
  if (/\bfunction\s+(?:BuildLoadingView|BuildView|BuildStageDetailPanel|BuildJobStatusPanel|BuildProgressDetailsPanel|BuildCriticalPathPanel|StatusFilterButton|StatusFilterMenu|statusFilterOptions|formatBuildTimestamp)\b/u.test(source)) {
    errors.push(`${file}: SQL Studio Build rendering and shared status filtering must not be folded back into the aggregate panel module`);
  }
  if (/\bfunction\s+SaveWorksheetDialog\b/u.test(source)) {
    errors.push(`${file}: SQL Studio worksheet save UI must not be folded back into the aggregate panel module`);
  }
  if (/\bfunction\s+SqlAiPanel\b|\binterface\s+SqlAiExchange\b|\btype\s+SqlStudioSqlContext\s*=/u.test(source)) {
    errors.push(`${file}: SQL Studio AI rendering and public contracts must not be folded back into the aggregate panel module`);
  }
  if (/\bfunction\s+(?:ProjectPickerDialog|createSqlStudioProjectPickerItems|deriveSqlStudioProjectPickerView|selectSqlStudioProjectPickerItem|sqlStudioProjectPickerRootItemId)\b/u.test(source)) {
    errors.push(`${file}: SQL Studio project-picker rendering and identity model must not be folded back into the aggregate panel module`);
  }
  if (/selectedProjectItemName|setSelectedProjectItemName|key=\{item\.name\}|item\.name\s*===\s*["']sql-studio["']/u.test(source)) {
    errors.push(`${file}: SQL Studio project-picker selection must use stable resource IDs and explicit openable semantics, not display names`);
  }
}

function checkNotepadRuntimeBoundary(file, source, errors) {
  if (/^apps\/foundry-web\/src\/features\/notepad\/(?:blocks|collaboration|document|text)\//u.test(file)) {
    errors.push(`${file}: The current Notepad architecture must use the Tiptap/ProseMirror and Yjs runtime instead of the removed block editor or custom collaboration stacks`);
  }
  if (file.startsWith("apps/foundry-web/src/features/notepad/") && source.includes("@tiptap/")) {
    errors.push(`${file}: Notepad feature code must use the shared #notepad-runtime adapter instead of importing Tiptap packages directly`);
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/NotepadEditor.tsx") {
    for (const token of ["../blocks/", "../collaboration/", "../document/", "useNotepadEditorController"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Notepad editor must not restore the removed custom editor/collaboration runtime (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/editor/useNotepadEditorComposition.tsx") {
    for (const token of ['from "#notepad-runtime/editor"', "createNotepadEditorExtensions"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Notepad composition must stay behind the Tiptap adapter boundary (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/runtime/notepadYjsSession.ts") {
    for (const token of ["HocuspocusProvider", "new Y.Doc()", "NotepadCollaborationSessionDescriptor"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Notepad collaboration must stay on the tenant-scoped Hocuspocus/Yjs adapter (${token})`);
      }
    }
  }
}

const foundryBootstrapStyledBlueprintExports = new Set([
  "Alert",
  "AnchorButton",
  // Alignment is a Blueprint enum, not a styled component with its own CSS boundary.
  "Alignment",
  "Button",
  "ButtonGroup",
  "Callout",
  "Card",
  "Classes",
  "Collapse",
  "Dialog",
  "DialogBody",
  "DialogFooter",
  "Drawer",
  "Divider",
  "EditableText",
  "HTMLSelect",
  "HTMLTable",
  "H2",
  "Icon",
  "IconName",
  "InputGroup",
  "Intent",
  "Menu",
  "MenuDivider",
  "MenuItem",
  "Navbar",
  "NavbarDivider",
  "NavbarGroup",
  "NavbarHeading",
  "NonIdealState",
  "Popover",
  "ProgressBar",
  "Spinner",
  "Tab",
  "Tabs",
  "Tag",
  "TextArea",
  "Tooltip"
]);

const foundryDeferredBlueprintFormExports = new Set([
  "Checkbox",
  "FormGroup",
  "NumericInput",
  "Radio",
  "RadioGroup",
  "Switch"
]);
const foundryDeferredBlueprintFormsOwners = new Map([
  ["apps/foundry-web/src/components/layout/OntologyBranchSelector.tsx", "../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/components/support/AdminContactDialog.tsx", "../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/auth/FoundryAuthScreen.tsx", "../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/auth/AccountSettingsPanel.tsx", "../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/files/project/ProjectOverviewDetailsPanel.tsx", "../../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/files/project/ProjectOntologyResourceAccessManager.tsx", "../../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/control-panel/ControlPanel.tsx", "../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/notepad/Notepad.tsx", "../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/ontology/app/Ontology.tsx", "../../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/ontology/create-object-type/CreateObjectTypeDialog.tsx", "../../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/agent-studio/AgentStudio.tsx", "../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/agent-lite/AgentLiteSessionPage.tsx", "../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/data-connection/DataConnectionApp.tsx", "../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/developer-console/DeveloperConsole.tsx", "../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/gotham/GothamApp.tsx", "../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/map/app/MapApp.tsx", "../../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/marketplace/MarketplaceView.tsx", "../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/workflow-lineage/app/WorkflowLineageApp.tsx", "../../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/pipeline/PipelineBuilderRuntime.tsx", "../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/analysis/AnalysisView.tsx", "../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/workshop/WorkshopCanonicalApp.tsx", "../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/machinery/components/MachineryInspector.tsx", "../../../styles/vendor/blueprint-deferred-forms.scss"],
  ["apps/foundry-web/src/features/vertex/app/VertexAppView.tsx", "../../../styles/vendor/blueprint-deferred-forms.scss"]
]);
const foundryDeferredBlueprintFormsSourcePrefixes = [
  "apps/foundry-web/src/features/agent-knowledge/",
  "apps/foundry-web/src/features/agent-lite/",
  "apps/foundry-web/src/features/agent-studio/",
  "apps/foundry-web/src/features/analysis/",
  "apps/foundry-web/src/features/auth/",
  "apps/foundry-web/src/features/code-repositories/",
  "apps/foundry-web/src/features/control-panel/",
  "apps/foundry-web/src/features/data-connection/",
  "apps/foundry-web/src/features/developer-console/",
  "apps/foundry-web/src/features/gotham/",
  "apps/foundry-web/src/features/map/",
  "apps/foundry-web/src/features/marketplace/",
  "apps/foundry-web/src/features/machinery/",
  "apps/foundry-web/src/features/notepad/",
  "apps/foundry-web/src/features/ontology/",
  "apps/foundry-web/src/features/object-explorer/",
  "apps/foundry-web/src/features/pipeline/",
  "apps/foundry-web/src/features/aip-logic/",
  "apps/foundry-web/src/features/sql-studio/",
  "apps/foundry-web/src/features/workflow-lineage/",
  "apps/foundry-web/src/features/workshop/",
  "apps/foundry-web/src/features/vertex/"
];

function isFoundryDeferredBlueprintFormsSource(file) {
  return file === "apps/foundry-web/src/components/support/AdminContactDialog.tsx"
    || file === "apps/foundry-web/src/components/layout/OntologyBranchSelector.tsx"
    || file === "apps/foundry-web/src/features/files/project/ProjectOverviewDetailsPanel.tsx"
    || file === "apps/foundry-web/src/features/files/project/ProjectOntologyResourceAccessManager.tsx"
    || foundryDeferredBlueprintFormsSourcePrefixes.some((prefix) => file.startsWith(prefix));
}

const foundryDeferredBlueprintStyleOwners = new Map([
  [
    "apps/foundry-web/src/features/map/components/panels/layers/MapLayerControls.tsx",
    new Map([["RangeSlider", "../../../../../styles/vendor/blueprint-slider.scss"]])
  ],
  [
    "apps/foundry-web/src/features/map/components/panels/layers/MapZoomRangeEditor.tsx",
    new Map([["RangeSlider", "../../../../../styles/vendor/blueprint-slider.scss"]])
  ],
  [
    "apps/foundry-web/src/features/control-panel/long-turn-memory/LongTurnMemoryAgentBuilderConfigPanel.tsx",
    new Map([["Slider", "../../../styles/vendor/blueprint-slider.scss"]])
  ],
  [
    "apps/foundry-web/src/features/gotham/GothamReplay.tsx",
    new Map([["Slider", "../../styles/vendor/blueprint-slider.scss"]])
  ],
  [
    "apps/foundry-web/src/features/vertex/timeline/VertexTimeSelectionBar.tsx",
    new Map([["Slider", "../../../styles/vendor/blueprint-slider.scss"]])
  ],
  [
    "apps/foundry-web/src/features/developer-console/application/DeveloperApplicationDetail.tsx",
    new Map([["Toast", "../../../styles/vendor/blueprint-toast.scss"]])
  ],
  [
    "apps/foundry-web/src/features/developer-console/application/management/DeveloperApplicationResourcesPanel.tsx",
    new Map([["Toast", "../../../../styles/vendor/blueprint-toast.scss"]])
  ],
  [
    "apps/foundry-web/src/features/developer-console/application/hosting/DeveloperApplicationWebsiteHosting.tsx",
    new Map([["FileInput", "../../../../styles/vendor/blueprint-file-input.scss"]])
  ],
  [
    "apps/foundry-web/src/features/pipeline/mapping/PipelineMappingBlueprintImportDialog.tsx",
    new Map([["FileInput", "../../../styles/vendor/blueprint-file-input.scss"]])
  ],
  [
    "apps/foundry-web/src/features/marketplace/dialogs/MarketplaceProductTransferDialog.tsx",
    new Map([["FileInput", "../../../styles/vendor/blueprint-file-input.scss"]])
  ],
  [
    "apps/foundry-web/src/features/ontology/link-detail/GeneratedJoinTableMaintenance.tsx",
    new Map([["FileInput", "../../../styles/vendor/blueprint-file-input.scss"]])
  ],
  [
    "apps/foundry-web/src/features/ontology/configuration/OntologyAdvancedSettings.tsx",
    new Map([["FileInput", "../../../styles/vendor/blueprint-file-input.scss"]])
  ]
]);

function blueprintCoreImportNames(source) {
  const names = [];
  for (const match of source.matchAll(/\bimport\s*\{([^}]*)\}\s*from\s*["']@blueprintjs\/core["']/gu)) {
    for (const specifier of match[1].split(",")) {
      const trimmedSpecifier = specifier.trim();
      if (trimmedSpecifier.startsWith("type ")) continue;
      const name = trimmedSpecifier.split(/\s+as\s+/u)[0]?.trim();
      if (name) names.push(name);
    }
  }
  return names;
}

function checkFoundryBlueprintStyleBoundary(file, source, errors) {
  if (file === "apps/foundry-web/src/main.tsx") {
    if (!source.includes('import "./styles/vendor/blueprint-foundry.scss"')) {
      errors.push(`${file}: Foundry must load its explicit Blueprint component style boundary at bootstrap`);
    }
    if (source.includes("@blueprintjs/core/lib/css/blueprint.css")) {
      errors.push(`${file}: Foundry must not return the full Blueprint component catalog to the bootstrap CSS graph`);
    }
  }

  if (file === "apps/foundry-web/src/styles/vendor/blueprint-foundry.scss") {
    for (const token of [
      "./blueprint-inline-icons",
      "components/alert/alert",
      "components/button/button",
      "components/callout/callout",
      "components/card/card",
      "components/collapse/collapse",
      "components/divider/divider",
      "components/dialog/dialog",
      "components/drawer/drawer",
      "components/editable-text/editable-text",
      "components/forms/common",
      "components/forms/input-group",
      "components/forms/input",
      "components/html-select/html-select",
      "components/html-table/html-table",
      "components/menu/menu",
      "components/navbar/navbar",
      "components/non-ideal-state/non-ideal-state",
      "components/overlay/overlay",
      "components/popover/popover",
      "components/portal/portal",
      "components/progress-bar/progress-bar",
      "components/spinner/spinner",
      "components/tabs/tabs",
      "components/tag/tag",
      "components/tooltip/tooltip"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the explicit Blueprint style boundary is incomplete (${token})`);
      }
    }
    if (source.includes("components/slider/slider")) {
      errors.push(`${file}: interaction-owned Blueprint Slider styles must not return to the bootstrap graph`);
    }
    for (const token of ["components/forms/index", "components/forms/controls", "components/forms/form-group", "components/forms/numeric-input"]) {
      if (source.includes(token)) {
        errors.push(`${file}: deferred Blueprint form styles must not return to the bootstrap graph (${token})`);
      }
    }
  }

  if (file === "apps/foundry-web/src/styles/vendor/_blueprint-inline-icons.scss") {
    for (const token of ["@function svg-icon", "small-tick", "small-minus", "Unsupported Blueprint inline icon"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the shared Blueprint inline-icon Sass helper is incomplete (${token})`);
      }
    }
  }

  if (file === "apps/foundry-web/src/styles/vendor/blueprint-deferred-forms.scss") {
    for (const token of [
      "./blueprint-inline-icons",
      "@blueprintjs/colors/lib/scss/colors",
      "@blueprintjs/core/src/common/variables",
      "@blueprintjs/core/src/common/variables-extended",
      "@blueprintjs/core/src/common/mixins",
      "components/forms/common",
      "components/forms/control-group",
      "components/forms/controls",
      "components/forms/form-group",
      "components/forms/label",
      "components/forms/numeric-input"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the deferred Blueprint form style boundary is incomplete (${token})`);
      }
    }
    const allowedFormPartials = new Set(["common", "control-group", "controls", "form-group", "label", "numeric-input"]);
    for (const match of source.matchAll(/@blueprintjs\/core\/src\/components\/forms\/([^"']+)/gu)) {
      if (!allowedFormPartials.has(match[1])) {
        errors.push(`${file}: deferred Blueprint forms must not absorb bootstrap or unused form styles (${match[1]})`);
      }
    }
  }

  if (file === "apps/foundry-web/src/styles/vendor/blueprint-slider.scss") {
    for (const token of [
      "@blueprintjs/colors/lib/scss/colors",
      "@blueprintjs/core/src/common/variables",
      "@blueprintjs/core/src/common/variables-extended",
      "@blueprintjs/core/src/common/mixins",
      "@blueprintjs/core/src/components/slider/slider"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the deferred Blueprint Slider style boundary is incomplete (${token})`);
      }
    }
    for (const match of source.matchAll(/@blueprintjs\/core\/src\/components\/([^"']+)/gu)) {
      if (match[1] !== "slider/slider") {
        errors.push(`${file}: the deferred Blueprint Slider boundary must not absorb other component styles (${match[1]})`);
      }
    }
  }

  if (file === "apps/foundry-web/src/styles/vendor/blueprint-toast.scss") {
    for (const token of [
      "@blueprintjs/colors/lib/scss/colors",
      "@blueprintjs/core/src/common/variables",
      "@blueprintjs/core/src/common/variables-extended",
      "@blueprintjs/core/src/common/mixins",
      "@blueprintjs/core/src/components/toast/toast"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the deferred Blueprint Toast style boundary is incomplete (${token})`);
      }
    }
  }

  if (file === "apps/foundry-web/src/styles/vendor/blueprint-file-input.scss") {
    for (const token of [
      "@blueprintjs/colors/lib/scss/colors",
      "@blueprintjs/core/src/common/variables",
      "@blueprintjs/core/src/common/variables-extended",
      "@blueprintjs/core/src/common/mixins",
      "@blueprintjs/core/src/components/forms/common",
      "@blueprintjs/core/src/components/forms/file-input"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the deferred Blueprint FileInput style boundary is incomplete (${token})`);
      }
    }
  }

  if (file === "apps/foundry-web/src/styles/vendor/blueprint-icon-font-variables.scss") {
    for (const token of ["$blueprint-icons-16-font", "$blueprint-icons-20-font", '"small-cross"', "$blueprint-icon-codepoints"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: the SVG-first Blueprint Sass adapter must retain its minimal Tag compatibility surface (${token})`);
      }
    }
    if (source.includes('@import "@blueprintjs/icons/lib/scss/blueprint-icons-16"')) {
      errors.push(`${file}: the SVG-first Blueprint Sass adapter must not restore the full legacy icon-font catalog`);
    }
  }

  if (file === "apps/foundry-web/vite.config.ts" && source.includes("defineConfig(")) {
    for (const token of [
      "find: /^@blueprintjs\\/icons\\/lib\\/scss\\/variables$/",
      "blueprint-icon-font-variables.scss",
      'silenceDeprecations: ["import", "if-function"]'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Blueprint Sass must stay behind the SVG-first Foundry adapter (${token})`);
      }
    }
  }

  if (isFoundryWebSourceFile(file) && /\.[cm]?[jt]sx?$/u.test(file) && !isFrontendTestFile(file)) {
    const importedBlueprintComponents = blueprintCoreImportNames(source);
    const deferredStyleOwners = foundryDeferredBlueprintStyleOwners.get(file);
    const unsupportedImports = importedBlueprintComponents.filter(
      (name) => !foundryBootstrapStyledBlueprintExports.has(name)
        && !deferredStyleOwners?.has(name)
        && !(foundryDeferredBlueprintFormExports.has(name) && isFoundryDeferredBlueprintFormsSource(file))
    );
    if (unsupportedImports.length > 0) {
      errors.push(`${file}: Blueprint component imports require an explicit Foundry style-boundary update (${[...new Set(unsupportedImports)].join(", ")})`);
    }
    for (const [component, stylesheet] of deferredStyleOwners ?? []) {
      if (importedBlueprintComponents.includes(component) && !source.includes(`import "${stylesheet}"`)) {
        errors.push(`${file}: deferred Blueprint component must import its interaction-owned stylesheet (${component}: ${stylesheet})`);
      }
    }
    const deferredFormsStylesheet = foundryDeferredBlueprintFormsOwners.get(file);
    if (deferredFormsStylesheet && !source.includes(`import "${deferredFormsStylesheet}"`)) {
      errors.push(`${file}: deferred Blueprint form owner must import its shared route stylesheet (${deferredFormsStylesheet})`);
    }
    if (/\bbp[456]-icon-[a-z0-9_-]+/u.test(source)) {
      errors.push(`${file}: Foundry TypeScript must render Blueprint icons through the SVG runtime instead of CSS-only icon-font classes`);
    }
  }
}

function checkFoundryAuthStyleOwnership(file, source, errors) {
  if (file === "apps/foundry-web/src/components/layout/ProductTopBar.tsx") {
    if (!source.includes('import("../support/AdminContactDialog")') || !source.includes("adminContactOpen ?")) {
      errors.push(`${file}: admin contact form and deferred Blueprint form styles must load only when the dialog opens`);
    }
    if (/^import(?!\s+type\b)[^;]*from\s*["']\.\.\/support\/AdminContactDialog["']/mu.test(source)) {
      errors.push(`${file}: ProductTopBar must not statically import the admin contact form`);
    }
  }
  if (file === "apps/foundry-web/src/styles/index.css") {
    for (const token of [
      "./auth.css",
      "./auth/foundry-hero.css",
      "./auth/auth-card.css",
      "./auth/account-settings-shell.css",
      "./auth/account-responsive-tables.css",
      "./auth/foundry-auth-overrides.css"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: bootstrap styles must not preload lazy authentication or account settings styles (${token})`);
      }
    }
  }

  if (file === "apps/foundry-web/src/styles/auth.css") {
    errors.push(`${file}: the legacy authentication style aggregator must not return to the bootstrap graph`);
  }

  const componentStyleContracts = new Map([
    ["apps/foundry-web/src/features/auth/FoundryAuthScreen.tsx", "./FoundryAuthScreen.css"],
    ["apps/foundry-web/src/features/auth/AccountSettingsPanel.tsx", "./AccountSettingsPanel.css"]
  ]);
  const ownedStyle = componentStyleContracts.get(file);
  if (ownedStyle && !source.includes(`import "${ownedStyle}"`)) {
    errors.push(`${file}: lazy authentication surface must import its owned split stylesheet (${ownedStyle})`);
  }

  const stylesheetContracts = new Map([
    [
      "apps/foundry-web/src/features/auth/FoundryAuthScreen.css",
      ["../../styles/auth/foundry-hero.css", "../../styles/auth/foundry-auth-overrides.css"]
    ],
    [
      "apps/foundry-web/src/features/auth/AccountSettingsPanel.css",
      ["../../styles/auth/account-settings-shell.css"]
    ]
  ]);
  const requiredImports = stylesheetContracts.get(file);
  if (requiredImports) {
    const actualImports = [...source.matchAll(/^@import\s+["']([^"']+)["'];?$/gmu)].map((match) => match[1]);
    if (
      actualImports.length !== requiredImports.length
      || requiredImports.some((specifier) => !actualImports.includes(specifier))
    ) {
      errors.push(`${file}: authentication stylesheet ownership must stay isolated (${requiredImports.join(", ")})`);
    }
  }
}

function checkFoundryInitialLoadArchitecture(file, source, errors) {
  checkFoundryBlueprintStyleBoundary(file, source, errors);
  checkFoundryAuthStyleOwnership(file, source, errors);
  if (file === "apps/foundry-web/src/i18n/loader.ts") {
    const localeSpecifiers = ["zh-CN", "en-US", "ja-JP", "de-DE"];
    if (localeSpecifiers.some((locale) => !source.includes(`import("./locales/${locale}")`))) {
      errors.push(`${file}: full locale dictionaries must remain on-demand chunks per locale`);
    }
    if (/\bfrom\s*["']\.\/(?:locales\/(?:zh-CN|en-US|ja-JP|de-DE)|catalogs\/(?:zh-CN|en-US|ja-JP|de-DE)\.json)["']/u.test(source)) {
      errors.push(`${file}: full locale dictionaries must not return to the eager bootstrap graph`);
    }
    if (!source.includes("messageCache") || !source.includes("messagePromises")) {
      errors.push(`${file}: locale loading must retain resolved caching and concurrent request deduplication`);
    }
  }
  if (file === "apps/foundry-web/src/main.tsx") {
    const configureIndex = source.indexOf("configureFoundryBlueprintIcons();");
    const renderIndex = source.indexOf("createRoot(rootElement)");
    if (
      !source.includes('from "./vendor/blueprint-icons-runtime"')
      || configureIndex < 0
      || renderIndex < 0
      || configureIndex > renderIndex
    ) {
      errors.push(`${file}: the Foundry Blueprint icon loader must be configured before the React root renders`);
    }
  }
  if (file === "apps/foundry-web/src/vendor/blueprint-icons-runtime.ts") {
    for (const token of [
      "foundryInitialShellBlueprintIconNames",
      "initialShellPaths16",
      "Icons.setLoaderOptions",
      "splitPathsBySizeLoader"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Blueprint icons must keep the shell-path cache and lazy full-catalog fallback (${token})`);
      }
    }
    if (/\bfrom\s*["']@blueprintjs\/icons["']/u.test(source)) {
      errors.push(`${file}: Blueprint icon runtime must use deep modules instead of the eager package barrel`);
    }
  }
  if (file === "apps/foundry-web/vite.config.ts" && source.includes("defineConfig(")) {
    for (const token of [
      "find: /^@blueprintjs\\/icons$/",
      "foundryInitialShellBlueprintIconNames",
      "blueprintIconPathsChunkFor",
      "vendor-blueprint-icons-shell-paths",
      "vendor-blueprint-icons-16px-paths-lazy",
      "vendor-blueprint-icons-20px-paths-lazy",
      "vendor-blueprint-icons-all-paths-loader-lazy",
      "vendor-blueprint-icons-split-paths-loader-lazy"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Blueprint icon paths must stay behind the Foundry runtime alias and explicit lazy chunks (${token})`);
      }
    }
  }
}

function checkFoundryHeavyInteractionBoundaries(file, source, errors) {
  const controlPanelRootFile = file.match(/^apps\/foundry-web\/src\/features\/control-panel\/([^/]+)$/u)?.[1];
  if (controlPanelRootFile && !new Set(["ControlPanel.tsx", "ControlPanel.css"]).has(controlPanelRootFile)) {
    errors.push(`${file}: Control Panel root must only contain the feature entrypoint and stylesheet aggregator`);
  }

  if (file === "apps/foundry-web/src/features/control-panel/shell/lazyControlPanelViews.ts") {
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
    for (const view of deferredViews) {
      if (!source.includes(`import("${view}")`)) {
        errors.push(`${file}: non-default Control Panel view must remain dynamically imported (${view})`);
      }
    }
    if (!source.includes("lazy(")) {
      errors.push(`${file}: Control Panel view registry must expose React lazy boundaries`);
    }
  }

  if (
    file === "apps/foundry-web/src/features/control-panel/ControlPanel.tsx"
    && source.includes("export function ControlPanel")
  ) {
    if (!source.includes('./shell/lazyControlPanelViews') || !source.includes("Suspense")) {
      errors.push(`${file}: Control Panel view rendering must use the lazy view registry behind Suspense`);
    }
    if (/^import(?!\s+type\b)[^;]*from\s*["']\.\/(?:panels\/[^"']+|long-turn-memory\/LongTurnMemoryPanel|model-registry\/ModelRegistry)["']/mu.test(source)) {
      errors.push(`${file}: non-default Control Panel views must not return to the home route graph`);
    }
    if (!source.includes("./model-registry/ModelRegistryModel")) {
      errors.push(`${file}: Control Panel state must use the pure model-registry model instead of importing lazy UI helpers`);
    }
  }

  if (file === "apps/foundry-web/src/features/control-panel/ControlPanel.css" && source.includes("long-turn-memory/LongTurnMemory.css")) {
    errors.push(`${file}: Control Panel home must not preload Long Turn Memory styles`);
  }
  if (file === "apps/foundry-web/src/features/control-panel/ControlPanel.css" && source.includes("{")) {
    errors.push(`${file}: Control Panel root stylesheet must remain an import-only aggregator`);
  }

  if (
    file === "apps/foundry-web/src/features/control-panel/long-turn-memory/LongTurnMemoryPanel.tsx"
    && !source.includes('./LongTurnMemory.css')
  ) {
    errors.push(`${file}: lazy Long Turn Memory view must own its stylesheet`);
  }

  if (
    file === "apps/foundry-web/src/features/control-panel/model-registry/ModelRegistry.tsx"
    && source.includes("export function ModelRegistry")
  ) {
    if (!source.includes("./ModelRegistryModel")) {
      errors.push(`${file}: model-registry UI must consume the pure model layer`);
    }
    for (const helper of ["newRegisteredModel", "newProviderConnection", "providerConnectionsForModels"]) {
      if (source.includes(`export function ${helper}`)) {
        errors.push(`${file}: model-registry state helper must stay in ModelRegistryModel (${helper})`);
      }
    }
  }

  if (file === "apps/foundry-web/vite.config.ts") {
    for (const eagerAggregate of ["/control-panel/panels/", "/control-panel/model-registry/"]) {
      if (source.includes(eagerAggregate)) {
        errors.push(`${file}: Control Panel dynamic views must not be collapsed by a directory-wide manual chunk (${eagerAggregate})`);
      }
    }
  }

  if (file === "apps/foundry-web/src/features/pipeline/view/PipelineBuilderAppView.tsx") {
    for (const deferredSurface of ["./PipelineBuilderGraphContent", "./PipelineBuilderOverlays"]) {
      if (!source.includes(`import("${deferredSurface}")`)) {
        errors.push(`${file}: Pipeline route surface must load on demand (${deferredSurface})`);
      }
    }
    if (!source.includes("Suspense")) {
      errors.push(`${file}: Pipeline route surfaces must render behind Suspense boundaries`);
    }
    if (/^import\s*\{[^}]*\b(?:PipelineBuilderGraphContent|PipelineBuilderOverlays)\b[^}]*\}\s*from\s*["']/mu.test(source)) {
      errors.push(`${file}: Pipeline graph and overlay surfaces must not return to the route entry chunk`);
    }
  }

  const deferredRouteSurfaceContracts = new Map([
    ["apps/foundry-web/src/features/notepad/Notepad.tsx", [
      ["./editor/NotepadEditor", "NotepadEditor"],
      ["./ai/NotepadAiCompanion", "NotepadAiCompanion"]
    ]],
    ["apps/foundry-web/src/features/agent-studio/AgentStudio.tsx", [
      ["./home/AgentStudioHome", "AgentStudioHome"],
      ["./editor/AgentStudioEditor", "AgentStudioEditor"],
      ["./wizard/AgentStudioWizard", "AgentStudioWizard"]
    ]],
    ["apps/foundry-web/src/features/aip-logic/AipLogic.tsx", [
      ["./builder/LogicBuilder", "LogicBuilder"]
    ]],
    ["apps/foundry-web/src/features/data-connection/DataConnectionApp.tsx", [
      ["./panels/SourceLivePage", "SourceLivePage"],
      ["./panels/SyncPlanner", "SyncPlanner"]
    ]],
  ]);
  const deferredRouteSurfaces = deferredRouteSurfaceContracts.get(file);
  if (deferredRouteSurfaces) {
    if (!source.includes("Suspense")) {
      errors.push(`${file}: heavy route surfaces must render behind Suspense boundaries`);
    }
    for (const [modulePath, component] of deferredRouteSurfaces) {
      if (!source.includes(`import("${modulePath}")`)) {
        errors.push(`${file}: heavy route surface must load on demand (${modulePath})`);
      }
      const staticImport = new RegExp(`^import\\s*\\{[^}]*\\b${component}\\b[^}]*\\}\\s*from\\s*["']${modulePath.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}["']`, "mu");
      if (staticImport.test(source)) {
        errors.push(`${file}: heavy route surface must not return to the entry chunk (${component})`);
      }
    }
  }

  const deferredInteractionSurfaceContracts = new Map([
    ["apps/foundry-web/src/features/notepad/editor/NotepadEditorDialogs.tsx", [
      ["./NotepadEditorDocumentDialogs", "NotepadEditorDocumentDialogs"],
      ["./NotepadEditorFormattingDialogs", "NotepadEditorFormattingDialogs"]
    ]],
    ["apps/foundry-web/src/features/control-panel/long-turn-memory/LongTurnMemoryPanel.tsx", [
      ["./LongTurnMemoryAgentStudioSurface", "LongTurnMemoryAgentStudioSurface"],
      ["./LongTurnMemoryDialogLayer", "LongTurnMemoryDialogLayer"]
    ]],
    ["apps/foundry-web/src/features/agent-studio/editor/AgentStudioEditor.tsx", [
      ["./AgentEvaluationPanel", "AgentEvaluationPanel"],
      ["./AgentMonitoringPanel", "AgentMonitoringPanel"],
      ["./AgentSessionLogsPanel", "AgentSessionLogsPanel"],
      ["./AgentUsagePanel", "AgentUsagePanel"]
    ]],
    ["apps/foundry-web/src/features/aip-logic/builder/LogicBuilderSecondarySurfaces.tsx", [
      ["./LogicBuilderPublishSuccess", "LogicBuilderPublishSuccessDialog"],
      ["./usage/LogicUsagePanel", "LogicUsagePanel"],
      ["./versions/LogicVersionHistoryPanel", "LogicVersionHistoryPanel"]
    ]],
    ["apps/foundry-web/src/features/workflow-lineage/app/WorkflowLineageApp.tsx", [
      ["../integrations/marketplace/WorkflowLineageMarketplacePanel", "WorkflowLineageMarketplacePanel"],
      ["../graph/color/WorkflowLineageNodeColorMenu", "WorkflowLineageNodeColorMenu"],
      ["../panels/WorkflowLineageResourceSearchPopover", "WorkflowLineageResourceSearchPopover"],
      ["../integrations/run-history/WorkflowLineageRunHistoryPanel", "WorkflowLineageRunHistoryPanel"],
      ["../security/WorkflowLineageSecurityAnalysisDialog", "WorkflowLineageSecurityAnalysisDialog"]
    ]]
  ]);
  const deferredInteractionSurfaces = deferredInteractionSurfaceContracts.get(file);
  if (deferredInteractionSurfaces) {
    if (!source.includes("Suspense")) {
      errors.push(`${file}: secondary interaction surfaces must render behind Suspense boundaries`);
    }
    for (const [modulePath, component] of deferredInteractionSurfaces) {
      if (!source.includes(`import("${modulePath}")`)) {
        errors.push(`${file}: secondary interaction surface must load on demand (${modulePath})`);
      }
      const staticImport = new RegExp(`^import\\s*\\{[^}]*\\b${component}\\b[^}]*\\}\\s*from\\s*["']${modulePath.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}["']`, "mu");
      if (staticImport.test(source)) {
        errors.push(`${file}: secondary interaction surface must not return to the parent chunk (${component})`);
      }
    }
  }

  if (file === "apps/foundry-web/src/features/pipeline/view/PipelineBuilderGraphContent.tsx") {
    const interactionEditors = [
      "../join/JoinEditor",
      "../model-inference/ModelBatchInferenceEditor",
      "../transform/TransformEditor"
    ];
    for (const editor of interactionEditors) {
      if (!source.includes(`import("${editor}")`)) {
        errors.push(`${file}: Pipeline interaction editor must load on demand (${editor})`);
      }
    }
    if (!source.includes("Suspense") || !source.includes("PipelineInteractionLoading")) {
      errors.push(`${file}: Pipeline interaction editors must render behind a stable Suspense loading boundary`);
    }
    if (/^import\s*\{[^}]*\b(?:JoinEditor|ModelBatchInferenceEditor|TransformEditor)\b[^}]*\}\s*from\s*["']/mu.test(source)) {
      errors.push(`${file}: Pipeline interaction editors must not return to the default canvas chunk`);
    }
  }

  if (file === "apps/foundry-web/src/features/pipeline/panels/PipelineOutputsPanel.tsx") {
    if (!source.includes('import("./PipelineDeployPanel")') || !source.includes("Suspense")) {
      errors.push(`${file}: Pipeline deployment UI must load only when deploy mode opens`);
    }
    if (/^import\s*\{\s*PipelineDeployPanel\s*\}\s*from\s*["']\.\/PipelineDeployPanel["']/mu.test(source)) {
      errors.push(`${file}: Pipeline deployment UI must not be a static output-panel dependency`);
    }
  }

  if (file === "apps/foundry-web/src/features/pipeline/panels/RunsTable.tsx") {
    if (!source.includes("./pipelineDeploymentPresentation") || source.includes("./PipelineDeployPanel")) {
      errors.push(`${file}: deployment history must depend on the presentation model, not the lazy deployment component`);
    }
  }

  if (file === "apps/foundry-web/src/features/pipeline/panels/PipelineDeployPanel.tsx") {
    for (const token of ["./pipelineDeploymentPresentation", "./styles/PipelineDeployPanel.css"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: lazy deployment component must own its presentation dependency and stylesheet (${token})`);
      }
    }
  }

  const pipelineInteractionStyles = {
    "apps/foundry-web/src/features/pipeline/join/JoinEditor.tsx": "./PipelineJoinEditor.css",
    "apps/foundry-web/src/features/pipeline/model-inference/ModelBatchInferenceEditor.tsx": "./ModelBatchInferenceEditor.css",
    "apps/foundry-web/src/features/pipeline/transform/TransformEditor.tsx": "./PipelineTransformEditor.css"
  };
  if (pipelineInteractionStyles[file] && !source.includes(pipelineInteractionStyles[file])) {
    errors.push(`${file}: lazy Pipeline interaction component must own its stylesheet (${pipelineInteractionStyles[file]})`);
  }

  if (file === "apps/foundry-web/src/features/pipeline/styles/PipelineBuilder.css") {
    for (const eagerStyle of ["PipelineJoinEditor.css", "PipelineTransformEditor.css", "ModelBatchInferenceEditor.css"]) {
      if (source.includes(eagerStyle)) {
        errors.push(`${file}: default Pipeline canvas must not preload interaction-only styles (${eagerStyle})`);
      }
    }
  }

  if (file === "apps/foundry-web/src/features/analysis/components/ContourWorkspacePrimaryBoards.tsx") {
    if (!source.includes('import("./ContourWorkspacePrimaryBoardViews")') || !source.includes("Suspense")) {
      errors.push(`${file}: Contour primary board views must remain behind the source-only workspace shell`);
    }
    for (const shellToken of [
      "ContourWorkspaceSourceCard",
      "ContourWorkspacePathOverview",
      "contourPrimaryBoardViewRequested"
    ]) {
      if (!source.includes(shellToken)) {
        errors.push(`${file}: Contour primary board shell must retain lightweight source ownership (${shellToken})`);
      }
    }
    if (/^import(?!\s+type\b)[^;]*from\s*["']\.\/ContourWorkspacePrimaryBoardViews["']/mu.test(source)) {
      errors.push(`${file}: Contour primary board view catalog must not return to the source-only workspace graph`);
    }
  }

  if (file === "apps/foundry-web/src/features/analysis/components/ContourWorkspacePrimaryBoardViews.tsx") {
    const deferredBoards = [
      "./ContourCalculationBoard",
      "./ContourDistributionBoard",
      "./ContourHistogramBoard",
      "./ContourMultiColumnEditorBoard"
    ];
    for (const board of deferredBoards) {
      if (!source.includes(`import("${board}")`)) {
        errors.push(`${file}: optional Contour board must load only when selected (${board})`);
      }
    }
    const deferredViewFamilies = [
      "./ContourSummaryBoardViews",
      "./ContourChartDashboardBoardViews",
      "./ContourGridBoardViews",
      "./ContourVisualizationBoardViews",
      "./ContourAggregationBoardViews"
    ];
    for (const family of deferredViewFamilies) {
      if (!source.includes(`import("${family}")`)) {
        errors.push(`${file}: Contour primary board family must load only when selected (${family})`);
      }
    }
    if (!source.includes("Suspense") || !source.includes("ContourBoardInsertionLoading")) {
      errors.push(`${file}: deferred Contour boards must retain an in-canvas Suspense fallback`);
    }
    if (/^import\s*\{[^}]*\b(?:ContourCalculationBoard|ContourDistributionBoard|ContourHistogramBoard|ContourMultiColumnEditorBoard)\b[^}]*\}\s*from\s*["']/mu.test(source)) {
      errors.push(`${file}: optional Contour boards must not return to the deferred primary view catalog`);
    }
    if (/^import(?!\s+type\b)[^;]*from\s*["']\.\/Contour(?:Summary|ChartDashboard|Grid|Visualization|Aggregation)BoardViews["']/mu.test(source)) {
      errors.push(`${file}: Contour primary board families must not collapse into the deferred catalog`);
    }
    if (/export\s+function\s+Contour(?:Summary|Chart|Grid|Heatmap|Pie|Map|TimeSeries|GroupBy|PivotTable)Board\b/u.test(source)) {
      errors.push(`${file}: Contour primary board implementations must remain owned by interaction families`);
    }
    if (!source.includes("renderShell = true") || !source.includes("renderShell ?")) {
      errors.push(`${file}: deferred Contour view catalog must allow the lightweight shell to remain the sole source-card owner`);
    }
  }

  const contourPrimaryFamilyContracts = new Map([
    ["apps/foundry-web/src/features/analysis/components/ContourSummaryBoardViews.tsx", ["ContourSummaryBoard"]],
    ["apps/foundry-web/src/features/analysis/components/ContourChartDashboardBoardViews.tsx", ["ContourChartBoard"]],
    ["apps/foundry-web/src/features/analysis/components/ContourGridBoardViews.tsx", ["ContourGridBoard"]],
    ["apps/foundry-web/src/features/analysis/components/ContourVisualizationBoardViews.tsx", ["ContourHeatmapBoard", "ContourPieBoard", "ContourMapBoard", "ContourTimeSeriesBoard"]],
    ["apps/foundry-web/src/features/analysis/components/ContourAggregationBoardViews.tsx", ["ContourGroupByBoard", "ContourPivotTableBoard"]]
  ]);
  const contourPrimaryFamilyExports = contourPrimaryFamilyContracts.get(file);
  if (contourPrimaryFamilyExports) {
    for (const board of contourPrimaryFamilyExports) {
      if (!source.includes(`export function ${board}`)) {
        errors.push(`${file}: Contour primary board family must own ${board}`);
      }
    }
    if (/^import(?!\s+type\b)[^;]*from\s*["']\.\/Contour(?:WorkspacePrimary|Summary|ChartDashboard|Grid|Visualization|Aggregation)BoardViews["']/mu.test(source)) {
      errors.push(`${file}: Contour primary board families must remain independently loadable`);
    }
  }

  if (file === "apps/foundry-web/src/features/analysis/components/ContourWorkspaceResultDataBars.tsx") {
    if (!source.includes('import("./ContourWorkspaceBoardResultDataBars")') || !source.includes("Suspense")) {
      errors.push(`${file}: Contour board result and data controls must remain deferred from the source-only footer`);
    }
    for (const shellToken of ["ContourWorkspaceSourceResultBar", "contourResultDataViewRequested"]) {
      if (!source.includes(shellToken)) {
        errors.push(`${file}: Contour result shell must retain its source-only fallback (${shellToken})`);
      }
    }
    if (/^import(?!\s+type\b)[^;]*from\s*["']\.\/ContourWorkspaceBoardResultDataBars["']/mu.test(source)) {
      errors.push(`${file}: Contour board result and data controls must not return to the source-only workspace graph`);
    }
  }

  if (file === "apps/foundry-web/src/features/analysis/hooks/useContourWorkspaceDerivedTables.ts") {
    for (const modelToken of [
      "contourProjectedMultiColumnTable",
      "buildContourJoinedTable",
      "contourExpressionTable",
      "contourRemoveDuplicatesTable",
      "analysisResultTable"
    ]) {
      if (!source.includes(modelToken)) {
        errors.push(`${file}: Contour derived table chain must retain one explicit result-handoff model (${modelToken})`);
      }
    }
    if (/<Contour[A-Z][A-Za-z]+Board\b/u.test(source)) {
      errors.push(`${file}: Contour derived table model must not own board rendering`);
    }
  }

  if (file === "apps/foundry-web/src/features/analysis/components/ContourWorkspaceOverlays.tsx") {
    if (!source.includes('import("./ContourJoinDatasetPicker")') || !source.includes("Suspense")) {
      errors.push(`${file}: Contour join dataset picker must load only when its overlay opens`);
    }
    if (/^import(?!\s+type\b)[^;]*from\s*["']\.\/ContourJoinDatasetPicker["']/mu.test(source)) {
      errors.push(`${file}: Contour join dataset picker must not return to the default workspace graph`);
    }
  }

  if (file === "apps/foundry-web/src/features/analysis/components/ContourJoinPanels.tsx") {
    if (source.includes("ContourJoinDatasetPicker")) {
      errors.push(`${file}: Contour join board and dataset picker must remain separate interaction modules`);
    }
  }

  if (file === "apps/foundry-web/src/features/analysis/components/lazyContourTransformBoards.ts") {
    for (const board of CONTOUR_TRANSFORM_BOARD_NAMES) {
      if (!source.includes(`import("./${board}")`)) {
        errors.push(`${file}: Contour transform board must remain interaction-scoped (${board})`);
      }
    }
    if (!source.includes('from "react"') || !source.includes("lazy(")) {
      errors.push(`${file}: Contour transform board catalog must retain React lazy boundaries`);
    }
    if (CONTOUR_TRANSFORM_STATIC_BOARD_IMPORT.test(source)) {
      errors.push(`${file}: Contour transform board catalog must not statically import board implementations`);
    }
  }

  if (file === "apps/foundry-web/src/features/analysis/components/ContourWorkspaceTransformBoards.tsx") {
    if (!source.includes('from "./lazyContourTransformBoards"')) {
      errors.push(`${file}: Contour transform renderer must resolve implementations through the lazy interaction catalog`);
    }
    for (const board of CONTOUR_TRANSFORM_BOARD_NAMES) {
      if (!source.includes(`<${board}`)) {
        errors.push(`${file}: Contour transform renderer must retain ${board}`);
      }
    }
    if (CONTOUR_TRANSFORM_STATIC_BOARD_IMPORT.test(source)) {
      errors.push(`${file}: Contour transform renderer must not statically import board implementations`);
    }
  }

  if (CONTOUR_TRANSFORM_MODEL_FILE.test(file)) {
    if (/from\s*["'](?:react|@blueprintjs\/core)["']/u.test(source) || /<Contour[A-Z][A-Za-z]+(?:\s|\/?>)/u.test(source)) {
      errors.push(`${file}: Contour transform model must remain UI-framework independent`);
    }
  }

  const contourTransformBoardMatch = file.match(CONTOUR_TRANSFORM_BOARD_FILE);
  if (contourTransformBoardMatch) {
    const modelImport = `../models/Contour${contourTransformBoardMatch[1]}Model`;
    if (!source.includes(modelImport)) {
      errors.push(`${file}: Contour transform board must delegate state and table logic to its pure model (${modelImport})`);
    }
  }

  if (file === "apps/foundry-web/src/features/analysis/AnalysisView.css") {
    if (!source.includes("contour-home-responsive.css")) {
      errors.push(`${file}: Analysis home must retain its dedicated responsive styles`);
    }
    for (const eagerStyle of [
      "contour-workspace-shell.css",
      "contour-workspace-boards.css",
      "contour-join-picker.css",
      "contour-picker-panels.css",
      "contour-chart-dashboard.css",
      "contour-responsive.css"
    ]) {
      if (source.includes(eagerStyle)) {
        errors.push(`${file}: Analysis home must not preload Contour workspace styles (${eagerStyle})`);
      }
    }
  }

  if (file === "apps/foundry-web/src/features/analysis/components/ContourAnalysisWorkspace.tsx") {
    if (!source.includes("../ContourAnalysisWorkspace.css")) {
      errors.push(`${file}: lazy Contour workspace must own its full workspace stylesheet`);
    }
    for (const deferredImplementation of [
      "./ContourWorkspacePrimaryBoardViews",
      "./ContourWorkspaceBoardResultDataBars"
    ]) {
      if (source.includes(deferredImplementation)) {
        errors.push(`${file}: Contour workspace composition must depend on lightweight shells, not deferred implementations (${deferredImplementation})`);
      }
    }
    if (!source.includes("../hooks/useContourWorkspaceDerivedTables")) {
      errors.push(`${file}: Contour workspace composition must delegate the derived table and result-handoff chain`);
    }
    if (!source.includes('import("./ContourWorkspaceSecondaryBoards")') || !source.includes("contourSecondaryBoardViewRequested")) {
      errors.push(`${file}: Contour secondary boards must remain behind their source-only demand boundary`);
    }
    if (/^import(?!\s+type\b)[^;]*from\s*["']\.\/ContourWorkspaceSecondaryBoards["']/mu.test(source)) {
      errors.push(`${file}: Contour secondary board implementations must not return to the source-only workspace graph`);
    }
    if (!source.includes('import("./ContourJoinPanels")') || !source.includes("Suspense")) {
      errors.push(`${file}: Contour join board must load only when the join interaction opens`);
    }
    if (/^import(?!\s+type\b)[^;]*\bContourJoinBoard\b[^;]*from\s*["']\.\/ContourJoinPanels["']/mu.test(source)) {
      errors.push(`${file}: Contour join board must not return to the default workspace graph`);
    }
    if (!source.includes('import("./ContourWorkspaceTransformBoards")') || !source.includes("contourTransformBoardViewRequested")) {
      errors.push(`${file}: Contour transform rendering must remain behind its source-only demand boundary`);
    }
    if (!source.includes("ContourBoardInsertionLoading") || !source.includes("<Suspense")) {
      errors.push(`${file}: lazy Contour transform boards must retain an in-canvas Suspense fallback`);
    }
    if (/^import(?!\s+type\b)[^;]*from\s*["']\.\/ContourWorkspaceTransformBoards["']/mu.test(source)) {
      errors.push(`${file}: Contour transform rendering must not return to the source-only workspace graph`);
    }
    if (source.includes('from "./lazyContourTransformBoards"') || CONTOUR_TRANSFORM_BOARD_NAMES.some((board) => source.includes(`<${board}`))) {
      errors.push(`${file}: Contour transform view wiring must remain owned by the deferred renderer`);
    }
    if (CONTOUR_TRANSFORM_STATIC_BOARD_IMPORT.test(source)) {
      errors.push(`${file}: Contour transform implementations must not return to the default workspace graph`);
    }
  }

  if (
    file === "apps/foundry-web/src/features/analysis/models/ContourSecondaryBoardDemandModel.ts"
    || file === "apps/foundry-web/src/features/analysis/models/ContourTransformBoardDemandModel.ts"
  ) {
    if (/from\s*["'](?:react|@blueprintjs\/core)["']/u.test(source) || /<Contour[A-Z][A-Za-z]+(?:\s|\/?>)/u.test(source)) {
      errors.push(`${file}: Contour board demand model must remain UI-framework independent`);
    }
  }
}

export function checkFoundryPlatformFrontendContract(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (
    isFoundryWebSourceFile(file)
    && !isFrontendTestFile(file)
    && !file.startsWith("apps/foundry-web/src/features/workshop/")
    && /^import(?!\s+type\b)[^;]*from\s*["']#shared\/workshop["']/mu.test(source)
  ) {
    errors.push(`${file}: non-Workshop frontend runtimes must import the lightweight #shared/workshop-resource identity contract`);
  }
  if (file === "apps/foundry-web/src/vendor/monaco-local-runtime.ts") {
    for (const token of [
      'monaco-editor/editor/editor.api.js',
      'import("./monaco-local-editor-core-features")',
      'import("./monaco-local-editor-assistance-features")',
      'import("./monaco-local-language-support")'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: local Monaco runtime must keep core, editor assistance, and language registration behind explicit boundaries (${token})`);
      }
    }
    if (/from\s+["']monaco-editor["']/u.test(source)) {
      errors.push(`${file}: local Monaco runtime must not import the package root because it registers every language and LSP module`);
    }
    if (source.includes("language/html/html.worker")) {
      errors.push(`${file}: local Monaco runtime must not restore the unused HTML worker`);
    }
  }
  if (file === "apps/foundry-web/src/vendor/FoundryMonacoEditor.tsx") {
    for (const token of ["configureMonacoLocalRuntime", 'state !== "ready"', "<Editor {...props}"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Monaco adapter must wait for local feature registration before mounting Editor (${token})`);
      }
    }
  }
  if (isFoundryWebSourceFile(file) && source.includes("ProductHomeBrand")) {
    errors.push(`${file}: application context chrome must not render a second product brand; keep CedgeCo. Foundry identity in ProductTopBar`);
  }
  if (
    isFoundryWebSourceFile(file) &&
    file !== "apps/foundry-web/src/shared/api.ts" &&
    !isFrontendTestFile(file) &&
    source.includes("fetch(")
  ) {
    errors.push(`${file}: Foundry web API calls must go through shared/api.ts helpers instead of direct fetch()`);
  }
  if (file === "apps/foundry-web/src/features/auth/useAccountSettingsController.ts") {
    if (!source.includes("/api/auth/me/sessions")) {
      errors.push(`${file}: account settings must use self-scoped /api/auth/me/sessions endpoints`);
    }
    if (source.includes("/api/auth/sessions")) {
      errors.push(`${file}: account settings must not use tenant-wide auth session administration endpoints`);
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/panels/SessionManagementPanel.tsx") {
    if (!source.includes("/api/auth/admin/sessions")) {
      errors.push(`${file}: Control Panel session administration must use explicit /api/auth/admin/sessions endpoints`);
    }
    if (
      !source.includes("PlatformAuthAdminSessionsResponse")
      || !source.includes("response.summary")
      || !source.includes("response.page.nextCursor")
      || !source.includes("adminSessionsPath")
    ) {
      errors.push(`${file}: Control Panel session administration must use exact summaries and tuple cursor pages`);
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/panels/sessionManagementModel.ts") {
    if (
      !source.includes("mergeSessionPages")
      || !source.includes("mergeKeyedItems")
      || source.includes("cursorIssuedAt")
      || source.includes("cursorSessionId")
    ) {
      errors.push(`${file}: session management model must remain transport-free and use linear keyed page merging`);
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/shared/authDirectories.ts") {
    if (
      !source.includes("adminSessionsPath")
      || !source.includes("cursorIssuedAt")
      || !source.includes("cursorSessionId")
      || !source.includes("collectCursorPages")
    ) {
      errors.push(`${file}: authentication directory client must own stable tuple cursor paths and shared traversal`);
    }
  }
  if (
    file.startsWith("apps/foundry-web/src/features/control-panel/")
    && source.includes("/api/auth/sessions")
  ) {
    errors.push(`${file}: Control Panel must not use the deleted ambiguous /api/auth/sessions route`);
  }
  if (file === "apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts") {
    const controlPanelDependencies = source.match(/controlPanel\s*:\s*\[([^\]]*)\]/)?.[1] ?? "";
    if (controlPanelDependencies.includes("aipControl")) {
      errors.push(`${file}: Control Panel base runtime data must not depend on AIP settings`);
    }
  }
  if (file.startsWith("apps/foundry-web/src/features/control-panel/")) {
    const legacyShellTokens = ["aip-control-frame", "aip-control-side", "aip-control-main", "aip-control-activity"];
    if (
      legacyShellTokens.some((token) => source.includes(token))
      || /(?:^|[^\w-])aip-control-page(?:["'\s{])/.test(source)
    ) {
      errors.push(`${file}: shared Control Panel shell must use control-panel-* classes, not deleted AIP shell classes`);
    }
    const legacyShellMessages = [
      "aipControl.controlPanel",
      "aipControl.navigation",
      "aipControl.allSettings",
      "aipControl.favoriteSettings",
      "aipControl.noFavoriteSettings",
      "aipControl.enrollment",
      "aipControl.suggestedFavorites",
      "aipControl.home.groupOrganization",
      "aipControl.activity"
    ];
    if (legacyShellMessages.some((key) => source.includes(key))) {
      errors.push(`${file}: shared Control Panel messages must not use deleted generic aipControl namespaces`);
    }
  }
  if (file === "apps/foundry-web/src/features/agent-lite/AgentLiteSessionPage.tsx") {
    if (!source.includes("./agentLiteSessionClient")) {
      errors.push(`${file}: Agent Lite page must use its feature-local temporary session client instead of owning API transport details`);
    }
    if (source.includes("../../shared/api")) {
      errors.push(`${file}: Agent Lite page must not import shared API transport directly; keep temporary session calls in agentLiteSessionClient.ts`);
    }
    if (source.includes("../agent-studio/services/agentStudioPersistence")) {
      errors.push(`${file}: Agent Lite page must not depend on Agent Studio persistence services; keep Lite session streaming feature-local`);
    }
  }
  if (file === "apps/foundry-web/src/features/agent-lite/agentLiteSessionClient.ts") {
    for (const token of [
      "/api/public/agent-lite/",
      "X-Agent-Lite-Access-Token",
      "X-Agent-Lite-Visitor-Token"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Lite anonymous transport must keep signed-link and visitor isolation in the feature-local client (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/identity/platform_auth_service.ts") {
    if (!source.includes('pathname.startsWith("/api/public/agent-lite/")')) {
      errors.push(`${file}: platform auth must explicitly allow only the dedicated Agent Lite public API prefix`);
    }
    if (source.includes('pathname.startsWith("/api/agents")')) {
      errors.push(`${file}: platform auth must never make the authenticated /api/agents control plane public`);
    }
  }
  if (file === "apps/api/src/routes/agent_lite_public.ts") {
    for (const token of [
      "verifyPlatformAgentLiteAccessToken",
      "platformAgentLiteVisitorActor",
      "markPlatformAgentLitePublicRequest",
      "platformAgentLiteAppResponse",
      "platformAgentLiteSessionResponse",
      "platformAgentLiteSessionFilesResponse",
      "platformAgentLiteRunResponse",
      "platformAgentLitePublisherCredentialActor",
      "publicAgentLiteProgress",
      "enforcePublicAgentLiteRunRateLimit"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: public Agent Lite routes must enforce signed-link access, visitor isolation, and minimal app disclosure (${token})`);
      }
    }
    if (source.includes("requireRouteUser") || source.includes("requireRoutePermission")) {
      errors.push(`${file}: public Agent Lite routes must not fall back to login-session authorization`);
    }
  }
  checkNotepadRuntimeBoundary(file, source, errors);
  checkDataConnectionSourceSecurityUx(file, source, errors);
  checkSqlStudioPanelBoundaries(file, source, errors);
  checkAppShellLazyImports(file, source, errors);
  checkAppShellRouteModelImports(file, source, errors);
  checkFeatureModelEntrypoints(file, source, errors);
  checkFeatureLocalSharedHelperEntrypoints(file, source, errors);
  checkFeatureLayerImports(file, source, errors);
  checkFoundryInitialLoadArchitecture(file, source, errors);
  checkFoundryHeavyInteractionBoundaries(file, source, errors);
  const lazyFeatureStyleContracts = {
    "apps/foundry-web/src/features/aip-logic/AipLogic.tsx": "../../styles/aip-logic.css",
    "apps/foundry-web/src/features/agent-studio/AgentStudio.tsx": "../../styles/agent-studio.css",
    "apps/foundry-web/src/features/data-connection/DataConnectionApp.tsx": "../../styles/data-connection.css",
    "apps/foundry-web/src/features/pipeline/PipelineBuilderRuntime.tsx": "../../styles/pipeline-builder.css",
    "apps/foundry-web/src/features/workshop/WorkshopCanonicalApp.tsx": "../../styles/workshop.css",
    "apps/foundry-web/src/features/marketplace/MarketplaceView.tsx": "../../styles/marketplace.css",
    "apps/foundry-web/src/features/files/FilesExplorer.tsx": "../../styles/files.css",
    "apps/foundry-web/src/features/code-repositories/CodeRepositories.tsx": "../../styles/code.css",
    "apps/foundry-web/src/features/workflow-lineage/app/WorkflowLineageApp.tsx": "../../../styles/workflow-lineage.css",
    "apps/foundry-web/src/features/analysis/AnalysisView.tsx": "../../styles/analysis-view.css"
  };
  if (lazyFeatureStyleContracts[file] && !source.includes(lazyFeatureStyleContracts[file])) {
    errors.push(`${file}: lazy Foundry feature must import its own split stylesheet (${lazyFeatureStyleContracts[file]})`);
  }
  if (file.startsWith("apps/foundry-web/src/features/aip-logic/") && !file.includes(".test.")) {
    for (const token of [
      "Swamp Thing",
      "Dracula",
      "Blood Manor",
      "The Soggy Bog",
      "The Spooky Bog",
      "Ghost of Mildred",
      "Pumpkin Jean"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Halloween RAG demo records/results must come from project resources and Logic runs, not AIP Logic UI hardcoding (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/aip-logic/builder/LogicBuilder.test.tsx") {
    for (const token of [
      "official-demo-halloween-rag-logic.json",
      "official-demo-halloween-rag-preview-runs.json",
      "hauntology_monsters_attributes.csv",
      "official Halloween Logic preview requires an explicit Monster object"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Halloween Logic builder fixtures must be loaded from demo project assets without default preview fallbacks (${token})`);
      }
    }
    for (const token of [
      "halloweenSwampThingRecommendation",
      "halloweenDraculaRecommendation",
      "function halloweenRagPreviewRun(monsterName =",
      "halloweenMonsterRecord(\""
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Halloween Logic builder tests must not maintain inline demo result or object fixtures (${token})`);
      }
    }
  }
  if (file === "apps/api/src/presets/platform/foundry_platform_demo_logic.ts") {
    for (const token of [
      "readOfficialDemoLogicFunction(\"official-demo-halloween-rag-logic.json\")",
      "OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID",
      'resourceType: "runtime-logic"',
      'surfaces: ["api", "agent_tool"]'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: official demo Logic functions must stay bound to project runtime-logic resources (${token})`);
      }
    }
    let halloweenLogicAsset = "";
    try {
      halloweenLogicAsset = readFileSync("apps/foundry-web/public/assets/demo-logic/official-demo-halloween-rag-logic.json", "utf8");
    } catch {
      errors.push(`${file}: official Halloween RAG Logic definition asset is missing`);
    }
    for (const token of [
      '"id": "logic.findBestHauntedHouseForMonster"',
      '"resourceId": "official-demo-halloween-rag-logic"',
      '"resourceType": "runtime-logic"',
      '"surfaces": ["api", "agent_tool"]'
    ]) {
      if (halloweenLogicAsset && !halloweenLogicAsset.includes(token)) {
        errors.push(`${file}: official Halloween RAG Logic asset must stay bound to project runtime-logic resources (${token})`);
      }
    }
    for (const token of [
      'resourceType: "runtime-workshop"',
      'surfaces: ["api", "agent_tool", "workshop"]'
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: official demo Logic functions must not bind back to Workshop resources or Workshop publication by default (${token})`);
      }
      if (halloweenLogicAsset.includes(token.replaceAll("'", "\""))) {
        errors.push(`${file}: official Halloween RAG Logic asset must not bind back to Workshop resources or Workshop publication by default (${token})`);
      }
    }
  }
  if (file === "apps/api/src/presets/platform/foundry_platform_demo_workshop.ts") {
    for (const token of [
      "readOfficialDemoWorkshopDraft(\"official-demo-halloween-rag-workshop-draft.json\")",
      "readOfficialDemoWorkshopDocumentChunks(\"official-demo-workshop-document-chunks.json\")",
      "WORKSHOP_RESOURCE_TYPE"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: official demo Workshop records must load project-bound demo assets instead of inline case payloads (${token})`);
      }
    }
    let halloweenWorkshopDraftAsset = "";
    try {
      halloweenWorkshopDraftAsset = readFileSync("apps/foundry-web/public/assets/demo-workshop/official-demo-halloween-rag-workshop-draft.json", "utf8");
    } catch {
      errors.push(`${file}: official Halloween RAG Workshop draft asset is missing`);
    }
    for (const token of [
      '"draftId": "official-demo-halloween-rag-workshop-draft"',
      '"resourceId": "official-demo-halloween-rag-workshop"',
      '"resourceType": "runtime-workshop"',
      '"projectBinding"',
      '"kind": "documentSearch"',
      '"actionId": "ontology:FlightTrainingIncidentReport:create"'
    ]) {
      if (halloweenWorkshopDraftAsset && !halloweenWorkshopDraftAsset.includes(token)) {
        errors.push(`${file}: official Halloween RAG Workshop draft asset must stay project-bound and workflow-backed (${token})`);
      }
    }
    for (const token of [
      "OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_DRAFT: WorkshopDraftRecord = {",
      "payload: {",
      "placedWidgets: [",
      "objectVariables: ["
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: official Halloween RAG Workshop draft payload must live in demo-workshop assets, not TS hardcoding (${token})`);
      }
    }
  }
  if (file === "apps/api/src/presets/platform/foundry_platform_ontology.ts") {
    if (!source.includes("readOfficialDemoOntologyContribution(\"official-demo-hauntology-ontology.json\")")) {
      errors.push(`${file}: official demo hauntology ontology must be loaded from demo-ontology assets`);
    }
    for (const token of [
      "Haunted house objects from the official demo hauntology pipeline.",
      "Monster objects from the official demo hauntology pipeline.",
      "Official demo hauntology RAG",
      "Search haunted houses by embedding"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: official demo hauntology ontology case payload must live in demo-ontology assets (${token})`);
      }
    }
    let hauntologyOntologyAsset = "";
    try {
      hauntologyOntologyAsset = readFileSync("apps/foundry-web/public/assets/demo-ontology/official-demo-hauntology-ontology.json", "utf8");
    } catch {
      errors.push(`${file}: official demo hauntology ontology asset is missing`);
    }
    for (const token of [
      '"id": "bdb3dd9c-302c-4290-8789-b565e9b6190c"',
      '"id": "b19ea211-5a73-4733-b02a-106a35e00b33"',
      '"resourceId": "official-demo-haunted-house-data-cleaning-pipeline"',
      '"resourceType": "data-pipeline"',
      '"logic.findBestHauntedHouseForMonster"'
    ]) {
      if (hauntologyOntologyAsset && !hauntologyOntologyAsset.includes(token)) {
        errors.push(`${file}: official demo hauntology ontology asset must stay project and Logic bound (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/DataConnectionApp.tsx") {
    for (const token of [
      "apiGet",
      "apiPost",
      "window.localStorage",
      "DataConnectionOperationResponse",
      "DataConnectionSourceSchemaResponse",
      "DataConnectionSourcePreviewResponse"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection app shell must delegate API and browser-local persistence to shared controllers (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/ControlPanel.tsx") {
    for (const token of [
      "function draftAipControlSettings",
      "settings: draftAipControlSettings",
      "apiPost<AipLlmConnectionTestResponse>(\"/api/aip-control/llm/probe\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AIP Control model probes must use draft settings without persisting first (${token})`);
      }
    }
    for (const functionName of ["testDefaultModelConnection", "testRegisteredModelConnection"]) {
      const match = source.match(new RegExp(`async function ${functionName}\\([\\s\\S]*?\\n  }`));
      if (match?.[0].includes("persistSettings(")) {
        errors.push(`${file}: ${functionName} must not save AIP settings before probing the draft model`);
      }
    }
    if (source.includes("ControlPanelLongTurnMemory") && !source.includes("<ControlPanelLongTurnMemory projectId={projectId}")) {
      errors.push(`${file}: Long Turn Memory must receive the active Control Panel project instead of falling back to a demo scope`);
    }
    for (const token of [
      "<ControlPanelActionRegistry authSession={authSession} projectId={projectId}",
      "<ControlPanelLogicGovernance authSession={authSession} projectId={projectId}",
      "<ControlPanelToolboxRegistry authSession={authSession} projectId={projectId}",
      "<ControlPanelModelingObjective",
      "models={models}\n              projectId={projectId}",
      "<ControlPanelRuntimeCapabilities authSession={authSession} projectId={projectId}"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Control Panel runtime governance views must receive the active project scope (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/long-turn-memory/longTurnMemoryRuntime.ts") {
    for (const token of [
      "longTurnMemoryScopeFromProject",
      "useLongTurnMemoryRuntime(labels: LongTurnMemoryRuntimeLabels, projectId: string | null | undefined)",
      "useState<LongTurnMemoryScopeInput>(() => longTurnMemoryScopeFromProject(initialProjectId))"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Long Turn Memory runtime scope must be initialized from the active project context (${token})`);
      }
    }
    for (const token of [
      "export const DEFAULT_SCOPE",
      "useState<LongTurnMemoryScopeInput>(DEFAULT_SCOPE)",
      "useLongTurnMemoryRuntime(labels: LongTurnMemoryRuntimeLabels)"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Long Turn Memory runtime must not default runtime API reads to demo project scope (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/long-turn-memory/longTurnMemoryDemoComponents.tsx") {
    if (source.includes("DEFAULT_SCOPE")) {
      errors.push(`${file}: Long Turn Memory demo media may use DEMO_SOURCE_MEDIA_SCOPE, but runtime DEFAULT_SCOPE must not leak into demo components`);
    }
    if (source.includes("longTurnMemorySourceMediaUrl(") && !source.includes("DEMO_SOURCE_MEDIA_SCOPE")) {
      errors.push(`${file}: Long Turn Memory demo media URLs must use the explicit demo media scope`);
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/services/dataConnectionClient.ts") {
    for (const token of [
      "apiGet<DataConnectionSourceSchemaResponse>",
      "apiPost<DataConnectionSourcePreviewResponse>",
      "apiGet<DataConnectionOperationsResponse>",
      "apiPost<DataConnectionOperationResponse>",
      "apiPost<DataConnectionSyncRunResponse>",
      "apiPost<PlatformProjectResourceResponse>",
      "/api/data-connection/operations",
      "/api/data-connection/syncs/run"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection API client must own backend source preview, operation audit, sync run, and output-folder contracts (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/useDataConnectionWorkbenchController.ts") {
    for (const token of ["readRecentSourceIds", "writeRecentSourceIds", "dataConnectionRecentSourcesStorageKey", "setRecentSourceIds((current) =>"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection workbench must not retain browser-local recent-source state (${token})`);
      }
    }
    if (!source.includes("onSourceOpened(source.id)")) {
      errors.push(`${file}: Data Connection workbench must emit persisted source access mutations`);
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/panels/ResourceManagementPanel.tsx") {
    for (const token of [
      "apiGet<ResourceManagementSummaryResponse>(\"/api/resource-management/summary\")",
      "summary.resourceRows",
      "summary.projectRecords"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Control Panel Resource Management must load inventory through the Resource Management summary contract (${token})`);
      }
    }
    for (const token of [
      "PlatformProjectListResponse",
      "PlatformProjectResourceListResponse",
      "/api/projects?limit=200",
      "/api/projects/${encodedProjectId}/resources"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Control Panel Resource Management must not rebuild inventory with per-project resource list reads (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/resource-management/ResourceManagement.tsx") {
    for (const token of [
      "apiGet<ResourceManagementSummaryResponse>(\"/api/resource-management/summary\")",
      "summary.resourceRows",
      "summary.projectRecords"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Resource Management page must load inventory through the Resource Management summary contract (${token})`);
      }
    }
    for (const token of [
      "loadResourceInventoryFallback",
      "PlatformProjectListResponse",
      "PlatformProjectResourceListResponse",
      "/api/projects?limit=200",
      "/api/projects/${encodedProjectId}/resources"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Resource Management page must not fall back to per-project resource list reads (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/useSourceCreationWizardController.ts") {
    for (const token of [
      "sourceProjectPickerRuntimeItems",
      "sourceProjectPickerRuntimeItems(projectLocationItems)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source wizard project choices must use active project locations or an explicit project-required placeholder (${token})`);
      }
    }
    if (/\bsourceProjectPickerItems\b/.test(source)) {
      errors.push(`${file}: Data Connection source wizard runtime defaults must not fall back to demo project picker items`);
    }
    for (const token of ["if (!projectId)", "createDataConnectionSource", "sourceRequestFromWizard"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source wizard must require project scope and persist a configured source through the shared creation contract (${token})`);
      }
    }
    if (source.includes("if (projectId && discoveredSource)")) {
      errors.push(`${file}: Data Connection source wizard must not treat persistence as an optional success-path side effect`);
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/SourceTypeCatalog.tsx") {
    for (const token of ['disabled={!sourceTypeSupportsWizardPersistence(sourceType)}']) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection Source Types without persistence contracts must not open setup flows (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/useSourceTypeCatalogController.ts") {
    for (const token of ['if (!sourceType || !sourceTypeSupportsWizardPersistence(sourceType)) return;', 'sourceTypeSupportsWizardPersistence(sourceType)']) {
      if (!source.includes(token)) {
        errors.push(`${file}: direct and More ways Source Type selection must reject connectors without persistence contracts (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/useDataConnectionWorkbenchController.ts") {
    for (const token of ["sourceCatalogFromLocationHref", "dataConnectionSourceCatalogUrlFromHref", 'url.searchParams.set("sourceCatalog", "true")', "replaceDataConnectionSourceCatalogRoute()"] ) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source catalog must use a durable URL route across registry refreshes (${token})`);
      }
    }
    for (const token of ["isRouteSourceNotFound", "!sourceMap.has(routeSource.sourceId)", "!isRouteSourceNotFound"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: unresolved Data Connection source routes must fail closed instead of falling back to the source home (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/sourceCreationModel.ts") {
    for (const pattern of [
      /export\s+const\s+sourceProjectPickerItems\b/,
      /\bitems\s*=\s*sourceProjectPickerItems\b/,
      /items\?\s*:\s*SourceProjectPickerItem\[\]/
    ]) {
      if (pattern.test(source)) {
        errors.push(`${file}: Data Connection source picker helpers must require explicit runtime project items instead of defaulting to demo project picker items`);
      }
    }
    for (const token of [
      'fallback = "Configured at runtime"',
      'fallback = "Configured"',
      'return "Agent host"',
      'return "Agent connectivity is configured."',
      'return "Managed sample dataset"'
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection UI must preserve authoritative endpoint, runtime, host, health, and diagnostic values (${token})`);
      }
    }
    for (const token of [
      "sourceType.configuration",
      "sourceTypeSupportsWizardPersistence"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: source creation must expose an explicit persistence-capability boundary (${token})`);
      }
    }
    for (const token of ["outputFolder", "exportConfiguration", "codeImportConfiguration", "emptyPostgresConnectionDraft", "postgresConnectionDraftReady"]) {
      if (source.includes(token)) {
        errors.push(`${file}: source creation must not retain wizard steps or drafts without persistence contracts (${token})`);
      }
    }
    for (const token of [
      "Bearer token preferred",
      "basic username/password fallback",
      "Bearer token or basic service account",
      "CODEBEAMER_TOKEN",
      "CODEBEAMER_USERNAME",
      "CODEBEAMER_PASSWORD"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Codebeamer credentials must remain owned by one registered connector service, without frontend auth fallback (${token})`);
      }
    }
    for (const token of ['new Set(["codebeamer-rest", "windchill-wrs"])', 'sourceType.id === "codebeamer-rest") return "connectorService"']) {
      if (source.includes(token)) {
        errors.push(`${file}: Codebeamer must not expose a platform wizard without a source persistence contract (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/sourceWizardPersistentSource.ts") {
    for (const token of ['status: "ready"', "sourceSkeletonFromSavedDiscoveredSource", "Saved object ref:", 'capabilities: ["Batch sync"]']) {
      if (source.includes(token)) {
        errors.push(`${file}: saved Data Connection sources must come from the API registry projection without frontend synthesis (${token})`);
      }
    }
    if (!source.includes("return response.projectedSource;")) {
      errors.push(`${file}: saved Data Connection source handoff must return the authoritative projectedSource`);
    }
  }
  if (
    file.startsWith("apps/foundry-web/src/features/data-connection/source-creation/")
    && file !== "apps/foundry-web/src/features/data-connection/source-creation/sourceCreationModel.ts"
    && !isFrontendTestFile(file)
    && /\bsourceProjectPickerItems\b/.test(source)
  ) {
    errors.push(`${file}: Data Connection source creation runtime files must not import demo project picker items`);
  }
  if (
    file.startsWith("apps/foundry-web/src/features/data-connection/")
    && !isFrontendTestFile(file)
  ) {
    for (const token of [
      "DataConnectionRestApiSourceWizardTutorial",
      "dataConnectionRestApiSourceWizardTutorial",
      "restApiSourceWizardSteps",
      "api.sandbox.training.palantir.com"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: planned REST API connectors must not retain a frontend training runtime or wizard contract (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/sourceWizardProjectDraftResource.ts") {
    for (const token of [
      "sourceWizardProjectDraftResourcePath",
      "sourceWizardProjectDraftResourceId(request)",
      "apiGet<PlatformProjectResourceResponse>(sourceWizardProjectDraftResourcePath(request))",
      "apiPatch<PlatformProjectResourceResponse>(resourcePath, body)",
      "apiDelete<PlatformProjectResourceResponse>(sourceWizardProjectDraftResourcePath({ projectId, sourceTypeId })"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source wizard project drafts must use the deterministic project resource id contract (${token})`);
      }
    }
    for (const token of [
      "PlatformProjectResourceListResponse",
      "loadSourceWizardProjectDraftResources",
      "resources?limit="
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection source wizard project drafts must not scan project resource lists (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/sourceLiveSyncConfigurationResource.ts") {
    for (const token of [
      "sourceLiveSyncConfigurationResourcePath",
      "sourceLiveSyncConfigurationResourceId(request)",
      "apiGet<PlatformProjectResourceResponse>(sourceLiveSyncConfigurationResourcePath(request))",
      "apiPatch<PlatformProjectResourceResponse>(resourcePath, body)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync configurations must use the deterministic project resource id contract (${token})`);
      }
    }
    for (const token of [
      "PlatformProjectResourceListResponse",
      "loadSourceLiveSyncConfigurationResources",
      "resources?limit="
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection sync configurations must not scan project resource lists (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/services/dataConnectionClient.ts") {
    for (const token of [
      "loadDataConnectionProjectResources",
      "resourceTypes: readonly string[]",
      "DATA_CONNECTION_PROJECT_RESOURCE_PAGE_LIMIT = 100",
      "loadDataConnectionProjectResourcePages",
      "loadAllProjectResources",
      "filters: { resourceType }",
      "pageSize: limitPerType",
      "signal",
      "uniqueResources"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection project resource reads must page bounded typed resources through the cursor contract (${token})`);
      }
    }
    for (const token of [
      "export function loadProjectResources",
      "export async function loadProjectResources",
      "apiGet<PlatformProjectResourceListResponse>(`/api/projects/${encodeURIComponent(projectId)}/resources`)",
      "resources?limit=500"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection project resource reads must not scan untyped project resource lists (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/analysis/services/analysisService.ts") {
    for (const token of [
      "ANALYSIS_PROJECT_RESOURCE_PAGE_LIMIT = 8",
      "resourceTypes = [\"upload-files\", \"runtime-analysis\"]",
      "loadAnalysisProjectResourcePages",
      "loadAllProjectResources",
      "filters: { resourceType }",
      "pageSize: limitPerType",
      "signal",
      "loadAnalysisProjectResource",
      "/resources/${encodeURIComponent(resourceId)}"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Analysis project resources must page typed resources through the cursor contract plus exact resource reads (${token})`);
      }
    }
    for (const token of [
      "limit = 500",
      "resources?limit=",
      "loadAnalysisProjectResources(projectId: string, limit"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Analysis project resources must not scan wide project resource lists (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/model/notepadProjectResources.ts") {
    for (const token of [
      "RUNTIME_NOTEPAD_RESOURCE_TYPE",
      "NOTEPAD_PROJECT_RESOURCE_PAGE_LIMIT = 100",
      "loadNotepadProjectResourcePages",
      "loadAllProjectResources",
      "filters: { resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE }",
      "pageSize: NOTEPAD_PROJECT_RESOURCE_PAGE_LIMIT",
      "signal"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Notepad project documents must page bounded runtime-notepad resources through the cursor contract (${token})`);
      }
    }
    if (source.includes("resources?limit=500")) {
      errors.push(`${file}: Notepad project documents must not scan wide project resource lists`);
    }
  }
  if (file === "apps/foundry-web/src/features/notepad/model/notepadKnowledgeSources.ts") {
    for (const token of [
      "RUNTIME_NOTEPAD_RESOURCE_TYPE",
      "NOTEPAD_KNOWLEDGE_SOURCE_PAGE_LIMIT = 100",
      "loadNotepadKnowledgeSourceResourcePages",
      "loadAllProjectResources",
      "filters: { resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE }",
      "pageSize: NOTEPAD_KNOWLEDGE_SOURCE_PAGE_LIMIT",
      "signal"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Notepad knowledge sources must page bounded runtime-notepad resources through the cursor contract (${token})`);
      }
    }
    if (source.includes("resources?limit=500")) {
      errors.push(`${file}: Notepad knowledge sources must not scan wide project resource lists`);
    }
  }
  if (file === "apps/foundry-web/src/features/agent-studio/model/documentationKnowledgeSources.ts") {
    for (const token of [
      "RUNTIME_NOTEPAD_RESOURCE_TYPE",
      "\"upload-files\"",
      "PROJECT_KNOWLEDGE_SOURCE_PAGE_LIMIT = 100",
      "loadProjectKnowledgeResourcePages",
      "loadAllProjectResources",
      "filters: { resourceType }",
      "pageSize: PROJECT_KNOWLEDGE_SOURCE_PAGE_LIMIT",
      "signal",
      "uniqueResources"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio documentation sources must page bounded typed project resources through the cursor contract (${token})`);
      }
    }
    if (source.includes("resources?limit=500")) {
      errors.push(`${file}: Agent Studio documentation sources must not scan wide project resource lists`);
    }
  }
  if (file === "apps/foundry-web/src/shared/projectResourcePagination.ts") {
    for (const token of [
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
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared project resource pagination must own URL construction, cancellation, and cursor traversal (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/shared/cursorPagination.ts") {
    for (const token of [
      "DEFAULT_CURSOR_PAGE_LIMIT",
      "options.signal?.throwIfAborted()",
      "seenCursors.has(key)",
      "exceeded the ${maxPages}-page safety limit",
      "exceeded the ${options.maxItems}-item safety limit",
      "returned a repeated cursor"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared cursor pagination must enforce cancellation and bounded progress (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/vertex/client/vertexClient.ts") {
    for (const token of [
      "loadAllProjectResources",
      'context: "Vertex graph directory"',
      "maxItems: 100_000",
      "signal"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Vertex graph discovery must use the bounded cancellable project resource directory (${token})`);
      }
    }
    if (source.includes("do {") || source.includes("while (cursor)")) {
      errors.push(`${file}: Vertex graph discovery must not restore manual cursor traversal`);
    }
  }
  if (file === "apps/foundry-web/src/features/vertex/controllers/useVertexController.ts") {
    for (const token of ["refreshAbortRef", "controller.signal", "refreshAbortRef.current?.abort()"] ) {
      if (!source.includes(token)) {
        errors.push(`${file}: Vertex resource refresh must cancel superseded and unmounted requests (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/gotham/services/gothamObjectSetHistoryFrameClient.ts") {
    for (const token of [
      "collectCursorPages",
      "maxPages: policy.maxPages",
      "loadedMembers >= policy.maxObjects",
      "signal"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Gotham history frames must use the shared bounded cancellable cursor traversal (${token})`);
      }
    }
    if (source.includes("seenCursors")) {
      errors.push(`${file}: Gotham history frames must not restore a local cursor loop`);
    }
  }
  if (file === "apps/foundry-web/src/features/map/model/resource/savedObjectSetPagination.ts") {
    for (const token of [
      "collectCursorPages",
      "objectIdsHasMore",
      "nextObjectIdsCursor?.trim()",
      "maxItems: options.maxItems",
      "signal: options.signal"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Map Saved ObjectSet paging must enforce shared bounded traversal (${token})`);
      }
    }
  }
  if ([
    "apps/foundry-web/src/features/map/runtime/overlays/mapObjectOverlayResolver.ts",
    "apps/foundry-web/src/features/map/model/templates/mapTemplateInstantiation.ts"
  ].includes(file) && (
    !source.includes("collectSavedObjectSetItems")
    || source.includes("seenCursors")
  )) {
    errors.push(`${file}: Map Saved ObjectSet consumers must delegate pagination to the shared model boundary`);
  }
  if (
    file === "apps/foundry-web/src/features/data-connection/dataConnectionModel.tsx"
    && source.includes("foundry_platform_connector_demo")
  ) {
    errors.push(`${file}: Data Connection explorer runtime fallbacks must not synthesize demo Postgres table names`);
  }
  if (file === "apps/foundry-web/src/features/data-connection/dataConnectionGraphModel.ts") {
    for (const token of [
      "graphPositionStorageKeyForProject",
      "readStoredGraphPositions",
      "writeStoredGraphPositions",
      "cleanupManualGraphPositions",
      "window.localStorage.removeItem(storageKey)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection browser-local graph storage must remain manual layout positions only (${token})`);
      }
    }
    for (const token of [
      "sources",
      "syncs",
      "operations",
      "schema",
      "preview"
    ]) {
      if (source.includes(`localStorage.setItem(${token}`) || source.includes(`localStorage.getItem(${token}`)) {
        errors.push(`${file}: Data Connection graph storage must not persist business data (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/styles/layout.css") {
    for (const token of [
      ".main-grid.home-app-grid .product-rail",
      ".app-shell.home-shell .product-rail",
      ".app-shell.home-shell .product-rail__item span",
      ".home-app-robot-icon"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: home shell must keep product rail and recommended app icon styling visible (${token})`);
      }
    }
    for (const selector of [".main-grid.home-app-grid .product-rail", ".app-shell.home-shell .product-rail"]) {
      const block = cssRuleBlock(source, selector);
      if (!block) {
        errors.push(`${file}: home shell must define ${selector}`);
      } else if (/display\s*:\s*none|visibility\s*:\s*hidden/.test(block)) {
        errors.push(`${file}: home shell product rail must not be hidden by ${selector}`);
      }
    }
  }
  if (file === "apps/foundry-web/src/styles/responsive.css") {
    for (const token of [
      ".app-shell.files-shell .product-rail",
      ".app-shell.home-shell .product-rail",
      "grid-template-rows: auto minmax(0, 1fr)",
      ".app-shell.home-shell .product-rail.collapsed .product-rail__item span"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: narrow shell layout must preserve product rail access for platform and home sections (${token})`);
      }
    }
    const homeRailBlock = cssRuleBlock(source, ".app-shell.home-shell .product-rail");
    if (!homeRailBlock.includes("display: grid")) {
      errors.push(`${file}: home product rail must be restored as a grid on narrow screens`);
    }
  }
  if (file === "apps/foundry-web/src/styles/aip-logic.css") {
    for (const token of [
      "@media (max-width: 520px)",
      ".logic-builder-side-rail",
      "overflow-x: hidden",
      "flex: 1 1 0",
      "min-width: 0"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AIP Logic small-screen rail must keep all seven actions visible without horizontal overflow (${token})`);
      }
    }
  }
  if (file === "apps/api/src/presets/platform_core_runtime_services.ts") {
    for (const factory of [
      "createFoundryConfigService",
      "createMarketplaceService",
      "createCodeService",
      "createMemoryService",
      "createWorkshopService",
      "createPlatformApplicationRegistryService",
      "createPlatformCoreAssistantService",
      "createPlatformAgentStudioService",
      "createPlatformAnalysisService"
    ]) {
      if (!source.includes(factory)) {
        errors.push(`${file}: source-neutral service bundle must expose ${factory} for foundry-platform`);
      }
    }
    if (!source.includes("agents: agentService")) {
      errors.push(`${file}: foundry-platform core bundle must expose Agent Studio through the agents runtime service`);
    }
    if (!source.includes("applications: createPlatformApplicationRegistryService") || !source.includes("workshop: workshopService")) {
      errors.push(`${file}: foundry-platform core bundle must expose the global application registry over published app producers`);
    }
    if (!source.includes("analysis: createPlatformAnalysisService")) {
      errors.push(`${file}: foundry-platform core bundle must expose Analysis through the analysis runtime service`);
    }
    for (const token of ["#windchill", "#agent/windchill", "plugins/windchill"]) {
      if (source.includes(token)) {
        errors.push(`${file}: platform core service bundle must stay source-neutral and must not import ${token}`);
      }
    }
    return;
  }
  if (file === "apps/api/src/presets/platform_core_runtime_seed.ts") {
    if (!source.includes("foundry-platform-starter-kit")) {
      errors.push(`${file}: foundry-platform marketplace seed must include the source-neutral starter kit`);
    }
    return;
  }
  if (file === "apps/api/src/presets/platform_demo_runtime_services.ts") {
    if (!source.includes("createPlatformCoreRuntimeServices as createPlatformDemoRuntimeServices")) {
      errors.push(`${file}: platform-demo service module must remain a thin wrapper over platform_core_runtime_services`);
    }
    return;
  }
  if (file === "apps/api/src/presets/platform_demo_runtime_assets.ts") {
    for (const section of [
      '"files"',
      '"agentStudio"',
      '"marketplace"',
      '"pipeline"',
      '"workflowLineage"',
      '"analysis"',
      '"workshop"',
      '"code"',
      '"governance"'
    ]) {
      if (!source.includes(`section: ${section}`)) {
        errors.push(`${file}: runtime assets must include Foundry frontend section ${section}`);
      }
    }
  }
  if (file === "apps/foundry-web/src/constants.ts") {
    if (!source.includes("WORKSHOP_ACTIVE_DRAFT_STORAGE_KEY")) {
      errors.push(`${file}: Foundry web storage keys may keep active Workshop draft navigation state`);
    }
    for (const token of [
      "FILE_FAVORITES_STORAGE_KEY",
      "WORKSHOP_DRAFT_STORAGE_KEY",
      "WORKSHOP_LEGACY_DRAFT_STORAGE_KEY",
      "platform-workshop-draft-v1",
      "platform.workshop.draft.v1"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workshop business drafts must not persist through browser-local storage (${token})`);
      }
    }
    for (const token of [
      "LOCAL_DRAFT_OBJECTS_KEY",
      "WORKSPACE_SAVED_AT_KEY",
      "platform-foundry-local-object-drafts",
      "platform-foundry-workspace-saved-at"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Foundry Config ontology drafts must not persist through browser-local workspace storage (${token})`);
      }
    }
  }
  if (isFoundryAppShellFile(file) || isFoundryAppModelFile(file)) {
    for (const token of [
      "LOCAL_DRAFT_OBJECTS_KEY",
      "WORKSPACE_SAVED_AT_KEY",
      "savedLocallyFallback",
      "objectConfigLocalFallback",
      "writeStorageItem(LOCAL_DRAFT_OBJECTS_KEY",
      "writeStorageItem(WORKSPACE_SAVED_AT_KEY"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Foundry Config ontology drafts must fail through platform save instead of browser-local fallback (${token})`);
      }
    }
    if (source.includes("workspacePathWithProjectId")) {
      errors.push(`${file}: workspace project context must live in history.state/workspace state, not in user-visible URL projectId parameters`);
    }
  }
  if (file === "apps/foundry-web/src/i18n/locales/en-US.ts" || file === "apps/foundry-web/src/i18n/locales/zh-CN.ts") {
    for (const token of [
      "draft is staged in this browser",
      "saved in this browser only",
      "object config was staged locally",
      "暂存在当前浏览器",
      "仅保存在当前浏览器",
      "暂存在本地"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Foundry Config ontology copy must not promise browser-local draft persistence (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workshop/WorkshopCanonicalApp.tsx") {
    for (const token of [
      "saveWorkshopDraftLocally",
      "saveLocalDraft",
      "workshop.savedLocal",
      "workshop.saveLocalFallback",
      "window.localStorage.getItem",
      "window.localStorage.setItem"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workshop business drafts must use platform save and must not fall back to browser-local draft persistence (${token})`);
      }
    }
    if (source.includes("NOTIONAL DATA - ONTOLOGIZE") || source.includes("NATIONAL DATA - ONTOLOGIZE")) {
      errors.push(`${file}: Workshop visible shell text must be sourced from i18n, not hard-coded notional strip text`);
    }
  }
  if (file === "apps/foundry-web/src/features/workshop/components/WorkshopTopbar.tsx") {
    if (source.includes("workshop.notionalStrip")) {
      errors.push(`${file}: Workshop topbar must not render demo-only notional-data chrome`);
    }
    if (source.includes("NOTIONAL DATA - ONTOLOGIZE") || source.includes("NATIONAL DATA - ONTOLOGIZE")) {
      errors.push(`${file}: Workshop visible shell text must be sourced from i18n, not hard-coded notional strip text`);
    }
  }
  if (file === "apps/foundry-web/src/features/workshop/workshopDraftStorage.ts") {
    for (const token of [
      "WORKSHOP_DRAFT_STORAGE_KEY",
      "WORKSHOP_LEGACY_DRAFT_STORAGE_KEY",
      "loadWorkshopDraft",
      "saveWorkshopDraftLocally",
      "normalizeWorkshopDraftPayload",
      "platform.workshop.draft.v1",
      "platform-workshop-draft-v1"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workshop draft storage may only keep active draft navigation state, not business draft payloads (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/workspace/pipelineWorkspacePersistence.ts") {
    for (const token of [
      "readPipelineLocalUploads",
      "writePipelineLocalUploads",
      "readPipelineLocalTransforms",
      "writePipelineLocalTransforms",
      "readPipelineLocalOutputs",
      "writePipelineLocalOutputs",
      "readPipelineLocalJoins",
      "writePipelineLocalJoins"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Pipeline browser-local cache must be layout-only; business workspace state belongs to platform persistence (${token})`);
      }
    }
    for (const token of [
      "localUploads: []",
      "localTransforms: []",
      "localJoins: []",
      "localOutputs: []"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Pipeline local cache reads must not restore business workspace state from browser storage (${token})`);
      }
    }
  }
  if (
    file === "apps/foundry-web/src/features/pipeline/pipelineLocalUploads.ts" ||
    file === "apps/foundry-web/src/features/pipeline/pipelineLocalTransforms.ts" ||
    file === "apps/foundry-web/src/features/pipeline/pipelineLocalOutputs.ts" ||
    file === "apps/foundry-web/src/features/pipeline/pipelineLocalJoins.ts"
  ) {
    for (const token of [
      "readPipelineLocal",
      "writePipelineLocal",
      "pipelineLocalUploadStore",
      "pipelineLocalTransformStore",
      "pipelineLocalOutputStore",
      "pipelineLocalJoinStore"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Pipeline local feature barrels must not expose browser-local business state persistence (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/usePipelineWorkspaceRemote.ts") {
    if (source.includes("Local storage remains the fallback")) {
      errors.push(`${file}: Pipeline remote workspace load failures must not claim browser-local fallback persistence`);
    }
  }
  if (file === "apps/foundry-web/src/features/workflow-lineage/app/WorkflowLineageApp.tsx") {
    for (const token of [
      "function saveLayoutSnapshot",
      "writeWorkflowLineageLayout",
      "nodePositions",
      "viewport",
      "leftCollapsed",
      "rightCollapsed",
      "previewCollapsed"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage may keep only browser-local graph layout preferences (${token})`);
      }
    }
    for (const token of [
      "function saveSnapshot",
      "Workflow relationship workspace saved locally",
      "workflow relationships saved locally",
      "writeStorageItem(relationship",
      "writeStorageItem(workflow"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workflow Lineage relationship state must use platform APIs, not browser-local workspace saves (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/i18n/locales/en-US.ts" || file === "apps/foundry-web/src/i18n/locales/zh-CN.ts") {
    for (const token of [
      '"workshop.savedLocal": "Saved locally',
      '"workshop.saveLocalFallback": "Saved locally',
      '"workshop.savedLocal": "已本地保存',
      '"workshop.saveLocalFallback": "已本地保存',
      "Pipeline workspace saved locally",
      "管道工作区已保存到本地",
      "Workflow relationship workspace saved locally",
      "工作流关系工作区已保存到本地"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Workshop and Foundry Config copy must not promise browser-local business saves (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/governance/Governance.tsx") {
    for (const token of [
      "/api/foundry-config/ontology-overlays/approvals?limit=12",
      "loadApprovalHistory",
      "approvalHistory",
      "governance-approval-history"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Governance must expose persisted ontology overlay approval history from the backend (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/analysis/platform_analysis.ts") {
    for (const token of [
      "PlatformAnalysisService",
      "AnalysisWorkspaceResponse",
      "saveObjectSet",
      "getSavedObjectSet",
      "analysis-default",
      "analysis-object-set",
      "objectMetrics",
      "relationshipMetrics",
      "scenarioMetrics"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Analysis service must materialize ontology-backed saved ObjectSets and workspace metrics (${token})`);
      }
    }
    for (const token of ["#windchill", "#agent/windchill", "plugins/windchill"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Analysis platform service must stay source-neutral and must not import ${token}`);
      }
    }
  }
  if (file === "apps/api/src/platform/applications/platform_applications.ts") {
    for (const token of [
      "#shared/applications",
      "PlatformApplicationRegistryService",
      "PlatformApplicationProducerAdapter",
      "platformApplicationDetail",
      "buildWorkshopPublishedAppsResponse",
      "buildWorkshopPublishedAppResponse",
      "listPublishedApps",
      "getPublishedApp",
      "workshopApplicationSummary",
      "agentApplicationSummary",
      "dependencies",
      "versionHistory",
      "producerDetailRoute",
      "platform.application-registry",
      "workshop.published",
      "agent.published",
      "selectionType: \"platformApplication\"",
      "applicationId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: global application registry must expose producer adapters, true detail, and source-neutral app metadata (${token})`);
      }
    }
    if (source.includes("listAll(")) {
      errors.push(`${file}: global application detail lookup must use producer adapters instead of listAll summary scans`);
    }
    for (const legacyType of ['selectionType: "workshopPublishedApp"', 'selectionType: "agentPublishedApp"']) {
      if (source.includes(legacyType)) {
        errors.push(`${file}: global application registry must not expose producer-local frontend selection types (${legacyType})`);
      }
    }
  }
  if (file === "packages/shared/src/asset_graph.ts") {
    for (const token of [
      "PlatformAssetKind",
      "PlatformAssetEdgeKind",
      "PlatformAssetKindDescriptor",
      "PlatformAssetEdgeKindDescriptor",
      "PlatformAssetGraphLineageResponse",
      "PlatformAssetImpactResponse",
      "PlatformAssetGraphNode",
      "PlatformAssetGraphEdge",
      "PlatformAssetGraphPersistenceProvenance",
      "PlatformAssetGraphValidationResult",
      "PlatformAssetGraphVisibilityRequest",
      "PlatformAssetGraphVisibilitySummary",
      "PlatformPrincipal",
      "PlatformAssetGraphSchemaResponse",
      "PlatformAssetGraphQueryResponse",
      "PlatformAssetGraphResponse",
      "visibility",
      "platform_asset_graph",
      "platform_asset_graph_schema",
      "platform_asset_graph_query",
      "platform_asset_graph_lineage",
      "platform_asset_impact",
      "platform_application",
      "saved_object_set",
      "business_capability"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform asset graph shared contract must expose typed nodes, edges, and response metadata (${token})`);
      }
    }
  }
  if (file === "apps/api/src/asset_graph/platform_asset_graph.ts") {
    for (const token of [
      "#shared/asset-graph",
      "buildPlatformAssetGraph",
      "materializePlatformAssetGraph",
      "loadPlatformAssetGraphForQuery",
      "./platform_asset_graph_builder.js",
      "./platform_asset_graph_runtime_projection.js",
      "persistenceNamespace",
      "ontology.registry",
      "actions.registry",
      "tools.registry",
      "data-connection.registry",
      "applications.registry",
      "objects.saved-object-sets",
      "applicationReferenceKindToAssetKind"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform asset graph must aggregate backend-owned platform registries (${token})`);
      }
    }
    for (const token of ["#windchill", "#agent/windchill", "plugins/windchill"]) {
      if (source.includes(token)) {
        errors.push(`${file}: platform asset graph must stay source-neutral and must not import ${token}`);
      }
    }
  }
  if (file === "apps/api/src/asset_graph/platform_asset_graph_runtime_projection.ts") {
    for (const token of [
      "addRuntimeAssetGraphNodes",
      "runtime.capabilities",
      "runtime.business-capabilities",
      "frontend_section",
      "business_capability"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform asset graph runtime projection must own runtime capabilities, navigation, scenarios, and business capability nodes (${token})`);
      }
    }
  }
  if (file === "apps/api/src/asset_graph/platform_asset_graph_builder.ts") {
    for (const token of [
      "#shared/asset-graph",
      "PlatformAssetGraphBuilder",
      "PLATFORM_ASSET_ONTOLOGY_SCHEMA_VERSION",
      "summarizePlatformAssetGraph",
      "validatePlatformAssetGraph",
      "nodeRoute"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform asset graph builder must own graph node/edge construction, routes, summary, and validation (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/asset_graph.ts") {
    for (const token of [
      "/api/assets/schema",
      "/api/assets/graph",
      "/api/assets/graph/query",
      "/api/assets/graph/lineage",
      "/api/assets/graph/impact",
      "/api/assets/graph/validate",
      "/api/assets/graph/snapshots/latest",
      "PlatformAssetGraphService",
      "assetGraph.schema",
      "assetGraph.materialize",
      "assetGraph.latestSnapshot",
      "assetGraph.validate",
      "assetGraph.query",
      "assetGraph.lineage",
      "assetGraph.impact",
      "assetGraphVisibilityRequest",
      "routeVisibilityRequest",
      "verified_session"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: asset graph route must stay a thin HTTP adapter over the asset graph route model and API service (${token})`);
      }
    }
    for (const token of [
      "materializePlatformAssetGraph",
      "loadPlatformAssetGraphForQuery",
      "queryPlatformAssetGraph",
      "tracePlatformAssetGraphLineage",
      "analyzePlatformAssetImpact",
      "applyPlatformAssetGraphVisibility",
      "platformAssetGraphSchema",
      "validatePlatformAssetGraph",
      "persistenceNamespace",
      "PlatformRuntime"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: asset graph route must not inline graph materialization, persistence, or query semantics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/asset_graph/route_model.ts") {
    for (const token of [
      "validateAssetGraphParams",
      "assetGraphParameterError",
      "assetGraphBuildRouteRequest",
      "assetGraphValidationRouteRequest",
      "assetGraphQueryRouteRequest",
      "assetGraphLineageRouteRequest",
      "assetImpactRouteRequest",
      "assetGraphVisibilityRequest",
      "defaultAssetGraphQueryScope",
      "platformAssetGraphSchema"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: asset graph route model must own URL parameter parsing and validation (${token})`);
      }
    }
    for (const token of ["IncomingMessage", "ServerResponse", "sendJson", "PlatformRuntime", "persistenceNamespace"]) {
      if (source.includes(token)) {
        errors.push(`${file}: asset graph route model must stay independent from HTTP responses and runtime persistence (${token})`);
      }
    }
  }
  if (file === "apps/api/src/asset_graph/platform_asset_graph_service.ts") {
    for (const token of [
      "PlatformAssetGraphService",
      "PlatformRuntimeProvider",
      "createPlatformAssetGraphService",
      "materializePlatformAssetGraph",
      "loadPlatformAssetGraphForQuery",
      "queryPlatformAssetGraph",
      "tracePlatformAssetGraphLineage",
      "analyzePlatformAssetImpact",
      "applyPlatformAssetGraphVisibility",
      "validatePlatformAssetGraph",
      "persistenceNamespace",
      "platformAssetGraphSchema"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: asset graph service must own materialization, snapshot persistence, and query use-cases (${token})`);
      }
    }
    for (const token of ["IncomingMessage", "ServerResponse", "sendJson", "URLSearchParams", "../http"]) {
      if (source.includes(token)) {
        errors.push(`${file}: asset graph service must stay independent from HTTP routing (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/assets/platform_asset_ontology.ts") {
    for (const token of [
      "PLATFORM_ASSET_ONTOLOGY_SCHEMA_VERSION",
      "platformAssetGraphSchema",
      "summarizePlatformAssetGraph",
      "validatePlatformAssetGraph",
      "applyPlatformAssetGraphVisibility",
      "queryPlatformAssetGraph",
      "tracePlatformAssetGraphLineage",
      "analyzePlatformAssetImpact"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform asset ontology facade must re-export schema, validation, and query semantics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/assets/platform_asset_graph_core.ts") {
    for (const token of [
      "PlatformAssetEdgeKindDescriptor",
      "summarizePlatformAssetGraph",
      "validatePlatformAssetGraph",
      "edgeAllowed",
      "ASSET_KIND_BY_ID",
      "EDGE_KIND_BY_ID"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform asset graph core must define summary and validation semantics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/assets/platform_asset_graph_utils.ts") {
    for (const token of [
      "normalizePlatformPrincipal",
      "VISIBILITY_MODES",
      "normalizeAssetGraphVisibilityRequest",
      "boundedAssetGraphLimit",
      "boundedAssetGraphDepth",
      "unique"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform asset graph utils must normalize visibility and traversal bounds (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/assets/platform_asset_graph_visibility.ts") {
    for (const token of [
      "applyPlatformAssetGraphVisibility",
      "principalHasAnyRoleOrPermission",
      "visibilityAllows",
      "nodeVisibilityDecision",
      "edgeVisibilityDecision"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform asset graph visibility must own projection semantics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/assets/platform_asset_graph_query.ts") {
    for (const token of [
      "queryPlatformAssetGraph",
      "normalizeQuery",
      "nodeMatchesQuery",
      "edgeMatchesQuery"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform asset graph query must own search semantics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/assets/platform_asset_graph_lineage.ts") {
    for (const token of [
      "tracePlatformAssetGraphLineage",
      "analyzePlatformAssetImpact",
      "traverseAssetGraph",
      "traversalCandidates",
      "impactSeverity"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform asset graph lineage must own traversal and impact semantics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/assets/platform_asset_ontology.ts" || file.startsWith("apps/api/src/platform/assets/platform_asset_graph_")) {
    for (const token of ["#windchill", "#agent/windchill", "plugins/windchill"]) {
      if (source.includes(token)) {
        errors.push(`${file}: platform asset ontology kernel must stay source-neutral and must not import ${token}`);
      }
    }
  }
  if (file === "apps/api/src/asset_graph/platform_asset_graph_persistence.ts") {
    for (const token of [
      "PlatformAssetGraphPersistence",
      "writeSnapshot",
      "readLatestSnapshot",
      "PlatformAssetGraphPersistedSnapshot"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform asset graph persistence contract must expose snapshot write/read boundaries (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/platform_persistence_extensions.ts") {
    for (const token of [
      "PlatformAssetGraphPersistence",
      "assetGraph?: PlatformAssetGraphPersistence",
      "PlatformWorkflowLineagePersistence",
      "workflowLineage?: PlatformWorkflowLineagePersistence"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform persistence extensions must expose source-neutral optional persistence adapters (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/platform_persistence_summary.ts") {
    for (const token of [
      "PlatformPersistenceAssetGraphUsage",
      "PlatformPersistenceWorkflowLineageUsage",
      "assetGraphs",
      "workflowLineage"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform persistence summary contract must expose graph and workflow lineage usage (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/platform_persistence_service.ts") {
    for (const token of [
      "PlatformPersistenceWriteOperation",
      "writeBatch"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform persistence service contract must expose batch write controls (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/platform_persistence_helpers.ts") {
    for (const token of [
      "rethrowConfiguredPersistenceError",
      "failed while"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform persistence helpers must fail loudly when configured persistence writes fail (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres.ts") {
    for (const token of [
      "createPostgresPlatformPersistenceDomains",
      "PostgresPlatformPersistenceDomains",
      "schema.verify(client)",
      "writeBatch",
      "begin",
      "applyPostgresWriteOperation"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL persistence must own platform asset graph snapshots, nodes, edges, latest pointer, and schema-backed records (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres_domains.ts") {
    for (const token of [
      "PostgresPlatformAssetGraphPersistence",
      "PostgresPlatformWorkflowLineagePersistence",
      "PostgresPlatformOntologyDefinitionPersistence",
      "PostgresPlatformProjectResourceFilePersistence"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL domain wiring must keep platform asset graph, workflow lineage, ontology, and project-resource-file persistence registered (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_asset_graph.ts") {
    for (const token of [
      "PostgresPlatformAssetGraphPersistence",
      "platform_asset_graph_snapshots",
      "platform_asset_nodes",
      "platform_asset_edges",
      "platform_asset_graph_latest",
      "asset_graph.snapshot.persisted"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL asset graph persistence must own snapshots, nodes, edges, and latest pointer writes (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_workflow_lineage.ts") {
    for (const token of [
      "PostgresPlatformWorkflowLineagePersistence",
      "platform_workflow_lineage_relationships",
      "platform_workflow_lineage_removed_edges",
      "workflow-lineage.relationship.upserted",
      "workflow-lineage.relationship.deleted"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL workflow lineage persistence must own dedicated relationship and removed-edge reads (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres_schema_model.ts") {
    for (const token of [
      "SCHEMA_FILE_PATTERN",
      "POSTGRES_SCHEMA_LOCK_KEY",
      "schemaChecksum",
      "checksum",
      "retiredModules",
      "Invalid retired PostgreSQL schema baseline module",
      "status = 'applied'",
      "markSchemaFileFailed"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL schema model must own runtime schema safety semantics (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/agents_published_apps.ts") {
    for (const token of [
      "PlatformAgentPublishedAppSummary",
      "PlatformAgentAppReferenceKind",
      "ontology_object_type",
      "saved_object_set",
      "tool",
      "assetReferences"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio shared contract must expose published app asset references (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/applications.ts") {
    for (const token of [
      "PlatformApplicationSummary",
      "PlatformApplicationDetail",
      "PlatformApplicationProducer",
      "PlatformApplicationSelectionType = \"platformApplication\"",
      "PlatformApplicationAssetReference",
      "PlatformApplicationDependency",
      "PlatformApplicationVersionRef",
      "dependencies",
      "versionHistory",
      "producerDetailRoute",
      "workshop.published",
      "agent.published",
      "ontology_object_type",
      "saved_object_set",
      "action_type",
      "tool"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: global application shared contract must expose producer-neutral asset references (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_services.ts") {
    if (!source.includes("PlatformAgentStudioService") || !source.includes("agents?: PlatformAgentStudioService")) {
      errors.push(`${file}: PlatformRuntimeServices must expose Agent Studio as the optional agents service`);
    }
    if (!source.includes("../../platform/agents/platform_agent_contract.js") || source.includes("../../platform/agents/platform_agents.js")) {
      errors.push(`${file}: PlatformRuntimeServices must import Agent Studio service contracts from platform_agent_contract, not the implementation barrel`);
    }
    if (!source.includes("PlatformAnalysisService") || !source.includes("analysis?: PlatformAnalysisService")) {
      errors.push(`${file}: PlatformRuntimeServices must expose Analysis as the optional analysis service`);
    }
    if (!source.includes("PlatformApplicationRegistryService") || !source.includes("applications?: PlatformApplicationRegistryService")) {
      errors.push(`${file}: PlatformRuntimeServices must expose the global application registry service`);
    }
  }
  if (file === "apps/foundry-web/src/types.ts") {
    if (!source.includes("PlatformAssetGraphResponse") || !source.includes("assetGraph: PlatformAssetGraphResponse | null")) {
      errors.push(`${file}: Foundry data model must carry the backend platform asset graph response`);
    }
    if (!source.includes("#shared/logic") || source.includes("export type LogicFunctionDefinition =") || source.includes("export type LogicFunctionRunRecord =")) {
      errors.push(`${file}: Foundry web must reuse #shared/logic contracts instead of copying Logic definitions locally`);
    }
  }
  if (file === "apps/foundry-web/src/main.tsx") {
    for (const forbiddenGlobalAsset of [
      "@ibm/plex-sans-sc/fonts",
      "@blueprintjs/icons/lib/css/blueprint-icons.css",
      "preloadBlueprintIcons",
      "IconNames"
    ]) {
      if (source.includes(forbiddenGlobalAsset)) {
        errors.push(`${file}: Foundry shell must not eagerly load global CJK/font-icon assets (${forbiddenGlobalAsset})`);
      }
    }
  }
  if (isFoundryAppShellFile(file)) {
    for (const token of [
      "renderRegisteredSection"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry shell must render sections through the section renderer manifest (${token})`);
      }
    }
    if (source.includes("switch (section)") || source.includes("function renderSection")) {
      errors.push(`${file}: Foundry shell must render sections through section-renderers, not a central section switch`);
    }
    for (const token of [
      "PlatformAuthSessionResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry shell must consume shared API response contracts (${token})`);
      }
    }
    for (const token of [
      "apiPost<{ draft: FoundryConfigDraftRecord }>",
      "apiPost<{ draft: FoundryConfigDraftRecord; validation:",
      "validation?: FoundryConfigValidation"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Foundry shell must not duplicate Foundry Config draft response DTOs inline (${token})`);
      }
    }
    for (const token of [
      "apiGet<{",
      "apiPost<{",
      "apiPut<{",
      "apiPatch<{",
      "apiDelete<{"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Foundry shell must not duplicate API response DTOs inline (${token})`);
      }
    }
    for (const featureImport of [
      "./features/aip-logic/AipLogic",
      "./features/agent-studio/AgentStudio",
      "./features/data-connection/DataConnectionApp",
      "./features/pipeline/PipelineBuilder",
      "./features/workshop/Workshop"
    ]) {
      if (source.includes(featureImport)) {
        errors.push(`${file}: Foundry shell must not import feature section components directly (${featureImport})`);
      }
    }
    if (source.includes("../features/analysis/ContourAnalysisSelectionSession")) {
      errors.push(`${file}: Foundry shell must import Contour analysis session state from shared/contour-analysis-session, not the Analysis feature`);
    }
    if (!/async function handleMarketplaceInstalled\(\)\s*\{\s*await load\(\);\s*\}/.test(source)) {
      errors.push(`${file}: Marketplace install completion must trigger a full runtime refresh through load()`);
    }
    if (!source.includes("onInstalled: handleMarketplaceInstalled")) {
      errors.push(`${file}: Foundry shell must pass the Marketplace install refresh handler through the section renderer context`);
    }
    if (/async function handleMarketplaceInstalled\(\)\s*\{\s*await refreshOntologyManager\(\);\s*\}/.test(source)) {
      errors.push(`${file}: Marketplace install completion must not only refresh the ontology manager`);
    }
    if (source.includes("onInstalled: () => void handleMarketplaceInstalled()")) {
      errors.push(`${file}: Foundry shell must pass handleMarketplaceInstalled directly so Marketplace can await refresh completion`);
    }
  }
  if (file === "apps/foundry-web/src/app/PublicMarketingRoutes.ts") {
    if (source.includes("../features/")) {
      errors.push(`${file}: public marketing route detection must not import feature modules into the app shell`);
    }
    if (!source.includes("../shared/marketing-routes")) {
      errors.push(`${file}: public marketing route detection must use the shared marketing route model`);
    }
  }
  if (file === "apps/foundry-web/src/components/layout/InspectorPane.tsx") {
    if (source.includes("../../features/agent-studio/model/agentStudioDiagnosticFocus")) {
      errors.push(`${file}: Inspector layout must import Agent Studio diagnostic protocol from shared/agent-studio-diagnostic-focus, not the Agent Studio feature`);
    }
  }
  if (file === "apps/foundry-web/src/components/layout/ObjectPreviewDock.tsx") {
    if (source.includes("../../features/assist/preview/ObjectPreviewDock.css")) {
      errors.push(`${file}: Object preview dock layout styles must live under styles/layout, not the Assist feature`);
    }
  }
  if (file === "apps/foundry-web/src/features/assist/RuntimeAssistDrawer.css") {
    if (source.includes("./preview/ObjectPreviewDock.css")) {
      errors.push(`${file}: Assist drawer styles must not bundle ObjectPreviewDock layout styles`);
    }
  }
  if (file === "apps/foundry-web/vite.config.ts") {
    for (const token of [
      "agent-studio-diagnostic-focus.ts",
      "agent-studio-diagnostic-payload.ts",
      "app-agent-diagnostic-runtime"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio diagnostic protocol must stay out of the generic app-shared runtime chunk (${token})`);
      }
    }
    for (const token of [
      "notepad-document-runtime",
      "vendor-notepad-collaboration",
      "vendor-notepad-editor",
      "vendor-maplibre"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: heavy Notepad and Workshop runtimes must stay in dedicated production chunks (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/workshop/components/WorkshopWidgets.tsx") {
    if (!source.includes("lazy(") || !source.includes('import("./WorkshopMapWidget")')) {
      errors.push(`${file}: Workshop map runtime must load only when a map widget is rendered`);
    }
    if (/^import\s+\{\s*WorkshopMapWidget\s*\}\s+from\s+["']\.\/WorkshopMapWidget["']/mu.test(source)) {
      errors.push(`${file}: Workshop map runtime must not be a static route dependency`);
    }
  }
  if (file === "apps/foundry-web/src/app/App.tsx" && source.includes("/api/ai/design")) {
    for (const token of [
      "projectScopedDesignJsonPath(projectContext?.id)",
      "canOpenDesignJson={Boolean(designJsonPath)}",
      "if (!designJsonPath) return;"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: App shell must not open project-scoped AI design JSON without an explicit project context (${token})`);
      }
    }
    if (source.includes("withProjectIdQuery(\"/api/ai/design\", projectContext?.id)")) {
      errors.push(`${file}: App shell must not pass an optional project id into the AI design JSON URL`);
    }
  }
  if (file === "apps/foundry-web/src/app/App.tsx") {
    if (/roles\.has\(["']platform-admin["']\)/.test(source)) {
      errors.push(`${file}: App shell must not infer platform administrator authority from a role name`);
    }
    for (const token of [
      "type SearchResult = PlatformSearchResponse[\"results\"][number];",
      "const searchTargetSections: readonly SectionId[]",
      "function sectionForSearchResult(",
      "function selectionForSearchResult(",
      "function projectIdForSearchResult("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: App shell search result routing must live in AppModel, not the shell component (${token})`);
      }
    }
    for (const token of [
      "../shared/foundry-draft-model",
      "function marketplaceInstallationDraftIds(",
      "function marketplaceInstallationDraft(",
      "function marketplaceInstallationSelection("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: App shell marketplace installation draft selection must load from MarketplaceInstallationModel on demand (${token})`);
      }
    }
    if (source.includes("handleOpenMarketplaceInstallation") && !source.includes("await import(\"./MarketplaceInstallationModel\")")) {
      errors.push(`${file}: App shell must dynamically import MarketplaceInstallationModel when opening marketplace installations`);
    }
    if (source.split(/\r?\n/).some((line) =>
      /^\s*import\s+(?!type\b).*from\s+["']\.\.\/shared\/create-object-type-model["']/.test(line)
    )) {
      errors.push(`${file}: App shell must load create-object-type runtime model on demand, not through a static runtime import`);
    }
    if (source.includes("handleSelect") && source.includes("datasetObjectCreateRequest") && !source.includes("import(\"../shared/create-object-type-model\")")) {
      errors.push(`${file}: App shell must dynamically import create-object-type initial state logic only for dataset object create selections`);
    }
  }
  if (isFoundryAppModelFile(file)) {
    for (const token of [
      "../shared/ontology-relations",
      "withProjectResourceQuery",
      "FoundryConfigDraftAction",
      "objectTypeDeletionImpact",
      "draftMatchesProject",
      "replaceDraftObjectsForProject"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: AppModel must stay shell-scoped; ontology workspace draft and deletion logic belongs in OntologyWorkspaceModel (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/app/hooks/useFoundryRuntimeData.ts") {
    for (const token of [
      "/api/assets/graph?limit=200",
      "core.asset-graph",
      "assetGraph"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry runtime data hook must load the backend platform asset graph (${token})`);
      }
    }
    for (const token of [
      "PROJECT_SCOPED_RUNTIME_DATA_DEPENDENCIES",
      "\"foundryConfig\"",
      "hasRuntimeService(runtime, \"foundryConfig\") && Boolean(requestProjectId)",
      "if (!requestProjectId) return null;"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry runtime data hook must not load project-scoped Foundry Config workspace data without a project context (${token})`);
      }
    }
    for (const token of [
      "\"applicationRegistry\"",
      "hasRuntimeService(runtime, \"applications\") && Boolean(requestProjectId)",
      "withProjectIdQuery(\"/api/apps?limit=50\", requestProjectId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry runtime data hook must not load the project application registry without a project context (${token})`);
      }
    }
    const projectScopedDependencyList = source.match(/PROJECT_SCOPED_RUNTIME_DATA_DEPENDENCIES\s*=\s*new Set<FoundryRuntimeDataDependency>\(\[([\s\S]*?)\]\)/)?.[1] ?? "";
    if (!projectScopedDependencyList.includes("\"dataConnection\"")) {
      errors.push(`${file}: Foundry runtime data hook must not load project-scoped Data Connection registries without a project context (PROJECT_SCOPED_RUNTIME_DATA_DEPENDENCIES includes "dataConnection")`);
    }
    for (const token of [
      "hasRuntimeService(runtime, \"dataConnection\") && Boolean(requestProjectId)",
      "withProjectIdQuery(\"/api/data-connection\", requestProjectId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry runtime data hook must not load project-scoped Data Connection registries without a project context (${token})`);
      }
    }
  }
  if (file.startsWith("apps/foundry-web/src/features/control-panel/panels/")) {
    if (source.includes("withProjectIdQuery(\"/api/data-connection\", projectId)")) {
      errors.push(`${file}: Control Panel panels must load Data Connection registries through loadProjectDataConnectionRegistry so missing project context cannot trigger an unscoped registry read`);
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/panels/NetworkEgressPanel.tsx") {
    for (const token of [
      "DataConnectionConnectorAgentsResponse",
      "connectorAgentsPath(projectId)",
      "/api/data-connection/agents",
      "agent.dispatchEgress?.decision",
      "agent.lease?.expiresAt",
      "agent.connectorIds.map"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Network Egress must render live connector Agent leases and enforced dispatch decisions (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/panels/GovernanceOverviewPanel.tsx") {
    for (const token of [
      "withProjectIdQuery(\"/api/runtime/capabilities\", projectId)",
      "loadProjectDataConnectionRegistry(projectId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Governance Overview must scope project-sensitive runtime and Data Connection reads to the active project (${token})`);
      }
    }
    if (source.includes("apiGet<RuntimeCapabilitiesResponse>(\"/api/runtime/capabilities\")")) {
      errors.push(`${file}: Governance Overview must not load runtime capabilities without active project scope`);
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/panels/RuntimeCapabilitiesPanel.tsx") {
    for (const token of [
      "projectId?: string | null",
      "withProjectIdQuery(\"/api/runtime/capabilities?includeValidation=true\", projectId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Runtime Capabilities validation must scope business capability reads to the active project (${token})`);
      }
    }
    if (source.includes("apiGet<RuntimeCapabilitiesResponse>(\"/api/runtime/capabilities?includeValidation=true\")")) {
      errors.push(`${file}: Runtime Capabilities validation must not load business capabilities without active project scope`);
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/panels/FoundrySuitePanel.tsx") {
    for (const token of [
      "projectId?: string | null",
      "withProjectIdQuery(\"/api/runtime/capabilities\", projectId)",
      "loadProjectDataConnectionRegistry(projectId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Foundry Suite must scope runtime and Data Connection posture reads to the active project (${token})`);
      }
    }
    if (source.includes("apiGet<RuntimeCapabilitiesResponse>(\"/api/runtime/capabilities\")")) {
      errors.push(`${file}: Foundry Suite must not load runtime capabilities without active project scope`);
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/panels/ContentSecurityPolicyPanel.tsx") {
    for (const token of [
      "projectId?: string | null",
      "withProjectIdQuery(\"/api/runtime/capabilities\", projectId)",
      "loadProjectDataConnectionRegistry(projectId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Content Security Policy must scope runtime and Data Connection posture reads to the active project (${token})`);
      }
    }
    if (source.includes("apiGet<RuntimeCapabilitiesResponse>(\"/api/runtime/capabilities\")")) {
      errors.push(`${file}: Content Security Policy must not load runtime capabilities without active project scope`);
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/panels/ModelingObjectivePanel.tsx") {
    for (const token of [
      "projectId?: string | null",
      "withProjectIdQuery(\"/api/runtime/capabilities\", projectId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Modeling Objective must scope runtime capability reads to the active project (${token})`);
      }
    }
    if (source.includes("apiGet<RuntimeCapabilitiesResponse>(\"/api/runtime/capabilities\")")) {
      errors.push(`${file}: Modeling Objective must not load runtime capabilities without active project scope`);
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/panels/ActionRegistryPanel.tsx") {
    for (const token of [
      "projectId?: string | null",
      "withProjectIdQuery(\"/api/action-types\", projectId)",
      "withProjectIdQuery(\"/api/runtime/capabilities\", projectId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Action Registry governance must scope action and runtime reads to the active project (${token})`);
      }
    }
    for (const token of [
      "apiGet<ActionTypeRegistryResponse>(\"/api/action-types\")",
      "apiGet<RuntimeCapabilitiesResponse>(\"/api/runtime/capabilities\")"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Action Registry governance must not load project-sensitive registries without active project scope (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/panels/ToolboxRegistryPanel.tsx") {
    for (const token of [
      "projectId?: string | null",
      "fetchToolboxRegistry()",
      "withProjectIdQuery(\"/api/action-types\", projectId)",
      "withProjectIdQuery(\"/api/runtime/capabilities\", projectId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Toolbox Registry governance must scope project-sensitive action and runtime reads while keeping the toolbox catalog global (${token})`);
      }
    }
    for (const token of [
      "apiGet<ActionTypeRegistryResponse>(\"/api/action-types\")",
      "apiGet<RuntimeCapabilitiesResponse>(\"/api/runtime/capabilities\")"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Toolbox Registry governance must not load project-sensitive registries without active project scope (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/control-panel/panels/LogicGovernancePanel.tsx") {
    for (const token of [
      "projectId?: string | null",
      "withProjectIdQuery(\"/api/logic/functions\", projectId)",
      "withProjectIdQuery(\"/api/logic/runs?limit=50\", projectId)",
      "withProjectIdQuery(\"/api/logic/eval-runs?limit=50\", projectId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic Governance must scope logic registry and history reads to the active project (${token})`);
      }
    }
    for (const token of [
      "apiGet<LogicRegistryResponse>(\"/api/logic/functions\")",
      "apiGet<LogicRunsResponse>(\"/api/logic/runs?limit=50\")",
      "apiGet<LogicEvalRunsResponse>(\"/api/logic/eval-runs?limit=50\")"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Logic Governance must not load project-sensitive logic data without active project scope (${token})`);
      }
    }
  }
  if (isOntologyWorkspaceModelFile(file)) {
    for (const token of [
      "return Boolean(projectId && scopedProjectId === projectId);",
      "if (!projectId) return current;"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Ontology workspace model must keep local draft fallbacks scoped to an explicit project (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/files/model/filesProjectModel.ts") {
    for (const token of [
      "if (id === \"action-type\") return \"ontology\";",
      "if (id === DATA_PIPELINE_RESOURCE_TYPE) return \"pipeline\";",
      "newResourceItemsFromRegistry"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Files create menu registry mapping must normalize backend resource descriptors to valid workspace sections (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/files/project/ProjectRowActions.tsx") {
    if (source.includes('searchParams.set("projectId"') || source.includes("searchParams.set('projectId'")) {
      errors.push(`${file}: copied project links must not expose project ids in user-visible URLs; copy the RID separately instead`);
    }
  }
  if (file === "apps/foundry-web/src/app/hooks/useOntologyWorkspaceActions.ts") {
    for (const token of [
      "FoundryConfigDraftResponse",
      "FoundryConfigDraftValidationResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: ontology workspace actions must consume shared Foundry Config draft response contracts (${token})`);
      }
    }
    for (const token of [
      "options.setWorkspaceNotice(options.i18n.t(\"workspace.platformDraftRequired\"));",
      "projectBinding: binding"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: ontology workspace actions must not create unscoped local fallback drafts without a project binding (${token})`);
      }
    }
    const missingBindingGuards = (source.match(/if \(!binding\) \{/g) ?? []).length;
    if (missingBindingGuards < 2) {
      errors.push(`${file}: ontology workspace actions must guard both create and save fallback paths against missing project binding`);
    }
  }
  if (file === "apps/foundry-web/src/section-renderers.tsx" || file === "apps/foundry-web/src/app/shell/section-renderers.tsx") {
    for (const token of [
      "SectionRendererContext",
      "sectionRenderers",
      "Record<SectionId, SectionRenderer>",
      "renderRegisteredSection",
      "lazy(",
      "Suspense",
      "onInstalled: () => Promise<void> | void;",
      "onInstalled={context.onInstalled}",
      "features/aip-logic/AipLogic",
      "features/agent-studio/AgentStudio",
      "overview",
      "aipLogic",
      "agentStudio",
      "governance"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: section renderer registry must define the Foundry section render manifest (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/overview/Overview.tsx") {
    if (source.includes("home.metricAssets")) {
      errors.push(`${file}: Foundry home should stay compact; backend asset graph coverage belongs in asset graph/inspector surfaces, not home metric cards`);
    }
    for (const token of [
      "home.welcomeNamed",
      "home.notionalStrip",
      "section: \"agentStudio\"",
      "icon: \"robot\"",
      "function HomeApplicationIcon",
      "home-app-robot-icon"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Overview home must keep localized chrome and a visible Agent Studio recommended-app icon (${token})`);
      }
    }
    for (const hardCodedLabel of [
      "NOTIONAL DATA - ONTOLOGIZE",
      "NATIONAL DATA - ONTOLOGIZE",
      "welcomeBack("
    ]) {
      if (source.includes(hardCodedLabel)) {
        errors.push(`${file}: Overview visible shell text must come from i18n, not hard-coded helpers (${hardCodedLabel})`);
      }
    }
    for (const unscopedAgentShortcut of [
      "agent-with-long-term-memory",
      "aip-agent-long-term-memory",
      "howtoaddlongturnmemory"
    ]) {
      if (source.includes(unscopedAgentShortcut)) {
        errors.push(`${file}: Overview home recents must not inject unscoped Agent Studio tutorial payloads (${unscopedAgentShortcut})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/runtime_capabilities.ts") {
    for (const token of ['"core.agents"', 'service: "agents"', '"/api/agents/apps"', '"/api/agents/:agentId/test-run"']) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime capabilities must advertise Agent Studio service route ${token}`);
      }
    }
    for (const token of ['"core.applications"', 'service: "applications"', '"/api/apps"']) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime capabilities must advertise the global application registry route ${token}`);
      }
    }
    for (const token of ['"core.analysis"', 'service: "analysis"', '"/api/analysis"']) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime capabilities must advertise Analysis service route ${token}`);
      }
    }
  }
  if (isPlatformRouteContributionSource(file)) {
    if (!source.includes("function agentRoute") || !source.includes('runtimeCapabilityService(runtime, "core.agents", "agents")')) {
      errors.push(`${file}: route registry must wire Agent Studio through a runtime-aware core.agents route contribution`);
    }
    if (!source.includes('runtimeCapabilityService(runtime, "core.objects", "objects")')) {
      errors.push(`${file}: Agent Studio routes must receive core.objects for saved ObjectSet variable validation`);
    }
    if (!source.includes("handleAnalysisRoutes") || !source.includes('serviceRoute("core.analysis", "analysis"')) {
      errors.push(`${file}: route registry must wire Analysis through the core.analysis capability`);
    }
    if (!source.includes("handleApplicationRoutes") || !source.includes('serviceRoute("core.applications", "applications"')) {
      errors.push(`${file}: route registry must wire the global application registry through core.applications`);
    }
  }
  if (file === "apps/api/src/routes/applications.ts") {
    for (const token of [
      "/api/apps",
      "PlatformApplicationRegistryService",
      "url.searchParams.get(\"producer\")",
      "applications.list",
      "applications.get"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: application routes must expose the platform application registry contract (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/analysis.ts") {
    for (const token of [
      "/api/analysis",
      "PlatformAnalysisService",
      "analysis.workspace"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Analysis routes must expose the backend Analysis workspace contract (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/agents.ts") {
    for (const token of [
      "/api/agents",
      "/draft",
      "/publish",
      "/test-run",
      "/api/agents/apps",
      "listPublishedApps",
      "getPublishedApp",
      "PlatformAgentListResponse",
      "PlatformAgentDraftResponse",
      "PlatformAgentPublishedAppsResponse",
      "PlatformAgentPublishedAppResponse",
      "HttpRouteError",
      "./agent_route_common.js",
      "handleAgentSessionRoutes"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio routes must expose registry/draft/publish/test-run backend contract (${token})`);
      }
    }
    if (source.includes("../platform/agents/platform_agents.js")) {
      errors.push(`${file}: Agent Studio routes must not import concrete implementation barrel types`);
    }
    for (const token of [
      "sendJson(response, await context.agents.",
      "sendJson(response, {\\n          ok: true,\\n          kind: \"agent_draft\""
    ]) {
      if (source.includes(token.replaceAll("\\n", "\n"))) {
        errors.push(`${file}: Agent Studio routes must type successful API responses with shared agent DTOs (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/agent_run_routes.ts") {
    for (const token of [
      "PlatformAgentRunFeedbackRequest",
      "PlatformAgentRunFeedbackResponse",
      "PlatformAgentRunJobEnqueueRequest",
      "PlatformAgentRunRequest",
      "PlatformAgentRunResponse",
      "PlatformAgentRunsResponse",
      "sendJson(response",
      "./agent_route_common.js"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Run routes must expose the shared run lifecycle contract (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/agent_route_common.ts") {
    for (const token of [
      "PlatformAgentStudioService",
      "objects?: PlatformObjectService",
      "../platform/agents/platform_agent_contract.js",
      "routeErrorStatus",
      "requireRouteProjectAccess",
      "withCurrentAgentActor",
      "delete safeBody.organizationId",
      "delete safeBody.spaceId",
      "tenantScope.organizationId",
      "tenantScope.spaceId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared Agent route infrastructure must preserve service, scope, actor, and streaming error contracts (${token})`);
      }
    }
    if (source.includes("../platform/agents/platform_agents.js")) {
      errors.push(`${file}: shared Agent route infrastructure must not import concrete implementation barrel types`);
    }
  }
  if (file === "apps/api/src/routes/agent_session_routes.ts") {
    for (const token of [
      "handleAgentSessionRoutes",
      "/api/agents/sessions/cleanup",
      "/api/agents/:agentId/sessions/:sessionId/runs/stream",
      "requireAgentProjectAccess",
      "PLATFORM_PERMISSION_AGENT_RUN",
      "PLATFORM_PERMISSION_PLATFORM_ADMIN"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent session routes must preserve lifecycle, scope, permission, and streaming contracts (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/agent-studio/AgentStudio.tsx") {
    for (const token of [
      "apiGet",
      "apiPost",
      "apiPut",
      "/api/agents",
      "/api/object-sets/save",
      "OntologyRegistryResponse",
      "ToolboxListResponse",
      "ToolboxToolsResponse",
      "ToolResultResponse"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Agent Studio container must delegate backend API contracts to hooks and services (${token})`);
      }
    }
    for (const token of [
      "apiGet<{",
      "apiPost<{",
      "apiPut<{",
      "apiPatch<{",
      "apiDelete<{"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Agent Studio UI must not duplicate API response DTOs inline (${token})`);
      }
    }
    for (const token of [
      "AgentStudioHome",
      "AgentStudioWizard",
      "AgentStudioEditor",
      "platformApplication"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio container must delegate localized UI surfaces to structured modules (${token})`);
      }
    }
    for (const hardCodedLabel of [
      "copyByLocale",
      "Search agents...",
      "New AIP Agent",
      "Agent configuration",
      "Add application variable",
      "Type a command...",
      "NOTIONAL DATA - ONTOLOGIZE"
    ]) {
      if (source.includes(hardCodedLabel)) {
        errors.push(`${file}: Agent Studio text must not use local English literals or component-local locale maps (${hardCodedLabel})`);
      }
    }
    if (source.includes("{agentRows.map")) {
      errors.push(`${file}: Agent Studio home must not render only the static fallback agentRows list`);
    }
    for (const token of [
      "fallbackAgentRows",
      "fallbackObjectTypeOptions",
      "objectTypePresets",
      "draftLocalFallback",
      "AgentOntologyRegistryResponse"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Agent Studio must not render frontend fallback registry/object-type data (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/agent-studio/model/copy.ts") {
    for (const token of [
      "export function studioCopy",
      "agentStudio.homeSubtitle"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio copy model must source reusable visible text from the shared i18n dictionary (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/agent-studio/services/agentStudioPersistence.ts") {
    for (const token of [
      "#shared/agents",
      "apiGet",
      "apiPost",
      "apiPut",
      "/api/agents",
      "PlatformAgentDraftResponse",
      "PlatformAgentRunResponse",
      "PlatformAgentTestRunResponse",
      "PlatformProjectResourceResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio persistence service must own agent draft, publish, run, and project resource API contracts (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/agent-studio/hooks/useAgentLibrary.ts") {
    for (const token of [
      "apiGet",
      "/api/agents",
      "/api/apps?producer=agent",
      "PlatformAgentListResponse",
      "PlatformApplicationsResponse",
      "agentRowsForView"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio library hook must consume backend agent list and published app contracts (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/agent-studio/hooks/useAgentStudioRegistries.ts") {
    for (const token of [
      "#shared/ontology",
      "OntologyRegistryResponse",
      "RegisteredToolDescriptor",
      "ToolboxDescriptor",
      "apiGet",
      "fetchToolboxRegistry",
      "fetchToolboxTools"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio registries hook must consume ontology, action, logic, and toolbox API contracts (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/agent-studio/hooks/useAgentApplicationVariables.ts") {
    for (const token of [
      "apiPost",
      "/api/object-sets/save",
      "savedObjectSetId",
      "ObjectSetSaveResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio application variable hook must own object-set save contract (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/agent-studio/hooks/useAgentRunInspector.ts") {
    for (const token of [
      "ToolResultResponse",
      "apiGet",
      "apiPost",
      "/tool-results/",
      "/feedback"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio run inspector hook must own run history, tool result, and feedback API contracts (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/agent-studio/editor/EditorConfigurationPanel.tsx") {
    for (const token of [
      "agentStudio.agentConfiguration"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio editor configuration text must be sourced from the shared i18n dictionary (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/agent-studio/editor/ApplicationStateSection.tsx") {
    if (!source.includes("agentStudio.addApplicationVariable")) {
      errors.push(`${file}: Agent Studio application variable text must be sourced from the shared i18n dictionary (agentStudio.addApplicationVariable)`);
    }
  }
  if (file === "apps/foundry-web/src/features/agent-studio/editor/AgentStudioEditor.tsx") {
    for (const token of [
      "agentStudio.commandPlaceholder"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent Studio editor command text must be sourced from the shared i18n dictionary (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/aip-logic/AipLogic.tsx") {
    for (const token of [
      "/api/logic/previews",
      "/api/logic/eval-runs",
      "LogicBuilder",
      "localizeDraftDefinition",
      "ProjectLogicDraftResponse",
      "ProjectLogicDraftRouteRequest",
      "ProjectLogicListResponse",
      "LogicEvalRunsResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AIP Logic page container must keep API orchestration and delegate builder rendering (${token})`);
      }
    }
    for (const token of [
      "type ProjectLogicDraftResponse =",
      "type ProjectLogicListResponse =",
      "type LogicDraftResponse ="
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: AIP Logic page must consume shared logic API response contracts, not local aliases (${token})`);
      }
    }
    for (const token of [
      "readSavedDraftSnapshot",
      "draftConfigStorage",
      "platform-aip-logic-draft-snapshot",
      "window.localStorage"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: AIP Logic page must restore drafts from platform APIs, not browser-local draft snapshots (${token})`);
      }
    }
    for (const token of [
      "apiGet<{",
      "apiPost<{",
      "apiPut<{",
      "apiPatch<{",
      "apiDelete<{"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: AIP Logic page must not duplicate API response DTOs inline (${token})`);
      }
    }
  }
  if (file.startsWith("apps/foundry-web/src/features/aip-logic/")) {
    for (const hardCodedLabel of [
      "Add interface",
      "Start with a template",
      "Bulk test",
      "No value set",
      "Recent preview runs",
      "Token usage by model",
      "NATIONAL DATA - ONTOLOGIZE",
      "NOTIONAL DATA - ONTOLOGIZE"
    ]) {
      if (source.includes(hardCodedLabel)) {
        errors.push(`${file}: AIP Logic builder text must be sourced from i18n, not hard-coded (${hardCodedLabel})`);
      }
    }
    for (const browserOwnedRunLogic of [
      "function buildDraftPreviewRun",
      "function buildDraftTrace",
      "runId: \"draft-preview-run\"",
      "draft.model.",
      "function DraftIncidentReportCard",
      "function draftIncidentHazards",
      "\"5.73s\""
    ]) {
      if (source.includes(browserOwnedRunLogic)) {
        errors.push(`${file}: AIP Logic preview runs, trace, and token usage must come from /api/logic/previews, not browser-owned execution logic (${browserOwnedRunLogic})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/aip-logic/builder/LogicBuilder.tsx") {
    for (const token of [
      "InitialBuilderCanvas",
      "LogicBuilderBottomPanel",
      "InitialPreviewRunPanel",
      "ConfiguredBuilderCanvas",
      "ConfiguredRunPanel",
      "LogicDraftDeleteResponse",
      "ProjectLogicDraftResponse",
      "ProjectLogicDraftRouteRequest"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AIP Logic builder container must delegate to structured builder modules (${token})`);
      }
    }
    for (const token of [
      "type ProjectLogicDraftResponse =",
      "type LogicDraftDeleteResponse ="
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: AIP Logic builder must consume shared logic API response contracts, not local aliases (${token})`);
      }
    }
    for (const token of [
      "readSavedDraftSnapshot",
      "writeSavedDraftSnapshot",
      "clearSavedDraftSnapshot",
      "platform-aip-logic-draft-snapshot",
      "window.localStorage"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: AIP Logic builder drafts must save through platform APIs, not browser-local draft snapshots (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/aip-logic/builder/draft-state.ts") {
    for (const token of [
      "DRAFT_STORAGE_KEY",
      "browserDraftStorage",
      "readSavedDraftSnapshot",
      "writeSavedDraftSnapshot",
      "clearSavedDraftSnapshot",
      "localStorage",
      ".getItem(",
      ".setItem("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: AIP Logic draft-state must stay platform-record-derived and must not own browser-local persistence (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/aip-logic/AipLogicModel.ts") {
    for (const token of [
      "DRAFT_STORAGE_KEY",
      "DraftConfigStorage",
      "readSavedDraftConfig",
      "localStorage",
      ".getItem("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: AIP Logic model defaults must not hydrate builder config from browser-local draft storage (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/ontology/create-action-type/CreateActionTypeDialog.tsx") {
    if (!source.includes("ProjectLogicListResponse")) {
      errors.push(`${file}: CreateActionTypeDialog must consume the shared project-logic list response contract`);
    }
    if (source.includes("type ProjectLogicListResponse =")) {
      errors.push(`${file}: CreateActionTypeDialog must not declare a local project-logic list response contract`);
    }
  }
  if (file === "apps/foundry-web/src/features/aip-logic/builder/canvas/LogicBuilderCanvas.tsx") {
    for (const token of [
      "./draft/InitialBuilderCanvas",
      "./semantic-search/SemanticSearchBuilderCanvas",
      "./use-llm/UseLlmBuilderCanvas",
      "./shared/CanvasControls"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AIP Logic builder canvas barrel must export organized canvas modules (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/aip-logic/builder/canvas/draft/InitialBuilderCanvas.tsx") {
    for (const token of [
      "LogicInputInterfaceCard",
      "logic.startWithTemplate",
      "logic.templateRagTitle",
      "LogicBuilderAddBlockToolbar"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AIP Logic draft canvas must keep locale-backed starter controls (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/aip-logic/builder/canvas/shared/InputInterfaceCard.tsx") {
    for (const token of [
      "LogicInputInterfaceCard",
      "logic.addInterface",
      "logic.inputNamePlaceholder",
      "logic.inputRequirement",
      "logic.removeInput",
      "valueTypeLabel"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AIP Logic input interface card must keep locale-backed editable input controls (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/aip-logic/builder/canvas/semantic-search/SemanticSearchBuilderCanvas.tsx") {
    for (const token of [
      "logic.semanticSearch",
      "SemanticSearchInputCard",
      "SemanticSearchBlock",
      "LogicBuilderAddBlockToolbar"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AIP Logic semantic search canvas must delegate to semantic block modules (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/aip-logic/builder/canvas/semantic-search/SemanticSearchBlocks.tsx") {
    for (const token of [
      "SemanticSearchInputCard",
      "SemanticSearchBlock",
      "FormattedSearchOutputBlock",
      "logic.propertyToSearch"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AIP Logic semantic block library must keep semantic search block primitives (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/aip-logic/builder/canvas/use-llm/UseLlmBuilderCanvas.tsx") {
    for (const token of [
      "logic.useLlm",
      "buildUseLlmSummary",
      "systemPromptPreview",
      "insertTaskVariable",
      "logic-builder-task-prompt-input",
      "logic-builder-variable-menu",
      "logic.variableMenuEmpty",
      "LlmSelectRow"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AIP Logic use-LLM canvas must keep locale-backed LLM controls and block summary preview (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/aip-logic/builder/canvas/shared/CanvasControls.tsx") {
    for (const token of [
      "LogicBuilderAddBlockToolbar",
      "LogicBuilderCanvasQuickControls",
      "logic.selectedBlockControls"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AIP Logic canvas shared controls must keep toolbar and quick controls (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/aip-logic/builder/shared/BuilderSideRail.tsx") {
    let railTokenIndex = -1;
    for (const token of [
      "logic.railConfig",
      "logic.railPreview",
      "logic.railBulkTest",
      "logic.railEvals",
      "logic.railRuns",
      "logic.railVersions",
      "logic.railUsage"
    ]) {
      const nextIndex = source.indexOf(token, railTokenIndex + 1);
      if (nextIndex < 0) {
        errors.push(`${file}: AIP Logic side rail must keep the complete seven-action order (${token})`);
        break;
      }
      railTokenIndex = nextIndex;
    }
  }
  if (file === "apps/foundry-web/src/features/aip-logic/builder/run-panel/InitialPreviewRunPanel.tsx") {
    for (const token of [
      "LogicRunResultCard",
      "logic.recentPreviewRuns",
      "logic.useSampleInput",
      "run={run}",
      "formatRunDuration(run)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AIP Logic draft preview panel must render backend Logic run records (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/aip-logic/builder/run-panel/ConfiguredRunPanel.tsx") {
    for (const token of [
      "LogicEvalSuitePanel",
      "parseRunInput",
      "runInputDraftsFromDefinition",
      "logic.recentRuns",
      "logic.runShortcut"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AIP Logic configured run panel must own run input parsing, recent runs, and eval controls (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/logic.ts") {
    for (const token of [
      "LogicFunctionPreviewRequest",
      "LogicFunctionPreviewResponse",
      "LogicEvalSuiteRunRequest",
      "LogicEvalSuiteRunResponse",
      "LogicEvalCaseDefinition",
      "LogicEvalRunsResponse",
      "caseDefinitions?: LogicEvalCaseDefinition[]",
      "LogicRunsResponse",
      "function?: LogicFunctionDefinition",
      "preview: true"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared Logic contract must expose backend-owned draft preview request/response semantics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic.ts") {
    for (const token of [
      "previewFunction: async",
      "previewDefinition",
      "getPersistedLogicRun",
      "listPersistedLogicRuns",
      "persistCompletedLogicRun",
      "platform_logic_eval_comparisons.js",
      "compareAndPersistLogicEvalRuns",
      "platform_logic_eval_runs.js",
      "platform_logic_eval_service.js",
      "platform_logic_function_model.js",
      "platform_logic_execution.js",
      "executeLogicRun",
      "runLogicEvalSuite",
      "satisfies LogicFunctionPreviewResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Platform Logic service must own draft preview execution semantics (${token})`);
      }
    }
    for (const token of [
      "const runs: LogicFunctionRunRecord[]",
      "runs.unshift("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Platform Logic run history must use PlatformPersistenceService/runtime storage, not an in-memory run array (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_execution.ts") {
    for (const token of [
      "platform_logic_validation_model.js",
      "logicRunInputProblems",
      "logicDefinitionProblems",
      "platform_logic_control_value_execution.js",
      "executeConditionBlock",
      "platform_logic_object_query_execution.js",
      "executeObjectQueryBlock",
      "platform_logic_semantic_search_execution.js",
      "createSemanticSearchOutput",
      "platform_logic_run_outputs.js",
      "createOutputs",
      "platform_logic_trace.js",
      "buildTraceEvents",
      "executeLogicRun"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Platform Logic execution engine must own block execution and delegate output/trace construction (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_control_value_execution.ts") {
    for (const token of ["platform_logic_condition_model.js", "evaluateCondition", "executeConditionBlock"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: focused Logic control-value execution must own condition evaluation (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_eval_comparisons.ts") {
    for (const token of ["platform_logic_eval_comparison_model.js", "buildLogicEvalRunComparison", "logicEvalComparisonId"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic Eval comparison orchestration must own comparison persistence semantics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_eval_runs.ts") {
    for (const token of ["persistLogicEvalRun", "persistLogicEvalSuiteRun"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic Eval run orchestration must own persisted evaluation execution semantics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_validation_model.ts") {
    for (const token of ["logicInputFromDrafts"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic validation model must own draft input and preview validation semantics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_function_model.ts") {
    for (const token of ["previewDefinition", "validatePreviewDefinition"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic Function model must own draft preview validation semantics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_eval_execution.ts") {
    for (const token of [
      "platform_logic_eval_run_model.js",
      "evaluateLogicEvalMetric",
      "logicEvalCaseProblems",
      "summarizeLogicEvalCases",
      "executeLogicRun",
      "simulateLogicEvalRun",
      "generatedEvalCaseDefinitions",
      "input: {}"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Platform Logic eval execution module must own eval suite run semantics (${token})`);
      }
    }
    for (const token of [
      "sampleInputForLogicDefinition",
      "sampleInputValue"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: generated Logic eval cases must not synthesize fallback sample input (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_validation_model.ts") {
    for (const token of [
      "logicInputFromDrafts",
      "parseLogicDraftInputValue",
      "logicRunInputProblems",
      "logicDefinitionProblems",
      "if (!inputDrafts) return {}",
      "const input: Record<string, unknown> = {}",
      "from \"#shared/logic\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic validation model must own draft input parsing and pure run diagnostics (${token})`);
      }
    }
    for (const token of [
      "LogicServiceError",
      "PlatformPersistenceService",
      "LogicExecutionRuntime",
      "executeLogicRun",
      "persistLogicRun",
      "sampleInputForLogicDefinition"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Logic validation model must stay service, runtime, persistence, and fallback-input free (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_condition_model.ts") {
    for (const token of [
      "evaluateCondition",
      "LogicConditionEvaluation",
      "resolvePath",
      "parseConditionLiteral"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic condition model must own pure condition evaluation (${token})`);
      }
    }
    for (const token of [
      "LogicServiceError",
      "PlatformPersistenceService",
      "LogicExecutionRuntime",
      "executeConditionBlock",
      "persistLogicRun"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Logic condition model must stay service, runtime, and persistence-free (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_eval_comparison_model.ts") {
    for (const token of [
      "buildLogicEvalRunComparison",
      "logicEvalComparisonId",
      "compareEvalCase",
      "compareEvalMetrics",
      "compareProblemCodes",
      "from \"#shared/logic\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic eval comparison model must own pure comparison assembly (${token})`);
      }
    }
    for (const token of [
      "PlatformPersistenceService",
      "PlatformStorageOptions",
      "persistLogicEvalRunComparison",
      "getPersistedLogicEvalRunComparison"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Logic eval comparison model must stay persistence-free (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_eval_run_model.ts") {
    for (const token of [
      "evaluateLogicEvalMetric",
      "logicEvalCaseProblems",
      "summarizeLogicEvalCases",
      "evalProblem",
      "from \"#shared/logic\""
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic eval run model must own sample inputs, metric evaluation, and case problem assembly (${token})`);
      }
    }
    for (const token of [
      "PlatformPersistenceService",
      "PlatformStorageOptions",
      "LogicExecutionRuntime",
      "executeLogicRun",
      "persistLogicEvalRun",
      "runFunction",
      "sampleInputForLogicDefinition",
      "sampleInputValue"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Logic eval run model must stay persistence-free, execution-free, and fallback-input free (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_runs.ts") {
    for (const token of [
      "PlatformPersistenceService",
      "commitPlatformDatasetKernelProjectionWriteBatch",
      "kind: \"logic-run.upsert\"",
      "eventType: \"logic.run.completed\"",
      "getPersistedLogicRun",
      "requireLogicRunPersistence",
      "rethrowConfiguredPersistenceError"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic run storage must persist to PostgreSQL with runtime-scoped file fallback (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/aip-logic/eval/LogicEvalPanel.tsx") {
    for (const token of [
      "/api/logic/eval-runs",
      "baselineEvalRunId",
      "logic.runEvalSuite",
      "logic.evalComparison",
      "logic.evalCaseResults"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: AIP Logic eval panel must own eval run comparison and locale-backed eval controls (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/logic.ts") {
    for (const token of [
      "LogicFunctionPreviewRequest",
      "logic.previewFunction"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic routes must expose backend-owned function preview execution (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/logic_run_history_routes.ts") {
    for (const token of [
      '"/api/logic/eval-runs"',
      "logic.getRun",
      "logic.runEvalSuite"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic run history routes must expose backend-owned evaluation and run execution (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/runtime_capabilities.ts") {
    if (!source.includes('"/api/logic/previews"')) {
      errors.push(`${file}: runtime capabilities must advertise the Logic preview route`);
    }
    if (!source.includes('"/api/logic/runs/:runId"')) {
      errors.push(`${file}: runtime capabilities must advertise the Logic run detail route`);
    }
    if (!source.includes('"/api/logic/eval-runs"')) {
      errors.push(`${file}: runtime capabilities must advertise the Logic eval run route`);
    }
  }
  if (file === "apps/foundry-web/src/features/analysis/AnalysisView.tsx") {
    for (const token of [
      "#shared/analysis",
      "analysisWorkspace",
      "savedObjectSetId",
      "BackendAnalysisObjectMetric"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Analysis UI must consume the backend Analysis/ObjectSet contract (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/analysis/services/analysisService.ts") {
    for (const token of [
      "#shared/analysis",
      "/api/analysis",
      "apiGet<AnalysisWorkspaceResponse>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Analysis UI must consume the backend Analysis/ObjectSet contract (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/CodeRepositories.tsx") {
    for (const token of [
      "useCodeRepositoriesController",
      "CodeRepositoriesView"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code route entry must remain a controller/view composition boundary (${token})`);
      }
    }
    for (const token of ["useState(", "useCodeRepositoryData(", "useCodeRepositoryShellState(", "CodeDeveloperHome", "CodeRepositoryIdeView"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code route entry must not reclaim controller or view ownership (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/controllers/core/useCodeRepositoriesController.ts") {
    for (const token of ["useCodeRepositoriesControllerState", "useCodeRepositoriesControllerActions", "state.controllerState", "actions.controllerActions"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code controller must remain a thin state/action model composition boundary (${token})`);
      }
    }
    for (const token of ["useState(", "useCodeRepositoryData(", "useCodeBuildActions(", "useCodeFileMutationActions(", "<CodeDeveloperHome", "<CodeRepositoryIdeView", "<CodeRepositoryModeView"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code controller entry must not reclaim state, action, or rendered workspace ownership (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/controllers/core/useCodeRepositoriesControllerState.ts") {
    for (const token of ["useCodeRepositoryShellState", "useCodeEditorFileState", "useCodeRepositoryData", "useCodeRepositoryDerivedState", "useCodeFileSearch", "controllerState"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code controller state layer must retain state, data, derived-model, and public-state projection ownership (${token})`);
      }
    }
    for (const token of ["useState(", "useCodeRepositoryHomeActions(", "useCodeFileMutationActions(", "useCodeBuildActions(", "useCodeCommitActions("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code controller state layer must not reclaim command-side orchestration (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/controllers/core/useCodeRepositoriesControllerActions.ts") {
    for (const token of ["useCodeRepositoriesFileControllerActions", "useCodeRepositoriesRepositoryControllerActions", "files.controllerFileActions", "repository.controllerRepositoryActions", "controllerActions"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code controller action entry must remain a thin file/repository command composition boundary (${token})`);
      }
    }
    for (const token of ["useState(", "useI18n(", "useCodeRepositoryHomeActions(", "useCodeFileCreateActions(", "useCodeBranchActions(", "useCodeBuildActions(", "useCodeRepositoryData("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code controller action entry must not reclaim domain command or state ownership (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/controllers/files/useCodeRepositoriesFileControllerActions.ts") {
    for (const token of ["useCodeFileOperationState", "useCodeFileCreateActions", "useCodeFileSaveActions", "useCodeFileMutationActions", "controllerFileActions"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code file command domain must retain file dialog/create/save/mutation orchestration (${token})`);
      }
    }
    for (const token of ["useState(", "useCodeRepositoryHomeActions(", "useCodeBranchActions(", "useCodeBuildActions(", "useCodeCommitActions(", "useCodeRepositoryNavigation("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code file command domain must not reclaim repository delivery ownership (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/controllers/repository/useCodeRepositoriesRepositoryControllerActions.ts") {
    for (const token of ["useCodeRepositoriesHomeControllerActions", "useCodeRepositoriesDeliveryControllerActions", "home.controllerHomeActions", "delivery.controllerDeliveryActions", "controllerRepositoryActions"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code repository command entry must remain a thin home/delivery composition boundary (${token})`);
      }
    }
    for (const token of ["useState(", "useCodeRepositoryHomeActions(", "useCodeRepositoryNavigation(", "useCodeBranchActions(", "useCodeBuildActions(", "useCodeCommitActions(", "useCodeFileSaveActions(", "useCodeRepositoryData("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code repository command entry must not reclaim home, delivery, file, or state ownership (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/controllers/home/useCodeRepositoriesHomeControllerActions.ts") {
    for (const token of ["useCodeRepositoryHomeActions", "useCodeRepositoryNavigation", "files.fileOperationState", "startRepositoryCreate", "controllerHomeActions"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code repository home domain must retain create/open/delete and navigation orchestration with its explicit file bridge (${token})`);
      }
    }
    for (const token of ["useState(", "useCodeBranchActions(", "useCodeBuildActions(", "useCodeCommitActions(", "useCodeDiffActions(", "useCodeFileSaveActions(", "useCodeRepositoryData("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code repository home domain must not reclaim version delivery, file save, or state ownership (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/controllers/delivery/useCodeRepositoriesDeliveryControllerActions.ts") {
    for (const token of ["useCodeBranchActions", "useCodeBuildActions", "useCodeCommitActions", "useCodeDiffActions", "files.fileSaveActions.saveDirtyOpenFiles", "controllerDeliveryActions"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code delivery domain must retain branch/build/commit/diff orchestration and the explicit dirty-file bridge (${token})`);
      }
    }
    for (const token of ["useState(", "useCodeRepositoryHomeActions(", "useCodeRepositoryNavigation(", "useCodeFileOperationState(", "useCodeFileCreateActions(", "useCodeFileSaveActions(", "useCodeFileMutationActions(", "useCodeRepositoryData("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code delivery domain must not reclaim home navigation, file, or state ownership (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/app/CodeRepositoriesView.tsx") {
    for (const token of ["CodeDeveloperHome", "developerHomeOpen", "LazyCodeRepositoryWorkspaceView"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code view must retain Developer Home and deferred repository workspace composition (${token})`);
      }
    }
    for (const token of ["useState(", "useCodeRepositoryData(", "useCodeRepositoryShellState(", "useCodeRepositoryHomeActions("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code view must consume the controller model instead of owning repository orchestration (${token})`);
      }
    }
    for (const token of ["lazy(", "import(\"../workspace/CodeRepositoryWorkspaceView\")"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code Home must defer the complete repository workspace until a repository is opened (${token})`);
      }
    }
    if (source.includes('import { CodeRepositoryWorkspaceView } from "../workspace/CodeRepositoryWorkspaceView"')) {
      errors.push(`${file}: Code Home must not statically bundle the repository workspace (CodeRepositoryWorkspaceView)`);
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceView.tsx") {
    for (const token of [
      "CodeRepositoryWorkspaceChromeView",
      "CodeRepositoryWorkspaceDialogLayer",
      "CodeRepositoryCodeWorkspace",
      "LazyCodeRepositoryWorkspaceModeContent",
      "CodeStatusBar",
      'import("./CodeRepositoryWorkspaceModeContent")',
      'import "./CodeRepositoryWorkspace.css"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code workspace root must remain a thin frame/content/dialog/status composition boundary (${token})`);
      }
    }
    for (const token of ["<CodeRepositoryChrome", "<CodeRepositoryModeView", "<CodeRepositoryWorkspaceOverlays", "LazyCodeRepositoryIdeView"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code workspace root must not reclaim child presentation or IDE prop assembly (${token})`);
      }
    }
    if (source.includes('import { CodeRepositoryWorkspaceModeContent } from "./CodeRepositoryWorkspaceModeContent"')) {
      errors.push(`${file}: Code workspace root must defer non-IDE mode prop assembly (CodeRepositoryWorkspaceModeContent)`);
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceChromeView.tsx") {
    for (const token of ["CodeRepositoryChrome", "workingTreeDirty", "onModeChange", "onRunChecks"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code workspace chrome adapter must retain repository navigation/action ownership (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceDialogLayer.tsx") {
    for (const token of ["CodeRepositoryWorkspaceOverlays", "codeNewRepositoryTemplates", "fileOperationDialogsProps", "newRepositoryTransformWizardProps"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code workspace dialog layer must retain template and file-operation overlay ownership (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryCodeWorkspace.tsx") {
    for (const token of ["LazyCodeRepositoryIdeView", 'import("./CodeRepositoryIdeView")', "CodeWorkspaceLoadingFallback"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code-mode workspace must retain deferred IDE prop assembly (${token})`);
      }
    }
    if (source.includes('import { CodeRepositoryIdeView } from "./CodeRepositoryIdeView"')) {
      errors.push(`${file}: Code-mode workspace must not statically bundle the repository IDE (CodeRepositoryIdeView)`);
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceModeContent.tsx") {
    for (const token of [
      "CodeRepositoryModeView",
      "branchesPageProps",
      "pullRequestsPageProps",
      "checksPageProps",
      "settingsPageProps",
      "lineagePageProps",
      "repositoryActivityPageProps"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code non-IDE workspace must retain interaction-page prop assembly (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryIdeView.tsx") {
    for (const token of ["lazy(", "import(\"../ide/editor/CodeEditorWorkspace\")", "CodeWorkspaceLoadingFallback"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code IDE must defer Monaco behind its workspace loading boundary (${token})`);
      }
    }
    if (source.includes('import { CodeEditorWorkspace } from "../ide/editor/CodeEditorWorkspace"')) {
      errors.push(`${file}: Code IDE must not statically bundle the Monaco editor workspace (CodeEditorWorkspace)`);
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryModeView.tsx") {
    const codeInteractionModules = {
      CodeBranchesPage: "../version-control/branches/CodeBranchesPage",
      CodePullRequestsPage: "../version-control/pull-requests/CodePullRequestsPage",
      CodeChecksPage: "../delivery/checks/CodeChecksPage",
      CodeSettingsPage: "../settings/CodeSettingsPage",
      CodeLineagePage: "../lineage/CodeLineagePage",
      CodeRepositoryActivityPage: "../activity/CodeRepositoryActivityPage"
    };
    for (const [moduleName, modulePath] of Object.entries(codeInteractionModules)) {
      if (!source.includes(`import(\"${modulePath}\")`)) {
        errors.push(`${file}: Code interaction pages must remain individually deferred (${moduleName})`);
      }
      if (source.includes(`import { ${moduleName} } from \"${modulePath}\"`)) {
        errors.push(`${file}: Code interaction pages must not return to the shared static workspace chunk (${moduleName})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryChrome.tsx") {
    for (const token of [
      '<nav className="code-workspace-tabs"',
      "codeTabs.map",
      "handlersRef.current.onModeChange",
      '"pullRequests"',
      '"settings"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code repository navigation must remain in its workspace-owned interaction row (${token})`);
      }
    }
    if (source.includes('<nav className="code-section-tabs"')) {
      errors.push(`${file}: Code repository tabs must not return to the constrained ProductTopBar context column (code-section-tabs)`);
    }
  }
  if ([
    "apps/foundry-web/src/features/code-repositories/CodeRepositories.tsx",
    "apps/foundry-web/src/features/code-repositories/app/CodeRepositoriesView.tsx",
    "apps/foundry-web/src/features/code-repositories/controllers/core/useCodeRepositoriesController.ts",
    "apps/foundry-web/src/features/code-repositories/controllers/core/useCodeRepositoriesControllerState.ts",
    "apps/foundry-web/src/features/code-repositories/controllers/core/useCodeRepositoriesControllerActions.ts",
    "apps/foundry-web/src/features/code-repositories/controllers/files/useCodeRepositoriesFileControllerActions.ts",
    "apps/foundry-web/src/features/code-repositories/controllers/repository/useCodeRepositoriesRepositoryControllerActions.ts",
    "apps/foundry-web/src/features/code-repositories/controllers/home/useCodeRepositoriesHomeControllerActions.ts",
    "apps/foundry-web/src/features/code-repositories/controllers/delivery/useCodeRepositoriesDeliveryControllerActions.ts",
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceView.tsx",
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceChromeView.tsx",
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceDialogLayer.tsx",
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryCodeWorkspace.tsx",
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceModeContent.tsx"
  ].includes(file)) {
    for (const token of ["apiGet<{", "apiPost<{", "apiPut<{", "apiDelete<{"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code section must not duplicate code API response DTOs inline (${token})`);
      }
    }
    for (const hardCodedLabel of [
      "What are you building?",
      "Find and select repository type",
      "Developer Tools"
    ]) {
      if (source.includes(hardCodedLabel)) {
        errors.push(`${file}: Code Developer Tools landing text must be sourced from i18n, not hard-coded (${hardCodedLabel})`);
      }
    }
    for (const token of ["demo-manufacturing-ops", "codeContext?.projectId ??", "codeContext?.name ??", "codeContext?.location ??"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code preview resources must use the active project context and must not default to demo project identity (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/home/CodeDeveloperHome.tsx") {
    for (const token of [
      "CodeDeveloperHomeDashboard",
      "CodeRepositoryCreateFlow"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code home must remain a composition boundary between the dashboard and repository creation flow (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/styles/CodeRepositories.css") {
    for (const token of [
      './home/CodeDeveloperHome.css',
      './home/create/CodeRepositoryCreateFlow.css',
      './CodeRepositoriesResponsive.css'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code Home styles must retain their route-owned entry (${token})`);
      }
    }
    for (const token of ["CodeWorkspaceShell.css", "CodeDialogs.css", "CodeEditorWorkspace.css", "CodeLineage.css", "CodeRepositoryPanels.css", "CodeDiffStatus.css"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code Home styles must not statically bundle repository workspace presentation (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspace.css") {
    for (const token of ["CodeWorkspaceShell.css", "CodeRepositoryPanels.css", "CodeDiffStatus.css", "CodeOfficialNavigation.css"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code workspace stylesheet must retain its owned presentation (${token})`);
      }
    }
    for (const deferredStyle of ["CodeDialogs.css", "CodeEditorWorkspace.css", "CodeLineage.css", "CodeRepositoryActivityPage.css", "CodeRepositorySettingsSection.css"]) {
      if (source.includes(deferredStyle)) {
        errors.push(`${file}: Code workspace stylesheet must not preload interaction-owned presentation (${deferredStyle})`);
      }
    }
  }
  const codeInteractionStyles = {
    "apps/foundry-web/src/features/code-repositories/workspace/CodeRepositoryWorkspaceDialogLayer.tsx": "../shared/dialogs/CodeDialogs.css",
    "apps/foundry-web/src/features/code-repositories/ide/editor/CodeEditorWorkspace.tsx": "./CodeEditorWorkspace.css",
    "apps/foundry-web/src/features/code-repositories/lineage/CodeLineagePage.tsx": "./CodeLineage.css",
    "apps/foundry-web/src/features/code-repositories/activity/CodeRepositoryActivityPage.tsx": "./CodeRepositoryActivityPage.css",
    "apps/foundry-web/src/features/code-repositories/settings/CodeRepositorySettingsSection.tsx": "./CodeRepositorySettingsSection.css"
  };
  if (codeInteractionStyles[file] && !source.includes(codeInteractionStyles[file])) {
    errors.push(`${file}: deferred Code interaction must own its stylesheet (${codeInteractionStyles[file]})`);
  }
  if (file === "apps/foundry-web/src/features/code-repositories/home/CodeDeveloperHome.css") {
    if (source.includes(".code-create-flow-progress")) {
      errors.push(`${file}: Code Developer Home styles must not reclaim creation-flow presentation (.code-create-flow-progress)`);
    }
    for (const token of [
      ".code-home-repositories",
      ".code-home-panel",
      ".code-home-repo-row",
      ".code-home-template-row"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code Developer Home styles must not restore retired dashboard list presentation (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/home/create/CodeRepositoryCreateFlow.css") {
    for (const token of [".code-developer-create-flow", ".code-create-flow-progress", ".code-location-dialog"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code creation-flow styles must retain their owned surface (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/home/create/CodeRepositoryCreateFlow.tsx") {
    for (const token of [
      "CodeCreateBuildingStep",
      "CodeCreateLanguageStep",
      "CodeCreateExampleStep",
      "CodeCreateDetailsStep"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code repository creation must preserve explicit step ownership (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/home/create/CodeCreateFlowStages.tsx") {
    for (const token of [
      "code.home.whatBuilding",
      "code.home.searchPlaceholder"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code creation stages must expose the Developer Tools landing experience (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/clients/codeRepositoryClient.ts") {
    for (const token of ["apiDelete", "FoundryCodeRepositoryDeleteResult", "deleteCodeRepository"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code repository lifecycle must expose a typed delete service (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/controllers/home/useCodeRepositoryHomeActions.ts") {
    for (const token of ["handleDeleteRepository", "setDeveloperHomeOpen(true)", "setRepoId(\"\")"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code repository deletion must return the shell to a clean Developer Home state (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/activity/CodeRepositoryActivityPage.tsx" && !source.includes("CodeRepositorySettingsSection")) {
    errors.push(`${file}: Code More must delegate governed repository settings to CodeRepositorySettingsSection`);
  }
  if (file === "apps/foundry-web/src/features/code-repositories/settings/CodeRepositorySettingsSection.tsx") {
    for (const token of ["deleteConfirmValue === repoName", 'role="alertdialog"', "code.settings.deleteConfirmLabel"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code repository deletion must retain explicit name confirmation (${token})`);
      }
    }
  }
  if (file.startsWith("apps/foundry-web/src/features/code-repositories/") && !isFrontendTestFile(file)) {
    for (const token of [
      "api.sandbox.training.palantir.com",
      "Data Connection Training - REST API",
      "additionalSecretSecret",
      "/secretPlants",
      "dataConnectionRepositoryCreateTutorial",
      "sourcePythonTransformContent",
      "sourceEgressPolicyName",
      "sourceSecretName",
      "CodeSourcePickerDialog",
      "CodeSourceAccessGuide"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code external systems must not retain a frontend training runtime or local import scaffold (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/integrations/data-connection/CodeExternalSystemsPanel.tsx") {
    for (const token of ["selectedSource.endpoint", "selectedSource.runtime", "selectedSource.authMode", "selectedSource.capabilities"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code external systems details must render authoritative registry fields (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/home/CodeCreateFlowShell.tsx" && !source.includes("code.home.developerTools")) {
    errors.push(`${file}: Code section must expose the Developer Tools landing screen before opening the repository IDE (code.home.developerTools)`);
  }
  if (file === "apps/foundry-web/src/features/code-repositories/controllers/delivery/useCodeBuildActions.ts") {
    for (const token of ["useCodeChecksRunnerActions", "useCodeBuildDeliveryActions", "checks.checking || delivery.building", "checks.handleRunChecks", "delivery.handleBuild"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code build action entry must remain a thin checks/delivery composition boundary (${token})`);
      }
    }
    for (const token of ["useState(", "runCodeChecks(", "runCodeBuild(", "createCodeProposal(", "refreshRepositoryStatus", "code.checksRunner.projectRequired"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code build action entry must not reclaim checks, delivery, or retired review-state ownership (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/controllers/delivery/useCodeChecksRunnerActions.ts") {
    for (const token of ["runCodeChecks", "checksRunnerStatus", "checksRunnerPreview", "code.checksRunner.projectRequired", "buildCodePreviewDatasetPayload", "handleOpenChecksRunnerDatasetPreview"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code checks runner must retain check execution, progress, preview, and project-guard ownership (${token})`);
      }
    }
    for (const token of ["runCodeBuild(", "createCodeProposal(", "loadCodeFileLineage(", "refreshRepositoryStatus"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code checks runner must not reclaim build delivery or retired review-state ownership (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/controllers/delivery/useCodeBuildDeliveryActions.ts") {
    for (const token of ["runCodeBuild", "loadCodePreview", "loadCodeFileLineage", "createCodeProposal", "handleBuild", "handleDataLineage", "handleProposeChanges"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code build delivery domain must retain build, preview, lineage, and proposal ownership (${token})`);
      }
    }
    for (const token of ["runCodeChecks(", "checksRunnerStatus", "buildCodePreviewDatasetPayload", "refreshRepositoryStatus"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code build delivery domain must not reclaim checks-runner or retired review-state ownership (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/controllers/delivery/codeBuildActionTypes.ts") {
    for (const token of ["setChanges", "setCommits", "setDiff", "setDiffPath"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code build action contract must not restore setters used only by the retired review-state refresh (${token})`);
      }
    }
  }
  const codeContractFiles = {
    "apps/foundry-web/src/features/code-repositories/clients/delivery/codeBuildClient.ts": [
      "CodeBuildResponse",
      "CodeRunChecksResponse"
    ],
    "apps/foundry-web/src/features/code-repositories/clients/debugger/codeDebugClient.ts": [
      "CodeDebugSession",
      "CodeDebugEvaluateResponse"
    ],
    "apps/foundry-web/src/features/code-repositories/clients/integrations/codeDataConnectionClient.ts": [
      "DataConnectionRegistryResponse"
    ],
    "apps/foundry-web/src/features/code-repositories/clients/version-control/codeBranchClient.ts": [
      "CodeBranchResponse",
      "CodeTagResponse"
    ],
    "apps/foundry-web/src/features/code-repositories/clients/version-control/codeCommitClient.ts": [
      "CodeCommitResponse",
      "CodeCommitsResponse"
    ],
    "apps/foundry-web/src/features/code-repositories/clients/version-control/codeProposalClient.ts": [
      "CodeProposalMergeResponse",
      "FoundryCodeProposal"
    ],
    "apps/foundry-web/src/features/code-repositories/clients/codeFileClient.ts": [
      "CodeFileSaveResult",
      "CodeDiffResponse",
      "CodeTreeResponse"
    ],
    "apps/foundry-web/src/features/code-repositories/clients/codeRepositoryClient.ts": [
      "CodeTreeResponse",
      "CodeDiffResponse"
    ]
  };
  if (file in codeContractFiles) {
    for (const token of codeContractFiles[file]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code section must consume shared code API response contracts (${token})`);
      }
    }
    for (const token of ["CodeProjectQueryContext", "withProjectQuery"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code client requests must preserve active project scope (${token})`);
      }
    }
  }
  if (/^apps\/foundry-web\/src\/features\/code-repositories\/[^/]+$/.test(file)) {
    const allowedCodeRootFiles = new Set(["CodeRepositories.tsx", "README.md"]);
    const rootName = file.slice(file.lastIndexOf("/") + 1);
    if (!allowedCodeRootFiles.has(rootName)) {
      errors.push(`${file}: Code Repositories implementation must live in a product domain, not the feature root`);
    }
  }
  if (/^apps\/foundry-web\/src\/features\/code-repositories\/(hooks|services|panels|dialogs)\//.test(file)) {
    errors.push(`${file}: Code Repositories must not restore generic technical buckets`);
  }
  if (file === "apps/foundry-web/src/features/code-repositories/controllers/core/codeRepositoriesControllerModel.ts") {
    for (const token of ["workspace: {", "ide: {", "modes: {", "sourceControl:", "pullRequests:", "settings:"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Code controller boundary must retain surface-owned models (${token})`);
      }
    }
    for (const token of ["ide: selectControllerFields", "modes: selectControllerFields"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Code controller boundary must not flatten IDE panels or repository pages (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/domain/codeTypes.ts") {
    const officialPrimaryMode = 'export type CodePrimaryMode = "code" | "branches" | "pullRequests" | "checks" | "settings";';
    if (!source.includes(officialPrimaryMode)) {
      errors.push(`${file}: Code primary navigation must match the five official repository surfaces`);
    }
    if (!source.includes('export type CodeAuxiliaryMode = "lineage" | "repositoryActivity";')) {
      errors.push(`${file}: Code-specific auxiliary modes must remain outside primary navigation`);
    }
  }
  if (file === "apps/foundry-web/src/features/code-repositories/settings/CodeSettingsPage.tsx") {
    for (const token of ["apiGet", "apiPost", "apiPut", "apiDelete", 'shared/api']) {
      if (source.includes(token)) {
        errors.push(`${file}: Code settings UI must delegate HTTP requests to a settings client (${token})`);
      }
    }
    if (!source.includes("loadCodeRepositoryReviewerDirectory")) {
      errors.push(`${file}: Code settings UI must retain its reviewer-directory client boundary`);
    }
  }
  if (file === "apps/foundry-web/src/features/marketplace/useMarketplaceController.tsx") {
    for (const token of [
      "MarketplaceCatalogResponse",
      "MarketplaceInstallationResponse",
      "FoundryConfigDraftsResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace UI must consume shared marketplace/foundry-config API response contracts (${token})`);
      }
    }
    for (const token of [
      "apiGet<{",
      "apiPost<{",
      "apiPut<{",
      "apiDelete<{"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Marketplace UI must not duplicate API response DTOs inline (${token})`);
      }
    }
    for (const token of [
      "loadMarketplaceCatalogPages",
      "cancelMarketplaceLoad",
      "marketplaceLoadAbortRef.current = null",
      "controller.signal"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace view must delegate directory loading and cancel superseded refreshes (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/marketplace/services/marketplaceCatalogClient.ts") {
    for (const token of [
      "collectCursorPages",
      "MARKETPLACE_INSTALLATION_MAX_ITEMS = 100_000",
      "maxItems: MARKETPLACE_INSTALLATION_MAX_ITEMS",
      "requestSignal"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace installation directory client must enforce bounded cancellable cursor traversal (${token})`);
      }
    }
    for (const token of ["const seenCursors", "while (cursor)"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Marketplace installation directory client must use the shared cursor paginator (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/developer-console/developerConsoleClient.ts") {
    for (const token of [
      "collectCursorPages",
      "DEVELOPER_CONSOLE_PROJECT_MAX_ITEMS = 10_000",
      "mapWithConcurrency",
      "DEVELOPER_CONSOLE_PROJECT_CONCURRENCY = 8",
      "DEVELOPER_APPLICATION_PAGE_LIMIT = 500",
      "signal?.throwIfAborted()"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Developer Console catalog loading must page projects, bound fanout, and propagate cancellation (${token})`);
      }
    }
    for (const token of [
      'apiGet<PlatformProjectListResponse>("/api/projects?limit=100"',
      "Promise.allSettled(projects.map"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Developer Console must not use a fixed project window or unbounded project fanout (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/i18n/locales/en-US/developer-console.ts") {
    for (const token of [
      '"developerConsole.detail.oauthScopes": "OAuth & scopes"',
      '"developerConsole.scoped": "Restricted"',
      '"developerConsole.oauth.unscoped": "Unrestricted"',
      "effective access still intersects the principal's permissions and requested operations"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Developer Console permission copy must distinguish application restrictions from requested token scopes (${token})`);
      }
    }
    for (const token of ['"Unscoped"']) {
      if (source.includes(token)) {
        errors.push(`${file}: Developer Console must use Palantir restriction terminology instead of conflating restrictions with scopes (${token})`);
      }
    }
  }
  if (new Set([
    "apps/foundry-web/src/features/control-panel/home/ControlPanelHomeModel.tsx",
    "apps/foundry-web/src/features/control-panel/home/ControlPanelNav.tsx",
    "apps/foundry-web/src/features/control-panel/panels/SimulationPlanningPanel.tsx",
    "apps/foundry-web/src/features/simulation/SimulationSystemDraftPlanningPanel.tsx",
    "apps/foundry-web/src/features/simulation/SimulationSystemDraftPlanningPanelLoader.tsx"
  ]).has(file)) {
    for (const literal of [
      ">Simulation planning<",
      ">Planning inputs<",
      ">Planning readiness<",
      ">Read-only planning<",
      ">Suggested action<",
      ">Runtime surfaces<"
    ]) {
      if (source.includes(literal)) {
        errors.push(`${file}: Control Panel simulation planning chrome must use locale keys instead of English UI literals (${literal})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/i18n/locales/en-US/control-panel.ts") {
    for (const token of [
      '"controlPanel.simulationPlanning.title": "Simulation planning"',
      '"controlPanel.simulationPlanning.actionUpgradeFixtures"',
      '"controlPanel.simulationPlanning.messageProfilesNeedUpgrade"',
      '"controlPanel.simulationPlanning.regressionPolicy"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Control Panel simulation planning must keep a complete locale-owned presentation contract (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/files/controllers/useFilesExplorerData.ts") {
    if (!source.includes("CodeRepositoriesResponse")) {
      errors.push(`${file}: Files UI must consume the shared code repositories response contract`);
    }
    for (const token of [
      "FILES_PROJECT_RESOURCE_PAGE_LIMIT = 100",
      "loadFilesProjectResourceDirectory",
      "page.nextCursor",
      "params.set(\"cursor\", cursor)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Files project resource directory reads must page through the project resource cursor contract (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/files/controllers/useProjectRenameController.tsx") {
    for (const token of [
      "apiPatch<PlatformProjectResponse>",
      "/api/projects/${encodeURIComponent(projectId)}",
      "commitProjectRename"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Files project rename must go through the authenticated platform project API (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/files/FilesExplorer.tsx" || file === "apps/foundry-web/src/features/files/controllers/FilesExplorerController.tsx") {
    for (const token of [
      'updateDisplayNameOverride("project"'
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Files project rename must not fall back to browser-local display-name overrides (${token})`);
      }
    }
    for (const token of [
      "FILE_FAVORITES_STORAGE_KEY",
      "FILE_HIDDEN_PROJECT_ITEMS_STORAGE_KEY",
      "FILE_DISPLAY_NAME_OVERRIDES_STORAGE_KEY",
      "hiddenProjectFileIds",
      "onHideLocalProjectFileIds",
      "displayNameOverrides",
      "updateDisplayNameOverride"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Files project mutations must not persist browser-local project item state (${token})`);
      }
    }
    for (const token of [
      "apiGet<{",
      "apiPost<{",
      "apiPut<{",
      "apiPatch<{",
      "apiDelete<{"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Files UI must not duplicate API response DTOs inline (${token})`);
      }
    }
  }
  if (isFoundryAppShellFile(file)) {
    for (const token of [
      "manufacturingDemoProjectRecord",
      "./project-context"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: App project context must come from the authenticated /api/projects response, not frontend demo project definitions (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/files/filesExplorerCatalog.ts") {
    for (const token of [
      "FILE_FAVORITES_STORAGE_KEY",
      "FILE_HIDDEN_PROJECT_ITEMS_STORAGE_KEY",
      "FILE_DISPLAY_NAME_OVERRIDES_STORAGE_KEY",
      "readStoredStringSet",
      "readDisplayNameOverrides",
      "displayNameOverrideKey"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Files catalog storage helpers must not expose browser-local project item mutation state (${token})`);
      }
    }
    for (const token of [
      "sqlStudioProjectResources",
      "sqlStudioRawDataFiles",
      "sqlStudioProjectFiles",
      "sqlStudioFolderDetails",
      "sqlStudioProjectOverviewDetail"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio project resources and metadata must come from the platform project resource API, not frontend static tables (${token})`);
      }
    }
  }
  if (
    file === "apps/foundry-web/src/features/files/useFilesExplorerRows.ts" ||
    file === "apps/foundry-web/src/features/files/useProjectWorkspaceFiles.ts"
  ) {
    for (const token of [
      "manufacturingDemoProjectRecord",
      "MANUFACTURING_DEMO_PROJECT",
      "manufacturingDemoFiles",
      "Production exception workflow",
      "Quality disposition Workshop",
      "Manufacturing seed sources",
      "sqlStudioProjectFiles"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Files project rows and resources must come from platform project/resource APIs, not frontend static definitions (${token})`);
      }
    }
    if (source.includes('displayNameOverrideKey("project"')) {
      errors.push(`${file}: Files project names must come from platform project records, not browser-local display-name overrides`);
    }
    for (const token of ["displayNameOverrides", "displayNameOverrideKey("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Files project file names must come from platform resources or static definitions, not browser-local display-name overrides (${token})`);
      }
    }
    if (source.includes("hiddenProjectFileIds")) {
      errors.push(`${file}: Files project rows must not filter platform resources through browser-local hidden project item state`);
    }
  }
  if (file === "apps/foundry-web/src/features/files/project/useProjectFileActions.ts") {
    for (const token of [
      "hideLocalProjectFile",
      "onHideLocalProjectFileIds",
      "localFileIds"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Files project archive/delete must mutate backend resources or be disabled, not hide local file ids (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/components/layout/ProductRail.tsx") {
    for (const token of [
      "PROJECT_CONTEXT_STORAGE_KEY",
      "window.localStorage.setItem"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: ProductRail must not write project context storage directly; route project context changes through App (${token})`);
      }
    }
    if (!source.includes("onOpenSqlStudioProjectFiles")) {
      errors.push(`${file}: ProductRail SQL Studio recent link must delegate project context ownership to App`);
    }
  }
  if (file === "apps/foundry-web/src/components/layout/ProductRailIcon.tsx") {
    for (const token of ['"timeline-line-chart"', '"git-branch"']) {
      if (!source.includes(token)) {
        errors.push(`${file}: ProductRailIcon must render section registry icons without falling back to the generic applications glyph (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/app/hooks/useWorkspaceProjectContext.ts") {
    for (const token of [
      "openSqlStudioProjectFilesLink",
      "writeStorageItem(PROJECT_CONTEXT_STORAGE_KEY, projectId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: workspace project context hook must own SQL Studio recent-link project context persistence (${token})`);
      }
    }
  }
  if (
    file === "apps/foundry-web/src/section-registry.ts" ||
    file === "apps/foundry-web/src/app/shell/section-registry.ts" ||
    file === "apps/foundry-web/src/shared/section-registry.ts"
  ) {
    for (const token of [
      '"core.analysis"',
      '"core.agents"',
      '"core.pipeline"',
      '"core.workflow-lineage"',
      '"core.objects"',
      '"core.workshop"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform application sections must be gated by backend runtime capabilities (${token})`);
      }
    }
    if (!source.includes('id: "workflowLineage"') || !source.includes('icon: "flows"')) {
      errors.push(`${file}: workflow lineage must use a ProductRail-supported flow icon instead of falling back to the generic applications glyph`);
    }
    for (const token of [
      "localRuntimeSectionFallbackIds",
      '"agentStudio"',
      '"notepad"',
      '"sqlStudio"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: local runtime section fallbacks must be declared in the section registry and gated by registry capabilities (${token})`);
      }
    }
  }
  if (
    file === "apps/foundry-web/src/runtime-ui.ts" ||
    file === "apps/foundry-web/src/app/shell/runtime-ui.ts" ||
    file === "apps/foundry-web/src/shared/runtime-ui.ts"
  ) {
    if (!source.includes("localRuntimeSectionFallbackIds")) {
      errors.push(`${file}: local runtime section fallbacks must come from the section registry instead of per-section runtime-ui branches`);
    }
    for (const token of [
      'item.id === "agentStudio"',
      'item.id === "notepad"',
      'item.id === "sqlStudio"'
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: local runtime section fallback capability rules belong in the section registry, not runtime-ui (${token})`);
      }
    }
    if (source.includes("function welcomeBack")) {
      errors.push(`${file}: localized welcome text must live in the i18n dictionaries, not runtime-ui locale branches`);
    }
    for (const token of ["sectionDefById", "label: fallback?.label ?? item.label", "i18n.t(localSectionDef.labelKey)"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: built-in navigation labels must prefer local i18n over runtime asset fallbacks (${token})`);
      }
    }
  }
  if (
    file === "apps/foundry-web/src/app/shell/runtime-capabilities.ts" ||
    file === "apps/foundry-web/src/shared/runtime-capabilities.ts"
  ) {
    for (const token of [
      "runtime?.capabilities",
      "runtimeCapabilityDescriptors(runtime)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: runtime capability ids must merge legacy id lists with capability descriptors (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/panels/source-live/SourceLivePage.tsx") {
    if (source.includes("declaredMirrorTargets.length ? declaredMirrorTargets : mirrorTargets")) {
      errors.push(`${file}: Sync output cards must not fall back from declared object scope to unrelated source-level mirror targets`);
    }
    if (!source.includes("operationLogForSync(operationLog, sync)")) {
      errors.push(`${file}: sync status cards must resolve activity through explicit sync scope`);
    }
    if (source.includes("operation.target === syncName")) {
      errors.push(`${file}: sync activity must not infer ownership from translated display names`);
    }
    for (const token of ["sourceLiveDemoModel", "Promise.all([", "reloadSourceMirrorCheckpoints", "limit: 50", "limit: 1000"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Source Live must load each authoritative mirror evidence stream independently and without fixed total limits (${token})`);
      }
    }
    for (const token of [
      "mirrorEvidenceRequestRef",
      "loadAllDataConnectionMirroredDatasetRows",
      "loadAllDataConnectionSourceMirrorCheckpoints",
      "loadAllDataConnectionMirrorSchemaReviews",
      "mirrorEvidenceAbortRef",
      "mirrorRunsAbortRef",
      "controller.signal",
      "currentCheckpointMirroredRows",
      "currentCheckpointSchemaReviews",
      "currentReadyMirrorCheckpoints",
      "mirrorEvidenceRequestRef.current !== requestId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Source Live mirror evidence loading must be complete, cancellable, independently observable, and reject stale responses (${token})`);
      }
    }
  }
}
