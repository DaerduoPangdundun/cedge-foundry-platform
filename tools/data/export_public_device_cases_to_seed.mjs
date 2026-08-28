import { existsSync, statSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

const appRoot = process.cwd();
const windchillRoot = resolve(appRoot, "..");
const defaultCasesDir = resolve(appRoot, ".platform", "public-device-cases");
const defaultDownloadsRoot = resolve(windchillRoot, "downloads");
const defaultSupplementDir = resolve(windchillRoot, "foundry_seed", "supplements");

function argValue(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index === -1 || index + 1 >= process.argv.length) {
    return fallback;
  }
  return process.argv[index + 1];
}

function hasArg(name) {
  return process.argv.includes(name);
}

async function latestNormalizedFile(dir) {
  const files = (await readdir(dir))
    .filter((name) => name.endsWith("-normalized-capa-cases.json"))
    .sort()
    .reverse();
  if (!files.length) {
    throw new Error(`No normalized CAPA cases found in ${dir}. Run npm run public-device:download first.`);
  }
  return join(dir, files[0]);
}

function shortText(value, limit = 160) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit - 3)}...` : text;
}

function safeToken(value, limit = 72) {
  const token = String(value ?? "")
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/--+/g, "-");
  const fallback = "case";
  return (token || fallback).slice(0, limit).replace(/-+$/g, "") || fallback;
}

function csvCell(value) {
  const text = Array.isArray(value) ? value.join("; ") : String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
}

function inferCategories(item) {
  const text = [
    item.source,
    item.classification,
    item.status,
    item.capaPayload?.name,
    item.capaPayload?.description,
    item.capaPayload?.problemSource,
    ...(item.capaPayload?.attachments ?? []),
    ...(item.capaPayload?.associations ?? [])
  ].join(" ").toLowerCase();

  const categories = new Set();
  if (String(item.source ?? "").includes("enforcement")) categories.add("regulatory_recall");
  if (String(item.source ?? "").includes("adverse event")) categories.add("adverse_event");
  if (/lot|code|batch|serial|gtin|udi/.test(text)) categories.add("batch_lot_traceability");
  if (/label|ifu|instruction|documentation|misbrand/.test(text)) categories.add("labeling_or_documentation");
  if (/steril|package|packaging|pouch|seal|contamin/.test(text)) categories.add("sterility_or_packaging");
  if (/software|firmware|cyber|alarm|code|version/.test(text)) categories.add("software_or_cyber");
  if (/manufactur|defect|nonconform|out of specification|oos|failure|malfunction|broken|leak|occlusion/.test(text)) {
    categories.add("manufacturing_process");
    categories.add("nonconformance");
  }
  if (/supplier|vendor|contract manufacturer/.test(text)) categories.add("supplier_quality");
  if (!categories.size) categories.add("quality_review");
  return [...categories].sort();
}

function riskLevel(item, categories) {
  const text = [item.classification, item.status, item.capaPayload?.description].join(" ").toLowerCase();
  if (/class i|death|serious injury|embol|thromb|adverse event/.test(text)) return "high";
  if (/class ii|ongoing|recall|malfunction|steril|software/.test(text)) return "medium";
  if (categories.includes("regulatory_recall")) return "medium";
  return "low";
}

function sourceUrl(item, input) {
  const query = (input.queries ?? []).find((row) => row.id === item.sourceId);
  return query?.url ?? "";
}

function markdownForCase(item, input, index) {
  const categories = inferCategories(item);
  const risk = riskLevel(item, categories);
  const payload = item.capaPayload ?? {};
  const associations = payload.associations ?? [];
  const attachments = payload.attachments ?? [];
  const sourceRecord = {
    source: item.source,
    sourceId: item.sourceId,
    eventId: item.eventId,
    recallNumber: item.recallNumber,
    classification: item.classification,
    status: item.status,
    queryUrl: sourceUrl(item, input)
  };

  return [
    `# Public Device Quality Case ${String(index).padStart(3, "0")}`,
    "",
    "## Case Summary",
    "",
    `- Source: ${item.source || "openFDA public device data"}`,
    `- Source ID: ${item.sourceId || ""}`,
    `- Recall/report number: ${item.recallNumber || item.eventId || ""}`,
    `- Classification/event type: ${item.classification || ""}`,
    `- Status: ${item.status || ""}`,
    `- Company: ${payload.company || ""}`,
    `- Opened at: ${payload.openedAt || ""}`,
    `- Inferred risk: ${risk}`,
    `- Inferred categories: ${categories.join(", ")}`,
    "",
    "## CAPA Intake Draft",
    "",
    `- Request name: ${payload.name || ""}`,
    `- Requester: ${payload.requester || ""}`,
    `- Controlling authority: ${payload.controllingAuthority || ""}`,
    `- Problem source: ${payload.problemSource || ""}`,
    `- Subject type: ${payload.subjectType || ""}`,
    "",
    "## Description",
    "",
    payload.description || "No public narrative was provided by the source record.",
    "",
    "## Evidence Expected By Reviewer",
    "",
    ...(attachments.length ? attachments.map((item) => `- ${item}`) : ["- Source public regulatory record"]),
    "",
    "## Candidate Associations",
    "",
    ...(associations.length ? associations.map((item) => `- ${item}`) : ["- No associations listed"]),
    "",
    "## Suggested Agent Challenge Questions",
    "",
    "- Does this case justify opening a CAPA package, a complaint review, or a nonconformance investigation?",
    "- Which evidence is confirmed, which evidence is assumed, and which evidence is missing?",
    "- Which product, lot, supplier, document, or BOM object should be searched in Windchill next?",
    "- What guardrails should prevent automatic native CAPA creation?",
    "",
    "## Source",
    "",
    `- Query URL: ${sourceRecord.queryUrl}`,
    `- Dataset disclaimer: ${input.disclaimer || "Public regulatory sample for testing only."}`,
    "",
    "## Machine Record",
    "",
    "```json",
    JSON.stringify(sourceRecord, null, 2),
    "```",
    ""
  ].join("\n");
}

