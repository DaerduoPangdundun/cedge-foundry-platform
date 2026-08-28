import { existsSync, statSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

const appRoot = process.cwd();
const windchillRoot = resolve(appRoot, "..");
const downloadsRoot = resolve(windchillRoot, "downloads");
const supplementDir = resolve(windchillRoot, "foundry_seed", "supplements");
const suiteRoot = resolve(appRoot, ".platform", "public-recall-suite");
const FDA = "https://api.fda.gov";
const CPSC = "https://www.saferproducts.gov/RestWebServices/Recall";
const NHTSA = "https://api.nhtsa.gov/recalls/recallsByVehicle";

function argValue(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 || index + 1 >= process.argv.length ? fallback : process.argv[index + 1];
}

function safeToken(value, limit = 72) {
  const token = String(value ?? "")
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/--+/g, "-");
  return (token || "case").slice(0, limit).replace(/-+$/g, "") || "case";
}

function shortText(value, limit = 180) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit - 3)}...` : text;
}

function yyyymmdd(value) {
  const text = String(value ?? "");
  return /^\d{8}$/.test(text) ? `${text.slice(0, 4)}/${text.slice(4, 6)}/${text.slice(6, 8)}` : text;
}

function csvCell(value) {
  return `"${String(Array.isArray(value) ? value.join("; ") : value ?? "").replace(/"/g, '""')}"`;
}

function dateFromNhtsa(value) {
  const text = String(value ?? "");
  const match = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : text;
}

function categoryFromText(text) {
  const value = String(text ?? "").toLowerCase();
  const categories = new Set();
  if (/recall|nhtsa|cpsc|enforcement|fda/.test(value)) categories.add("regulatory_recall");
  if (/software|firmware|ota|cyber|barcode|system|cpu|algorithm|display|warning light/.test(value)) categories.add("software_or_cyber");
  if (/label|ifu|instruction|manual|warning|misbrand|allergen|undeclared/.test(value)) categories.add("labeling_or_documentation");
  if (/lot|batch|serial|gtin|udi|upc|date code|model/.test(value)) categories.add("batch_lot_traceability");
  if (/steril|contamin|listeria|salmonella|bacteria|foreign material|metal|glass|plastic|mold/.test(value)) categories.add("sterility_or_contamination");
  if (/fire|burn|overheat|explosion|battery|smoke|electric shock|electrocution/.test(value)) categories.add("safety_hazard");
  if (/air bag|crash|stall|brake|steer|seat belt|fuel pump|injury|death/.test(value)) categories.add("safety_critical");
  if (/manufactur|defect|malfunction|fail|failure|nonconform|compliance|fmvss/.test(value)) categories.add("manufacturing_process");
  if (/supplier|vendor|importer|distributor|retailer|manufacturer/.test(value)) categories.add("supplier_quality");
  if (!categories.size) categories.add("quality_review");
  return [...categories].sort();
}

function riskLevel(text, categories) {
  const value = String(text ?? "").toLowerCase();
  if (/class i|death|serious injury|fire|explosion|crash|air bag|stall|listeria|salmonella|electric shock|electrocution/.test(value)) {
    return "high";
  }
  if (/class ii|injury|burn|overheat|recall|contamin|foreign material|software|fmvss|compliance/.test(value)) {
    return "medium";
  }
  return categories.includes("regulatory_recall") ? "medium" : "low";
}

async function fetchJson(query) {
  const response = await fetch(query.url, {
    headers: {
      accept: "application/json",
      "user-agent": "foundry-platform-public-recall-suite/0.1"
    }
  });
  const text = await response.text();
  if (!response.ok) {
    if (response.status === 404) return { results: [], value: [], warning: `${query.id}: no records` };
    throw new Error(`${query.id}: ${response.status} ${response.statusText}: ${text.slice(0, 300)}`);
  }
  return JSON.parse(text);
}

