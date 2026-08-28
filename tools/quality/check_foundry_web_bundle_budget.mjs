import { readdir, stat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  codeBundleBudgetForChunk,
  findMissingCodeBundleChunks,
  resolveCodeBundleBudgets
} from "./foundry_code_bundle_budget.mjs";

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const assetsDir = resolve(workspaceRoot, "apps/foundry-web/dist/assets");
const maxJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_JS_CHUNK_KB, 500);
const maxDeferredMaplibreJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_DEFERRED_MAPLIBRE_JS_CHUNK_KB, 1_100);
const maxCssKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CSS_CHUNK_KB, 500);
const maxInitialCssKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_INITIAL_CSS_CHUNK_KB, 410);
const maxFoundryAuthScreenCssKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_AUTH_SCREEN_CSS_CHUNK_KB, 12);
const maxAccountSettingsPanelCssKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_ACCOUNT_SETTINGS_CSS_CHUNK_KB, 18);
const maxLongTurnMemoryCssKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_LONG_TURN_MEMORY_CSS_CHUNK_KB, 112);
const maxDeferredBlueprintFormsCssKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_DEFERRED_BLUEPRINT_FORMS_CSS_CHUNK_KB, 28);
const maxAdminContactDialogJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_ADMIN_CONTACT_DIALOG_JS_CHUNK_KB, 6);
const maxContourWorkspaceJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTOUR_WORKSPACE_JS_CHUNK_KB, 225);
const maxContourSecondaryBoardsJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTOUR_SECONDARY_BOARDS_JS_CHUNK_KB, 30);
const maxContourTransformBoardsJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTOUR_TRANSFORM_BOARDS_JS_CHUNK_KB, 16);
const maxContourPrimaryBoardViewsJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTOUR_PRIMARY_BOARD_VIEWS_JS_CHUNK_KB, 20);
const maxContourSummaryBoardViewsJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTOUR_SUMMARY_BOARD_VIEWS_JS_CHUNK_KB, 8);
const maxContourChartDashboardBoardViewsJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTOUR_CHART_DASHBOARD_BOARD_VIEWS_JS_CHUNK_KB, 32);
const maxContourGridBoardViewsJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTOUR_GRID_BOARD_VIEWS_JS_CHUNK_KB, 12);
const maxContourVisualizationBoardViewsJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTOUR_VISUALIZATION_BOARD_VIEWS_JS_CHUNK_KB, 36);
const maxContourAggregationBoardViewsJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTOUR_AGGREGATION_BOARD_VIEWS_JS_CHUNK_KB, 18);
const maxContourPrimaryBoardCommonJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTOUR_PRIMARY_BOARD_COMMON_JS_CHUNK_KB, 4);
const maxContourBoardResultDataBarsJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTOUR_BOARD_RESULT_DATA_BARS_JS_CHUNK_KB, 25);
const maxContourTableBoardsJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTOUR_TABLE_BOARDS_JS_CHUNK_KB, 10);
const maxContourJoinBoardJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTOUR_JOIN_BOARD_JS_CHUNK_KB, 15);
const maxContourJoinPickerJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTOUR_JOIN_PICKER_JS_CHUNK_KB, 10);
const maxContourTransformBoardJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTOUR_TRANSFORM_BOARD_JS_CHUNK_KB, 8);
const maxPipelineBuilderJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_PIPELINE_BUILDER_JS_CHUNK_KB, 300);
const maxAnalysisViewCssKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_ANALYSIS_VIEW_CSS_CHUNK_KB, 50);
const maxPipelineBuilderCssKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_PIPELINE_BUILDER_CSS_CHUNK_KB, 80);
const maxControlPanelJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTROL_PANEL_JS_CHUNK_KB, 110);
const maxControlPanelCssKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_CONTROL_PANEL_CSS_CHUNK_KB, 110);
const maxMonacoRuntimeJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_MONACO_RUNTIME_JS_CHUNK_KB, 2_800);
const maxMonacoEditorWorkerJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_MONACO_EDITOR_WORKER_JS_CHUNK_KB, 300);
const maxMonacoJsonWorkerJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_MONACO_JSON_WORKER_JS_CHUNK_KB, 450);
const maxMonacoHtmlWorkerJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_MONACO_HTML_WORKER_JS_CHUNK_KB, 750);
const maxMonacoCssWorkerJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_MONACO_CSS_WORKER_JS_CHUNK_KB, 1_100);
const maxMonacoTypescriptWorkerJsKb = positiveNumber(process.env.FOUNDRY_WEB_MAX_MONACO_TYPESCRIPT_WORKER_JS_CHUNK_KB, 7_100);
const topCount = positiveNumber(process.env.FOUNDRY_WEB_BUNDLE_TOP_COUNT, 10);
const codeBundleBudgets = resolveCodeBundleBudgets();