function manifestRow({ filePath, downloadsRoot, fileName, caseIndex, item, input }) {
  const stats = statSync(filePath);
  const categories = inferCategories(item);
  const payload = item.capaPayload ?? {};
  const titleSeed = item.recallNumber || item.eventId || payload.company || payload.name || `case-${caseIndex}`;
  return {
    product: "Foundry Source Provenance",
    scenario: "Public Device Quality Cases",
    subsystem: categories.includes("adverse_event") ? "MAUDE Adverse Event" : "Recall Enforcement",
    windchillFolder: "/Default/06 Quality Cases/Public Device CAPA",
    importPhase: 4,
    suggestedObjectType: "Quality Case Document",
    contentRole: "PrimaryEvidence",
    lifecycleState: "Under Review",
    number: `PLATFORM-QA-FDA-${String(caseIndex).padStart(3, "0")}`,
    name: shortText(`${titleSeed} ${payload.company || ""}`, 96),
    fileName,
    relativePath: relative(downloadsRoot, filePath).replace(/\\/g, "/"),
    sourcePath: filePath,
    extension: ".md",
    sizeBytes: stats.size,
    sizeMB: Number((stats.size / 1024 / 1024).toFixed(3)),
    lastWriteTime: stats.mtime.toISOString().slice(0, 19),
    aiScenarios: [
      "quality incident review",
      "CAPA intake",
      "regulatory recall triage",
      "evidence package generation",
      "Windchill search grounding"
    ],
    source: {
      dataset: input.source,
      sourceRecord: item.source,
      sourceId: item.sourceId,
      recallNumber: item.recallNumber,
      eventId: item.eventId,
      queryUrl: sourceUrl(item, input),
      inferredCategories: categories,
      inferredRisk: riskLevel(item, categories)
    }
  };
}

const sourcePath = argValue("--source", null);
const casesDir = resolve(argValue("--cases-dir", defaultCasesDir));
const downloadsRoot = resolve(argValue("--downloads-root", defaultDownloadsRoot));
const supplementDir = resolve(argValue("--supplement-dir", defaultSupplementDir));
const limit = Number(argValue("--limit", "0"));
const includeAll = hasArg("--all") || limit <= 0;
const inputPath = resolve(sourcePath ?? await latestNormalizedFile(casesDir));
const input = JSON.parse(await readFile(inputPath, "utf8"));
const cases = (input.cases ?? []).slice(0, includeAll ? undefined : limit);