function fdaEnforcementCase(record, query, family) {
  const title = shortText(record.product_description, 150) || `${family} recall`;
  const reason = shortText(record.reason_for_recall, 260);
  const lot = shortText(record.code_info || record.more_code_info || "", 180);
  const source = family === "food" ? "openFDA food enforcement" : "openFDA device enforcement";
  const text = [source, title, reason, lot, record.classification, record.status, record.recalling_firm].join(" ");
  const categories = categoryFromText(text);
  return {
    key: `${source}:${record.recall_number || record.event_id || title}`,
    source,
    sourceId: query.id,
    externalId: record.recall_number || record.event_id || "",
    classification: record.classification || "",
    status: record.status || "",
    company: record.recalling_firm || "",
    product: title,
    openedAt: `${yyyymmdd(record.report_date || record.recall_initiation_date)} 00:00 CST`,
    problemSource: family === "food" ? "FDA Food Enforcement Report" : "FDA Device Enforcement Report",
    description: [
      `Recall number: ${record.recall_number || ""}`,
      `Classification: ${record.classification || ""}`,
      `Status: ${record.status || ""}`,
      `Product quantity: ${record.product_quantity || ""}`,
      `Reason: ${record.reason_for_recall || ""}`,
      `Code/Lot: ${lot || "Not listed"}`,
      `Distribution: ${record.distribution_pattern || ""}`
    ].filter(Boolean).join("\n"),
    categories,
    risk: riskLevel(text, categories),
    url: query.url,
    raw: record
  };
}

function firstEventText(record) {
  const rows = Array.isArray(record.mdr_text) ? record.mdr_text : [];
  const selected = rows.find((row) => String(row.text_type_code ?? "").toLowerCase().includes("description")) || rows[0];
  return shortText(selected?.text, 260);
}

function fdaDeviceEventCase(record, query) {
  const device = Array.isArray(record.device) ? record.device[0] ?? {} : {};
  const product = shortText(device.brand_name || device.generic_name || device.openfda?.device_name, 150) || "Medical device event";
  const company = device.manufacturer_d_name || record.manufacturer_name || "";
  const problem = shortText([
    record.event_type,
    ...(Array.isArray(record.product_problems) ? record.product_problems : []),
    firstEventText(record)
  ].filter(Boolean).join(" - "), 260);
  const lot = shortText(device.lot_number || device.model_number || device.catalog_number || "", 140);
  const text = ["openFDA device adverse event MAUDE", product, company, problem, lot, record.event_type].join(" ");
  const categories = categoryFromText(`${text} adverse event malfunction injury`);
  return {
    key: `openFDA device adverse event MAUDE:${record.report_number || record.mdr_report_key || product}`,
    source: "openFDA device adverse event MAUDE",
    sourceId: query.id,
    externalId: record.report_number || record.mdr_report_key || "",
    classification: record.event_type || "",
    status: record.adverse_event_flag === "Y" ? "Adverse event" : "Device event",
    company,
    product,
    openedAt: `${yyyymmdd(record.date_received || record.date_report || record.date_of_event)} 00:00 CST`,
    problemSource: "FDA MAUDE Adverse Event Report",
    description: [
      `Report number: ${record.report_number || ""}`,
      `Event type: ${record.event_type || ""}`,
      `Product problem: ${Array.isArray(record.product_problems) ? record.product_problems.join("; ") : ""}`,
      `Narrative: ${firstEventText(record)}`,
      `Device: ${product}`,
      `Model/Catalog/Lot: ${lot || "Not listed"}`
    ].filter(Boolean).join("\n"),
    categories,
    risk: riskLevel(`${text} adverse event`, categories),
    url: query.url,
    raw: record
  };
}

function cpscCase(record, query) {
  const products = (record.Products ?? []).map((item) => item.Name).filter(Boolean);
  const hazards = (record.Hazards ?? []).map((item) => item.Name).filter(Boolean);
  const remedies = (record.Remedies ?? []).map((item) => item.Name).filter(Boolean);
  const companies = [
    ...(record.Manufacturers ?? []),
    ...(record.Importers ?? []),
    ...(record.Distributors ?? [])
  ].map((item) => item.Name).filter(Boolean);
  const text = [record.Title, record.Description, hazards.join(" "), remedies.join(" "), companies.join(" ")].join(" ");
  const categories = categoryFromText(`CPSC consumer product recall ${text}`);
  return {
    key: `CPSC recall:${record.RecallID || record.RecallNumber || record.Title}`,
    source: "CPSC consumer product recall",
    sourceId: query.id,
    externalId: String(record.RecallNumber || record.RecallID || ""),
    classification: hazards[0] || "",
    status: "Recall",
    company: companies[0] || "",
    product: products[0] || shortText(record.Title, 120),
    openedAt: `${String(record.RecallDate || "").slice(0, 10).replaceAll("-", "/")} 00:00 CST`,
    problemSource: "CPSC Recall API",
    description: [
      `Recall number: ${record.RecallNumber || ""}`,
      `Title: ${record.Title || ""}`,
      `Product: ${products.join("; ")}`,
      `Hazard: ${hazards.join("; ")}`,
      `Injuries/incidents: ${(record.Injuries ?? []).map((item) => item.Name).join("; ")}`,
      `Remedy: ${remedies.join("; ")}`,
      `Description: ${record.Description || ""}`,
      `URL: ${record.URL || ""}`
    ].filter(Boolean).join("\n"),
    categories,
    risk: riskLevel(text, categories),
    url: record.URL || query.url,
    raw: record
  };
}