try {
  const files = await listFiles(assetsDir);
  const chunks = [];
  for (const file of files) {
    if (!file.endsWith(".js") && !file.endsWith(".css")) continue;
    const fileStat = await stat(file);
    chunks.push({
      file,
      name: basename(file),
      kind: file.endsWith(".js") ? "js" : "css",
      kb: fileStat.size / 1024
    });
  }

  const jsChunks = chunks.filter((chunk) => chunk.kind === "js").sort(compareBySizeDesc);
  const cssChunks = chunks.filter((chunk) => chunk.kind === "css").sort(compareBySizeDesc);
  const failures = chunks
    .map((chunk) => ({ ...chunk, limitKb: chunkBudgetKb(chunk) }))
    .filter((chunk) => chunk.kb > chunk.limitKb);
  const missingCodeChunks = findMissingCodeBundleChunks(chunks, codeBundleBudgets);

  printTop("Largest JS chunks", jsChunks, topCount);
  printTop("Largest CSS chunks", cssChunks, topCount);

  if (failures.length || missingCodeChunks.length) {
    console.error("Foundry web bundle budget failed:");
    for (const failure of failures) {
      console.error(`- ${formatChunk(failure)} exceeds ${formatKb(failure.limitKb)}`);
    }
    for (const missing of missingCodeChunks) {
      console.error(`- missing required Code ${missing.kind.toUpperCase()} chunk ${missing.prefix}* (budget ${formatKb(missing.limitKb)})`);
    }
    process.exitCode = 1;
  } else {
    console.log(
      `Foundry web bundle budget passed: JS <= ${formatKb(maxJsKb)}, `
      + `deferred MapLibre JS <= ${formatKb(maxDeferredMaplibreJsKb)}, CSS <= ${formatKb(maxCssKb)}; `
      + `initial/auth/account/Long Turn Memory/deferred forms CSS <= ${formatKb(maxInitialCssKb)}/${formatKb(maxFoundryAuthScreenCssKb)}/${formatKb(maxAccountSettingsPanelCssKb)}/${formatKb(maxLongTurnMemoryCssKb)}/${formatKb(maxDeferredBlueprintFormsCssKb)}, `
      + `admin contact JS <= ${formatKb(maxAdminContactDialogJsKb)}, `
      + `Contour workspace/secondary boards/transform renderer/primary views/result bars/table boards/join board/join picker/transform board JS <= ${formatKb(maxContourWorkspaceJsKb)}/${formatKb(maxContourSecondaryBoardsJsKb)}/${formatKb(maxContourTransformBoardsJsKb)}/${formatKb(maxContourPrimaryBoardViewsJsKb)}/${formatKb(maxContourBoardResultDataBarsJsKb)}/${formatKb(maxContourTableBoardsJsKb)}/${formatKb(maxContourJoinBoardJsKb)}/${formatKb(maxContourJoinPickerJsKb)}/${formatKb(maxContourTransformBoardJsKb)}, `
      + `Contour primary summary/chart/grid/visualization/aggregation/common JS <= ${formatKb(maxContourSummaryBoardViewsJsKb)}/${formatKb(maxContourChartDashboardBoardViewsJsKb)}/${formatKb(maxContourGridBoardViewsJsKb)}/${formatKb(maxContourVisualizationBoardViewsJsKb)}/${formatKb(maxContourAggregationBoardViewsJsKb)}/${formatKb(maxContourPrimaryBoardCommonJsKb)}, `
      + `Pipeline JS <= ${formatKb(maxPipelineBuilderJsKb)}, `
      + `Analysis home CSS <= ${formatKb(maxAnalysisViewCssKb)}, Pipeline CSS <= ${formatKb(maxPipelineBuilderCssKb)}, `
      + `Control Panel JS/CSS <= ${formatKb(maxControlPanelJsKb)}/${formatKb(maxControlPanelCssKb)}; `
      + `deferred local Monaco runtime/editor/json/html/css/TypeScript workers <= ${formatKb(maxMonacoRuntimeJsKb)}/${formatKb(maxMonacoEditorWorkerJsKb)}/${formatKb(maxMonacoJsonWorkerJsKb)}/${formatKb(maxMonacoHtmlWorkerJsKb)}/${formatKb(maxMonacoCssWorkerJsKb)}/${formatKb(maxMonacoTypescriptWorkerJsKb)}; `
      + `required Code Repositories home/workspace JS+CSS, mode content, IDE, editor, Branches, Pull requests, Checks, Settings, Lineage, and Repository activity chunks present and within dedicated limits.`
    );
  }
} catch (error) {
  console.error(`Foundry web bundle budget check failed: ${error instanceof Error ? error.message : String(error)}`);
  console.error("Run npm run foundry:build before checking bundle budgets.");
  process.exitCode = 1;
}

