import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const root = path.resolve(import.meta.dirname, "..", "..");
const agentCore = path.join(root, "packages", "agent", "src", "core");
const appSourceRoots = [path.join(root, "apps", "api", "src")];
const requiredRuntimeMechanisms = [
  "detectScenarioIntentFromProfiles",
  "buildScenarioAgentPlan",
  "runScenarioProfileTools",
  "buildCoreAgentEvidencePackage"
];

const coreFiles = (await walk(agentCore)).filter(sourceFile);
const applicationFiles = (await Promise.all(appSourceRoots.map(walk)))
  .flat()
  .filter((file) => sourceFile(file) && !/\.test\.[^.]+$/u.test(file));
const applicationSources = await Promise.all(applicationFiles.map(async (file) => ({
  file,
  source: await readFile(file, "utf8")
})));

const exports = new Set();
for (const file of coreFiles) {
  const source = await readFile(file, "utf8");
  for (const match of source.matchAll(/\bexport\s+(?:async\s+)?(?:function|class|const|let|var|interface|type)\s+([A-Za-z_$][\w$]*)/gu)) {
    exports.add(match[1]);
  }
}

const inventory = [...exports].sort().map((symbol) => ({
  symbol,
  productionCallers: applicationSources.filter(({ source }) => new RegExp(`\\b${escapeRegex(symbol)}\\b`, "u").test(source))
    .map(({ file }) => path.relative(root, file).replaceAll("\\", "/"))
}));
const missingRequired = requiredRuntimeMechanisms.filter((symbol) =>
  !inventory.find((entry) => entry.symbol === symbol)?.productionCallers.length
);
const unreferenced = inventory.filter((entry) => entry.productionCallers.length === 0).map((entry) => entry.symbol);

if (missingRequired.length) {
  console.error(`Agent mechanism wiring check failed: no production caller for ${missingRequired.join(", ")}`);
  process.exitCode = 1;
} else {
  console.log(`Agent mechanism wiring check passed: ${requiredRuntimeMechanisms.length} required orchestration mechanisms have production callers.`);
}
console.log(JSON.stringify({
  exportedCoreSymbols: inventory.length,
  externallyReferencedSymbols: inventory.length - unreferenced.length,
  unreferencedExportCandidates: unreferenced
}, null, 2));

function sourceFile(file) {
  return /\.(?:ts|tsx)$/u.test(file) && !/\.test\.[^.]+$/u.test(file);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const children = await Promise.all(entries.map((entry) => {
    const absolute = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(absolute) : [absolute];
  }));
  return children.flat();
}