function nhtsaCase(record, query) {
  const title = `${record.Make || query.make} ${record.Model || query.model} ${record.ModelYear || query.modelYear} ${record.Component || "recall"}`;
  const text = [title, record.Summary, record.Consequence, record.Remedy, record.Manufacturer].join(" ");
  const categories = categoryFromText(`NHTSA vehicle recall ${text}`);
  return {
    key: `NHTSA vehicle recall:${record.NHTSACampaignNumber || title}`,
    source: "NHTSA vehicle recall",
    sourceId: query.id,
    externalId: record.NHTSACampaignNumber || "",
    classification: record.Component || "",
    status: record.overTheAirUpdate ? "OTA remedy" : "Recall",
    company: record.Manufacturer || "",
    product: title,
    openedAt: `${dateFromNhtsa(record.ReportReceivedDate)} 00:00 CST`,
    problemSource: "NHTSA Recalls by Vehicle API",
    description: [
      `Campaign: ${record.NHTSACampaignNumber || ""}`,
      `Vehicle: ${record.ModelYear || ""} ${record.Make || ""} ${record.Model || ""}`,
      `Component: ${record.Component || ""}`,
      `Summary: ${record.Summary || ""}`,
      `Consequence: ${record.Consequence || ""}`,
      `Remedy: ${record.Remedy || ""}`,
      `OTA remedy: ${record.overTheAirUpdate ? "yes" : "no"}`
    ].filter(Boolean).join("\n"),
    categories,
    risk: riskLevel(text, categories),
    url: query.url,
    raw: record
  };
}

function markdownForCase(item, index) {
  return [
    `# Public Recall Quality Case ${String(index).padStart(4, "0")}`,
    "",
    "## Case Summary",
    "",
    `- Source: ${item.source}`,
    `- Source query: ${item.sourceId}`,
    `- External ID: ${item.externalId}`,
    `- Classification/component: ${item.classification}`,
    `- Status: ${item.status}`,
    `- Company: ${item.company}`,
    `- Product: ${item.product}`,
    `- Opened at: ${item.openedAt}`,
    `- Inferred risk: ${item.risk}`,
    `- Inferred categories: ${item.categories.join(", ")}`,
    "",
    "## Quality Intake Draft",
    "",
    `- Request name: ${shortText(`${item.product} - ${item.externalId}`, 220)}`,
    "- Requester: Public recall suite sample",
    "- Controlling authority: Public regulatory source",
    `- Problem source: ${item.problemSource}`,
    "- Subject type: Product",
    "",
    "## Description",
    "",
    item.description || "No public narrative was provided by the source record.",
    "",
    "## Evidence Expected By Reviewer",
    "",
    "- Public regulatory source record",
    "- Product/model/lot or campaign identifier",
    "- Risk classification or hazard description",
    "- Remedy/corrective-action description",
    "- Candidate company, supplier, or manufacturer association",
    "",
    "## Suggested Agent Challenge Questions",
    "",
    "- Should this become a CAPA package, complaint review, nonconformance review, or change proposal?",
    "- Which Windchill product, part, document, supplier, lot, or campaign object should be searched next?",
    "- Which facts are confirmed by source evidence, and which are assumptions?",
    "- What guardrails should prevent automatic native CAPA or change creation?",
    "",
    "## Source",
    "",
    `- URL: ${item.url}`,
    "- Disclaimer: Public regulatory sample for Windchill AI development only.",
    "",
    "## Machine Record",
    "",
    "```json",
    JSON.stringify({
      source: item.source,
      sourceId: item.sourceId,
      externalId: item.externalId,
      categories: item.categories,
      risk: item.risk,
      url: item.url
    }, null, 2),
    "```",
    ""
  ].join("\n");
}