async function listFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await listFiles(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

function printTop(label, chunks, count) {
  console.log(`${label}:`);
  for (const chunk of chunks.slice(0, count)) {
    console.log(`- ${formatChunk(chunk)}`);
  }
}

function formatChunk(chunk) {
  return `${relative(workspaceRoot, chunk.file).replace(/\\/g, "/")} ${formatKb(chunk.kb)}`;
}

function formatKb(value) {
  return `${value.toFixed(2)} kB`;
}

function compareBySizeDesc(left, right) {
  return right.kb - left.kb;
}

function chunkBudgetKb(chunk) {
  const name = basename(chunk.file);
  const codeBudget = codeBundleBudgetForChunk(chunk, codeBundleBudgets);
  if (codeBudget) return codeBudget.limitKb;
  if (chunk.kind === "css" && name.startsWith("index-")) {
    return maxInitialCssKb;
  }
  if (chunk.kind === "css" && name.startsWith("FoundryAuthScreen-")) {
    return maxFoundryAuthScreenCssKb;
  }
  if (chunk.kind === "css" && name.startsWith("AccountSettingsPanel-")) {
    return maxAccountSettingsPanelCssKb;
  }
  if (
    chunk.kind === "css"
    && (
      name.startsWith("feature-control-panel-long-turn-memory-")
      || name.startsWith("LongTurnMemoryPanel-")
      || name.startsWith("LongTurnMemoryAgentStudioSurface-")
      || name.startsWith("LongTurnMemoryDialogLayer-")
    )
  ) {
    return maxLongTurnMemoryCssKb;
  }
  if (chunk.kind === "css" && name.startsWith("blueprint-deferred-forms-")) {
    return maxDeferredBlueprintFormsCssKb;
  }
  if (chunk.kind === "js" && name.startsWith("AdminContactDialog-")) {
    return maxAdminContactDialogJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("vendor-maplibre-")) {
    return maxDeferredMaplibreJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("ContourAnalysisWorkspace-")) {
    return maxContourWorkspaceJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("ContourWorkspaceSecondaryBoards-")) {
    return maxContourSecondaryBoardsJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("ContourWorkspaceTransformBoards-")) {
    return maxContourTransformBoardsJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("ContourWorkspacePrimaryBoardViews-")) {
    return maxContourPrimaryBoardViewsJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("ContourSummaryBoardViews-")) {
    return maxContourSummaryBoardViewsJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("ContourChartDashboardBoardViews-")) {
    return maxContourChartDashboardBoardViewsJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("ContourGridBoardViews-")) {
    return maxContourGridBoardViewsJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("ContourVisualizationBoardViews-")) {
    return maxContourVisualizationBoardViewsJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("ContourAggregationBoardViews-")) {
    return maxContourAggregationBoardViewsJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("ContourPrimaryBoardDownload-")) {
    return maxContourPrimaryBoardCommonJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("ContourWorkspaceBoardResultDataBars-")) {
    return maxContourBoardResultDataBarsJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("ContourTableBoards-")) {
    return maxContourTableBoardsJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("ContourJoinPanels-")) {
    return maxContourJoinBoardJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("ContourJoinDatasetPicker-")) {
    return maxContourJoinPickerJsKb;
  }
  if (
    chunk.kind === "js"
    && /^Contour(?:CombineColumns|DuplicateColumn|Export|Expression|Macro|Obfuscate|RemoveColumns|RemoveDuplicates|RenameColumns|ReorderColumns|SortRows|SplitColumn|Text|UngroupRows|UnionRows|UnpivotColumns)Board-/u.test(name)
  ) {
    return maxContourTransformBoardJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("PipelineBuilder-")) {
    return maxPipelineBuilderJsKb;
  }
  if (chunk.kind === "css" && name.startsWith("AnalysisView-")) {
    return maxAnalysisViewCssKb;
  }
  if (chunk.kind === "css" && name.startsWith("PipelineBuilder-")) {
    return maxPipelineBuilderCssKb;
  }
  if (chunk.kind === "js" && name.startsWith("ControlPanel-")) {
    return maxControlPanelJsKb;
  }
  if (chunk.kind === "css" && name.startsWith("ControlPanel-")) {
    return maxControlPanelCssKb;
  }
  if (chunk.kind === "js" && name.startsWith("vendor-monaco-")) {
    return maxMonacoRuntimeJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("FoundryMonacoEditor-")) {
    return maxMonacoRuntimeJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("workers-")) {
    return 500;
  }
  if (chunk.kind === "js" && name.startsWith("editor.worker-")) {
    return maxMonacoEditorWorkerJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("json.worker-")) {
    return maxMonacoJsonWorkerJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("html.worker-")) {
    return maxMonacoHtmlWorkerJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("css.worker-")) {
    return maxMonacoCssWorkerJsKb;
  }
  if (chunk.kind === "js" && name.startsWith("ts.worker-")) {
    return maxMonacoTypescriptWorkerJsKb;
  }
  return chunk.kind === "js" ? maxJsKb : maxCssKb;
}

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
