import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";

export const catalogLocales = ["en-US", "zh-CN", "ja-JP", "de-DE"];

export const catalogParts = [
  "shell",
  "auth",
  "marketing",
  "control-panel",
  "aip-control",
  "governance",
  "resource-management",
  "data-connection",
  "dataset-preview",
  "pipeline",
  "analysis",
  "logic",
  "agent-studio",
  "files",
  "notepad",
  "code",
  "developer-console",
  "workshop",
  "map",
  "machinery",
  "ontology",
  "ontology-detail",
  "ontology-actions",
  "marketplace",
  "model-studio",
  "workflow-lineage",
  "sql-studio",
  "vertex"
];

const prefixParts = new Map(Object.entries({
  account: "auth",
  actionDetail: "ontology-actions",
  actions: "ontology",
  actionTypeDraft: "ontology-actions",
  actionTypeWizard: "ontology-actions",
  adminContact: "control-panel",
  agentStudio: "agent-studio",
  aipControl: "aip-control",
  analysis: "analysis",
  assist: "agent-studio",
  businessCapabilities: "governance",
  capabilities: "governance",
  catalog: "ontology",
  cleanup: "ontology",
  code: "code",
  contourAnalysis: "analysis",
  contourDelivery: "analysis",
  contourHome: "analysis",
  contourLearn: "analysis",
  contourWorkshop: "analysis",
  controlPanel: "control-panel",
  createMenu: "ontology",
  dataConnection: "data-connection",
  datasetPreview: "dataset-preview",
  deletePreflight: "ontology",
  detail: "ontology-detail",
  developerConsole: "developer-console",
  files: "files",
  foundryAuth: "auth",
  gotham: "map",
  governance: "governance",
  lifecycle: "ontology",
  logic: "logic",
  machinery: "machinery",
  map: "map",
  marketing: "marketing",
  marketplace: "marketplace",
  modelStudio: "model-studio",
  notepad: "notepad",
  objectWizard: "ontology",
  ontology: "ontology",
  pipeline: "pipeline",
  promotion: "governance",
  resourceManagement: "resource-management",
  reviewChanges: "ontology",
  sources: "data-connection",
  sqlStudio: "sql-studio",
  vertex: "vertex",
  workflowLineage: "workflow-lineage",
  workshop: "workshop"
}));

export function catalogPartForKey(key) {
  return prefixParts.get(key.split(".", 1)[0]) ?? "shell";
}

export async function readCatalogFragments(catalogDirectory, locale) {
  const localeDirectory = path.join(catalogDirectory, locale);
  const entries = await readdir(localeDirectory, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));
  const messages = {};
  const fragments = new Map();
  const owners = new Map();

  for (const file of files) {
    const part = file.slice(0, -".json".length);
    const absolutePath = path.join(localeDirectory, file);
    const value = JSON.parse(await readFile(absolutePath, "utf8"));
    fragments.set(part, { absolutePath, value });
    for (const [key, text] of Object.entries(value)) {
      const previous = owners.get(key);
      if (previous) throw new Error(`${locale}: duplicate key ${key} in ${previous} and ${file}`);
      owners.set(key, file);
      messages[key] = text;
    }
  }

  return { files, fragments, messages };
}

export async function writeCatalogFragments(catalogDirectory, locale, messages) {
  const localeDirectory = path.join(catalogDirectory, locale);
  await mkdir(localeDirectory, { recursive: true });
  const partitions = new Map(catalogParts.map((part) => [part, {}]));

  for (const key of Object.keys(messages).sort((left, right) => left.localeCompare(right))) {
    partitions.get(catalogPartForKey(key))[key] = messages[key];
  }

  for (const part of catalogParts) {
    const destination = path.join(localeDirectory, `${part}.json`);
    const temporary = `${destination}.tmp`;
    await writeFile(temporary, `${JSON.stringify(partitions.get(part), null, 2)}\n`, "utf8");
    await rename(temporary, destination);
  }
}