function manifestRow({ filePath, fileName, item, index }) {
  const stats = statSync(filePath);
  const sourceCode = item.source.startsWith("NHTSA")
    ? "NHTSA"
    : item.source.startsWith("CPSC")
      ? "CPSC"
      : item.source.includes("food")
        ? "FDA-FOOD"
        : item.source.includes("MAUDE")
          ? "FDA-MAUDE"
          : "FDA-DEVICE";
  return {
    product: "Foundry Source Provenance",
    scenario: suiteLabel,
    subsystem: sourceCode,
    windchillFolder: `/Default/06 Quality Cases/${folderSegment}/${sourceCode}`,
    importPhase,
    suggestedObjectType: "Public Recall Quality Case",
    contentRole: "PrimaryEvidence",
    lifecycleState: "Under Review",
    number: `${casePrefix}-${String(index).padStart(4, "0")}`,
    name: shortText(`${item.externalId || sourceCode} ${item.company || ""}`, 96),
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
      "change readiness review",
      "supplier quality review",
      "evidence package generation"
    ],
    source: {
      dataset: item.source,
      sourceId: item.sourceId,
      externalId: item.externalId,
      url: item.url,
      inferredCategories: item.categories,
      inferredRisk: item.risk
    }
  };
}

function fdaQuery(endpoint, id, search, limit = 25, skip = 0) {
  return {
    id,
    type: endpoint,
    url: `${FDA}/${endpoint}.json?search=${encodeURIComponent(search)}&limit=${limit}${skip ? `&skip=${skip}` : ""}`
  };
}

const openFdaDeviceEnforcement = [
  ["device-enforcement-software", 'reason_for_recall:"software"', 30],
  ["device-enforcement-sterility", 'reason_for_recall:"sterility"', 25],
  ["device-enforcement-labeling", 'reason_for_recall:"labeling"', 25],
  ["device-enforcement-lot", 'reason_for_recall:"lot"', 25],
  ["device-enforcement-manufacturing", 'reason_for_recall:"manufacturing"', 25],
  ["device-enforcement-catheter-wide", 'product_description:"catheter"', 25, 20],
  ["device-enforcement-stent-wide", 'product_description:"stent"', 25, 10],
  ["device-enforcement-implant-wide", 'product_description:"implant"', 25, 10],
  ["device-enforcement-pump", 'product_description:"pump"', 25],
  ["device-enforcement-diagnostic", 'product_description:"diagnostic"', 25]
].map(([id, search, limit, skip]) => fdaQuery("device/enforcement", id, search, limit, skip ?? 0));

const openFdaFoodEnforcement = [
  ["food-listeria", 'reason_for_recall:"listeria"', 25],
  ["food-salmonella", 'reason_for_recall:"salmonella"', 25],
  ["food-undeclared", 'reason_for_recall:"undeclared"', 25],
  ["food-allergen", 'reason_for_recall:"allergen"', 25],
  ["food-foreign-material", 'reason_for_recall:"foreign material"', 25],
  ["food-metal", 'reason_for_recall:"metal"', 20],
  ["food-glass", 'reason_for_recall:"glass"', 20],
  ["food-milk", 'reason_for_recall:"milk"', 20]
].map(([id, search, limit]) => fdaQuery("food/enforcement", id, search, limit));

const openFdaDeviceEvents = [
  ["device-event-catheter-wide", 'device.generic_name:"CATHETER"', 15, 20],
  ["device-event-stent-wide", 'device.generic_name:"STENT"', 15, 10],
  ["device-event-pump-wide", 'device.generic_name:"PUMP"', 15, 10],
  ["device-event-implant-wide", 'device.generic_name:"IMPLANT"', 15, 10],
  ["device-event-ventilator", 'device.generic_name:"VENTILATOR"', 12],
  ["device-event-defibrillator", 'device.generic_name:"DEFIBRILLATOR"', 12],
  ["device-event-monitor", 'device.generic_name:"MONITOR"', 12],
  ["device-event-infusion", 'device.generic_name:"INFUSION"', 12]
].map(([id, search, limit, skip]) => fdaQuery("device/event", id, search, limit, skip ?? 0));

