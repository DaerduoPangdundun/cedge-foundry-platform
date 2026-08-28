import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const repositoryRoot = path.resolve(import.meta.dirname, "..", "..");
const ontologyRoot = path.join(repositoryRoot, "apps", "foundry-web", "src", "features", "ontology");
const sourceExtensions = new Set([".ts", ".tsx", ".css", ".scss"]);
const MAX_SOURCE_LINES = 1_500;

// Existing native controls are frozen as explicit debt. New files cannot add
// native controls, and existing files must not exceed this baseline.
const NATIVE_CONTROL_BASELINE = {
  "action-detail/ActionTypeDetail.tsx": 9,
  "action-registry/ActionTypeRegistryPanel.tsx": 1,
  "app/Ontology.tsx": 3,
  "auxiliary-resource-editor/OntologyAuxiliaryResourceEditor.tsx": 2,
  "create-action-type/ActionTypeDraftWorkspace.tsx": 2,
  "create-action-type/CreateActionTypeDialog.tsx": 12,
  "create-object-type/CreateObjectTypeActionsStep.tsx": 4,
  "create-object-type/CreateObjectTypeDatasourceStep.tsx": 5,
  "create-object-type/CreateObjectTypeDialogLayout.tsx": 1,
  "create-object-type/CreateObjectTypeMetadataStep.tsx": 9,
  "create-object-type/CreateObjectTypePropertiesTable.tsx": 2,
  "create-object-type/CreateObjectTypeTitlePropertyFields.tsx": 4,
  "create-object-type/ObjectTypeBackingDatasetDialog.tsx": 3,
  "function-detail/OntologyFunctionDetail.tsx": 4,
  "graph/OntologyGraph.tsx": 1,
  "import-blueprint/OntologyBlueprintImportDialog.tsx": 1,
  "link-detail/LinkTypeDetail.tsx": 3,
  "object-detail/ObjectActionsTab.tsx": 2,
  "object-detail/ObjectConfigTab.tsx": 3,
  "object-detail/ObjectDataTab.tsx": 7,
  "object-detail/ObjectDetailHeader.tsx": 3,
  "object-detail/ObjectOverviewTab.tsx": 5,
  "object-detail/ObjectPropertiesTab.tsx": 5,
  "object-detail/ObjectTypeConfigEditor.tsx": 9,
  "object-detail/ObjectUsageTab.tsx": 1,
  "object-detail/PropertyEditorDetails.tsx": 8,
  "object-detail/VectorPropertySettings.tsx": 5,
  "overview/OntologyOverview.tsx": 4,
  "review-changes/ReviewChangesDialog.tsx": 9
};

const violations = [];
const files = await walk(ontologyRoot);

for (const file of files) {
  if (!sourceExtensions.has(path.extname(file))) continue;
  const source = await readFile(file, "utf8");
  const relativePath = path.relative(ontologyRoot, file).replaceAll(path.sep, "/");
  const lineCount = source.split(/\r?\n/u).length;

  if (lineCount > MAX_SOURCE_LINES) {
    violations.push(`${relativePath}: ${lineCount} lines exceeds the ${MAX_SOURCE_LINES}-line limit`);
  }
  for (const token of ["@ts-ignore", "@ts-expect-error", "eslint-disable"]) {
    if (source.includes(token)) violations.push(`${relativePath}: forbidden suppression ${token}`);
  }
  if (/\bconsole\.(?:debug|log|warn|error)\s*\(/u.test(source)) {
    violations.push(`${relativePath}: console logging is not allowed in Ontology Manager source`);
  }
  if (relativePath.startsWith("cleanup/") && /\.(?:ts|tsx)$/u.test(relativePath) && /[\u3400-\u9fff]/u.test(source)) {
    violations.push(`${relativePath}: user-facing Chinese text must be provided through i18n`);
  }
  if (path.extname(file) === ".tsx") {
    const nativeControls = source.match(/<(?:button|input|select|textarea)\b/gu)?.length ?? 0;
    const baseline = NATIVE_CONTROL_BASELINE[relativePath] ?? 0;
    if (nativeControls > baseline) {
      violations.push(`${relativePath}: ${nativeControls} native controls exceeds baseline ${baseline}; use Blueprint`);
    }
  }
}

if (violations.length) {
  console.error("Ontology Manager frontend standards check failed:");
  for (const violation of violations) console.error(`- ${violation}`);
  process.exitCode = 1;
} else {
  console.log(`Ontology Manager frontend standards check passed (${files.length} files inspected).`);
}

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => {
    const absolutePath = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(absolutePath) : [absolutePath];
  }));
  return nested.flat();
}