if (!cases.length) {
  throw new Error(`No cases found in ${inputPath}.`);
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outDir = resolve(argValue("--out-dir", join(downloadsRoot, "business_cases", `public_device_capa_${stamp}`)));
await mkdir(outDir, { recursive: true });
await mkdir(supplementDir, { recursive: true });

const rows = [];
const indexRows = [[
  "caseNumber",
  "fileName",
  "source",
  "sourceId",
  "recallOrReport",
  "classification",
  "status",
  "company",
  "risk",
  "categories",
  "queryUrl"
]];

let caseIndex = 0;
for (const item of cases) {
  caseIndex += 1;
  const payload = item.capaPayload ?? {};
  const id = safeToken(item.recallNumber || item.eventId || payload.company || payload.name || `case-${caseIndex}`, 48);
  const fileName = `${String(caseIndex).padStart(3, "0")}-${id}.md`;
  const filePath = join(outDir, fileName);
  await writeFile(filePath, markdownForCase(item, input, caseIndex), "utf8");
  const categories = inferCategories(item);
  rows.push(manifestRow({ filePath, downloadsRoot, fileName, caseIndex, item, input }));
  indexRows.push([
    `PLATFORM-QA-FDA-${String(caseIndex).padStart(3, "0")}`,
    fileName,
    item.source,
    item.sourceId,
    item.recallNumber || item.eventId,
    item.classification,
    item.status,
    payload.company,
    riskLevel(item, categories),
    categories.join(";"),
    sourceUrl(item, input)
  ]);
}

const indexCsv = indexRows.map((row) => row.map(csvCell).join(",")).join("\n") + "\n";
const indexPath = join(outDir, "000-public-device-capa-index.csv");
await writeFile(indexPath, indexCsv, "utf8");

const readmePath = join(outDir, "000-public-device-capa-readme.md");
await writeFile(readmePath, [
  "# Public Device CAPA Supplement",
  "",
  `Generated from ${input.source || "openFDA public device data"}.`,
  "",
  "These records are public regulatory samples for Windchill AI development. They should be treated as test evidence, not verified company quality records.",
  "",
  "Primary development targets:",
  "",
  "- CAPA intake triage",
  "- quality incident review",
  "- evidence package generation",
  "- Windchill document-content search",
  "- regulatory recall and MAUDE adverse-event grounding",
  "",
  `Case count: ${cases.length}`,
  `Source file: ${inputPath}`,
  ""
].join("\n"), "utf8");

for (const extraPath of [indexPath, readmePath]) {
  const stats = statSync(extraPath);
  rows.unshift({
    product: "Foundry Source Provenance",
    scenario: "Public Device Quality Cases",
    subsystem: "Case Index",
    windchillFolder: "/Default/06 Quality Cases/Public Device CAPA",
    importPhase: 4,
    suggestedObjectType: extraPath.endsWith(".csv") ? "Quality Case Index" : "Quality Case Readme",
    contentRole: "PrimaryEvidence",
    lifecycleState: "Under Review",
    number: extraPath.endsWith(".csv") ? "PLATFORM-QA-FDA-INDEX" : "PLATFORM-QA-FDA-README",
    name: extraPath.endsWith(".csv") ? "Public device CAPA case index" : "Public device CAPA supplement readme",
    fileName: extraPath.split(/[\\/]/).pop(),
    relativePath: relative(downloadsRoot, extraPath).replace(/\\/g, "/"),
    sourcePath: extraPath,
    extension: extraPath.endsWith(".csv") ? ".csv" : ".md",
    sizeBytes: stats.size,
    sizeMB: Number((stats.size / 1024 / 1024).toFixed(3)),
    lastWriteTime: stats.mtime.toISOString().slice(0, 19),
    aiScenarios: [
      "quality incident review",
      "CAPA intake",
      "regulatory recall triage",
      "evidence package generation"
    ],
    source: {
      dataset: input.source,
      sourceFile: inputPath
    }
  });
}

const manifestPath = resolve(argValue("--manifest", join(supplementDir, `public_device_capa_manifest_${stamp}.json`)));
const summaryPath = manifestPath.replace(/\.json$/i, "_summary.json");
await writeFile(manifestPath, JSON.stringify(rows, null, 2), "utf8");
await writeFile(summaryPath, JSON.stringify({
  ok: true,
  generatedAt: new Date().toISOString(),
  inputPath,
  outputDirectory: outDir,
  manifestPath,
  manifestRows: rows.length,
  caseRows: cases.length,
  product: "Foundry Source Provenance",
  windchillFolder: "/Default/06 Quality Cases/Public Device CAPA",
  source: input.source,
  disclaimer: input.disclaimer
}, null, 2), "utf8");

console.log(JSON.stringify({
  ok: true,
  inputPath,
  outputDirectory: outDir,
  manifestPath,
  summaryPath,
  caseRows: cases.length,
  manifestRows: rows.length
}, null, 2));