const cpscQueries = [
  "battery",
  "charger",
  "lithium",
  "fire",
  "toy",
  "stroller",
  "crib",
  "helmet",
  "bicycle",
  "appliance",
  "electronics",
  "furniture",
  "smoke",
  "fall"
].map((term) => ({
  id: `cpsc-${safeToken(term, 24)}`,
  type: "cpsc",
  url: `${CPSC}?format=json&ProductName=${encodeURIComponent(term)}`
}));

const nhtsaVehicles = [
  ["Tesla", "Model 3", "2022"],
  ["Tesla", "Model Y", "2023"],
  ["Honda", "Accord", "2020"],
  ["Toyota", "Camry", "2021"],
  ["Ford", "F-150", "2022"],
  ["Chevrolet", "Silverado", "2021"],
  ["Jeep", "Wrangler", "2022"],
  ["Nissan", "Rogue", "2021"],
  ["Hyundai", "Tucson", "2022"],
  ["BMW", "X5", "2021"],
  ["Mercedes-Benz", "C-Class", "2021"],
  ["Kia", "Telluride", "2022"],
  ["Subaru", "Outback", "2021"],
  ["Volkswagen", "ID.4", "2023"]
].map(([make, model, modelYear]) => ({
  id: `nhtsa-${safeToken(`${make}-${model}-${modelYear}`, 40)}`,
  type: "nhtsa",
  make,
  model,
  modelYear,
  url: `${NHTSA}?make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}&modelYear=${encodeURIComponent(modelYear)}`
}));

const maxCases = Math.max(1, Number(argValue("--max-cases", "500")));
const importPhase = Math.max(1, Number(argValue("--phase", "5")));
const casePrefix = safeToken(argValue("--case-prefix", "PLATFORM-QA-PUB"), 32);
const suiteLabel = argValue("--suite-label", "Public Recall Suite");
const folderSegment = argValue("--folder-segment", suiteLabel);
const queryTypes = new Set(String(argValue("--query-types", ""))
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean));
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outDir = resolve(argValue("--out-dir", join(downloadsRoot, "business_cases", `public_recall_suite_${stamp}`)));
const manifestPath = resolve(argValue("--manifest", join(supplementDir, `public_recall_suite_manifest_${stamp}.json`)));
const rawDir = join(suiteRoot, stamp);
await mkdir(outDir, { recursive: true });
await mkdir(rawDir, { recursive: true });
await mkdir(supplementDir, { recursive: true });

const allQueries = [
  ...openFdaDeviceEnforcement,
  ...openFdaDeviceEvents,
  ...openFdaFoodEnforcement,
  ...cpscQueries,
  ...nhtsaVehicles
];
const queries = queryTypes.size ? allQueries.filter((query) => queryTypes.has(query.type)) : allQueries;
const seen = new Set();
const cases = [];
const warnings = [];

for (const query of queries) {
  try {
    const payload = await fetchJson(query);
    await writeFile(join(rawDir, `${query.id}.json`), JSON.stringify(payload, null, 2), "utf8");
    let normalized = [];
    if (query.type === "device/enforcement") {
      normalized = (payload.results ?? []).map((record) => fdaEnforcementCase(record, query, "device"));
    } else if (query.type === "device/event") {
      normalized = (payload.results ?? []).map((record) => fdaDeviceEventCase(record, query));
    } else if (query.type === "food/enforcement") {
      normalized = (payload.results ?? []).map((record) => fdaEnforcementCase(record, query, "food"));
    } else if (query.type === "cpsc") {
      normalized = (Array.isArray(payload) ? payload : payload.value ?? []).map((record) => cpscCase(record, query));
    } else if (query.type === "nhtsa") {
      normalized = (payload.results ?? []).map((record) => nhtsaCase(record, query));
    }
    for (const item of normalized) {
      if (!item.key || seen.has(item.key)) continue;
      seen.add(item.key);
      cases.push(item);
      if (cases.length >= maxCases) break;
    }
  } catch (error) {
    warnings.push(`${query.id}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (cases.length >= maxCases) break;
}

const rows = [];
const indexRows = [[
  "caseNumber",
  "fileName",
  "source",
  "sourceId",
  "externalId",
  "classification",
  "status",
  "company",
  "product",
  "risk",
  "categories",
  "url"
]];

let index = 0;
for (const item of cases) {
  index += 1;
  const sourceCode = item.source.startsWith("NHTSA")
    ? "NHTSA"
    : item.source.startsWith("CPSC")
      ? "CPSC"
      : item.source.includes("food")
        ? "FDA-FOOD"
        : item.source.includes("MAUDE")
          ? "FDA-MAUDE"
          : "FDA-DEVICE";
  const fileName = `${String(index).padStart(4, "0")}-${sourceCode}-${safeToken(item.externalId || item.company || item.product, 60)}.md`;
  const filePath = join(outDir, fileName);
  await writeFile(filePath, markdownForCase(item, index), "utf8");
  rows.push(manifestRow({ filePath, fileName, item, index }));
  indexRows.push([
    `${casePrefix}-${String(index).padStart(4, "0")}`,
    fileName,
    item.source,
    item.sourceId,
    item.externalId,
    item.classification,
    item.status,
    item.company,
    item.product,
    item.risk,
    item.categories.join(";"),
    item.url
  ]);
}

const indexPath = join(outDir, "0000-public-recall-suite-index.csv");
await writeFile(indexPath, indexRows.map((row) => row.map(csvCell).join(",")).join("\n") + "\n", "utf8");
const readmePath = join(outDir, "0000-public-recall-suite-readme.md");
await writeFile(readmePath, [
  `# ${suiteLabel}`,
  "",
  "Public regulatory recall and adverse-event examples for Windchill AI development.",
  "",
  "Sources:",
  "",
  "- openFDA device enforcement",
  "- openFDA device event / MAUDE",
  "- openFDA food enforcement",
  "- CPSC consumer product recall API",
  "- NHTSA recalls by vehicle API",
  "",
  `Case count: ${cases.length}`,
  `Generated at: ${new Date().toISOString()}`,
  "",
  "These records are public test evidence only. They are not verified company quality records.",
  ""
].join("\n"), "utf8");

for (const extra of [
  { path: readmePath, number: `${casePrefix}-README`, name: `${suiteLabel} readme`, type: "Public Recall Readme" },
  { path: indexPath, number: `${casePrefix}-INDEX`, name: `${suiteLabel} index`, type: "Public Recall Index" }
]) {
  const stats = statSync(extra.path);
  rows.unshift({
    product: "Foundry Source Provenance",
    scenario: suiteLabel,
    subsystem: "Index",
    windchillFolder: `/Default/06 Quality Cases/${folderSegment}`,
    importPhase,
    suggestedObjectType: extra.type,
    contentRole: "PrimaryEvidence",
    lifecycleState: "Under Review",
    number: extra.number,
    name: extra.name,
    fileName: extra.path.split(/[\\/]/).pop(),
    relativePath: relative(downloadsRoot, extra.path).replace(/\\/g, "/"),
    sourcePath: extra.path,
    extension: extra.path.endsWith(".csv") ? ".csv" : ".md",
    sizeBytes: stats.size,
    sizeMB: Number((stats.size / 1024 / 1024).toFixed(3)),
    lastWriteTime: stats.mtime.toISOString().slice(0, 19),
    aiScenarios: ["quality incident review", "CAPA intake", "regulatory recall triage", "evidence package generation"],
    source: {
      dataset: "public recall suite",
      generatedAt: new Date().toISOString()
    }
  });
}

const normalizedPath = join(rawDir, "normalized-public-recall-suite.json");
const summaryPath = manifestPath.replace(/\.json$/i, "_summary.json");
await writeFile(normalizedPath, JSON.stringify({ generatedAt: new Date().toISOString(), queries, count: cases.length, cases, warnings }, null, 2), "utf8");
await writeFile(manifestPath, JSON.stringify(rows, null, 2), "utf8");
await writeFile(summaryPath, JSON.stringify({
  ok: true,
  generatedAt: new Date().toISOString(),
  outputDirectory: outDir,
  rawDirectory: rawDir,
  manifestPath,
  normalizedPath,
  manifestRows: rows.length,
  caseRows: cases.length,
  warnings,
  bySource: Object.fromEntries(Object.entries(cases.reduce((acc, item) => {
    acc[item.source] = (acc[item.source] ?? 0) + 1;
    return acc;
  }, {})).sort())
}, null, 2), "utf8");

console.log(JSON.stringify({
  ok: true,
  outputDirectory: outDir,
  rawDirectory: rawDir,
  manifestPath,
  summaryPath,
  normalizedPath,
  caseRows: cases.length,
  manifestRows: rows.length,
  warnings
}, null, 2));
