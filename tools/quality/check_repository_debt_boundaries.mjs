import { execFileSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const repositoryRoot = path.resolve(import.meta.dirname, "..", "..");
const configuredBaseRef = process.env.FOUNDRY_STANDARDS_BASE_REF?.trim();
const baseRef = configuredBaseRef && !/^0+$/u.test(configuredBaseRef) ? configuredBaseRef : "HEAD";
const violations = [];

const rootPackage = JSON.parse(await readFile(path.join(repositoryRoot, "package.json"), "utf8"));
for (const dependency of Object.keys(rootPackage.dependencies ?? {})) {
  if (dependency.startsWith("@types/")) {
    violations.push(`package.json: ${dependency} is compile-time only and belongs in devDependencies`);
  }
}

const governedHeavyDependencies = new Set([
  "@blueprintjs/icons",
  "@carbon/icons-react",
  "@turf/boolean-contains",
  "@turf/boolean-equal",
  "@turf/buffer",
  "h3-js",
  "maplibre-gl",
  "proj4",
  "react-vega",
  "vega",
  "vega-embed",
  "vega-lite"
]);
for (const dependency of Object.keys(rootPackage.dependencies ?? {})) {
  if (isVisualizationOrIconDependency(dependency) && !governedHeavyDependencies.has(dependency)) {
    violations.push(`package.json: ungoverned visualization/icon dependency ${dependency}; reuse the existing stack or update the bundle policy explicitly`);
  }
}

const agentProductionFiles = (await walk(path.join(repositoryRoot, "apps", "api", "src", "platform", "agents")))
  .filter((file) => /\.(?:ts|tsx)$/u.test(file) && !/\.test\.[^.]+$/u.test(file));
if (agentProductionFiles.length > 140) {
  violations.push(`apps/api/src/platform/agents: ${agentProductionFiles.length} production files exceeds the 140-file domain cap; consolidate responsibilities before adding files`);
}

for (const relativePath of changedAgentTests()) {
  const currentPath = path.join(repositoryRoot, relativePath);
  const currentBytes = (await readFile(currentPath)).byteLength;
  const baselineBytes = readBytesAtRef(baseRef, relativePath);
  const allowedBytes = Math.max(64 * 1024, baselineBytes);
  if (currentBytes > allowedBytes) {
    violations.push(`${relativePath}: ${currentBytes} bytes exceeds allowed ${allowedBytes}; split the test specification instead of growing the monolith`);
  }
}

const MAX_NEW_PRODUCTION_SOURCE_LINES = 1_500;
let governedProductionFiles = 0;
for (const relativePath of changedProductionSources()) {
  const currentPath = path.join(repositoryRoot, relativePath);
  const currentSource = await readFile(currentPath, "utf8");
  const currentLines = sourceLineCount(currentSource);
  const baselineSource = readTextAtRef(baseRef, relativePath);
  const baselineLines = baselineSource === null ? 0 : sourceLineCount(baselineSource);
  const allowedLines = Math.max(MAX_NEW_PRODUCTION_SOURCE_LINES, baselineLines);
  governedProductionFiles += 1;
  if (currentLines > allowedLines) {
    violations.push(
      `${relativePath}: ${currentLines} lines exceeds allowed ${allowedLines}; split the production module instead of growing a monolith`
    );
  }
}

await assertSimulationBoundaries();

if (violations.length) {
  console.error(`Repository debt boundary check failed against ${baseRef}:`);
  for (const violation of violations) console.error(`- ${violation}`);
  process.exitCode = 1;
} else {
  console.log(`Repository debt boundary check passed (agent files ${agentProductionFiles.length}, governed production changes ${governedProductionFiles}, baseline ${baseRef}).`);
}

function isVisualizationOrIconDependency(name) {
  return /(?:icon|chart|plot|graph|maplibre|leaflet|vega|turf|h3|proj4)/iu.test(name);
}

function changedAgentTests() {
  const tracked = execFileSync("git", [
    "diff", "--name-only", "--diff-filter=ACMR", baseRef, "--",
    "apps/api/src/platform/agents", "apps/api/src/routes/agents.test.ts"
  ], { cwd: repositoryRoot, encoding: "utf8" });
  const untracked = execFileSync("git", [
    "ls-files", "--others", "--exclude-standard", "--",
    "apps/api/src/platform/agents", "apps/api/src/routes/agents.test.ts"
  ], { cwd: repositoryRoot, encoding: "utf8" });
  return [...new Set(`${tracked}\n${untracked}`.split(/\r?\n/u).map((entry) => entry.trim())
    .filter((entry) => /\.test\.[^.]+$/u.test(entry)))];
}

function changedProductionSources() {
  const scopes = ["apps", "packages"];
  const tracked = execFileSync(
    "git",
    ["diff", "--name-only", "--diff-filter=ACMR", baseRef, "--", ...scopes],
    { cwd: repositoryRoot, encoding: "utf8" }
  );
  const untracked = execFileSync(
    "git",
    ["ls-files", "--others", "--exclude-standard", "--", ...scopes],
    { cwd: repositoryRoot, encoding: "utf8" }
  );
  return [...new Set(`${tracked}\n${untracked}`.split(/\r?\n/u).map((entry) => entry.trim()).filter((entry) => (
    /\.(?:ts|tsx)$/u.test(entry)
    && !/\.(?:test|spec)\.[^.]+$/u.test(entry)
    && !/(?:^|\/)dist(?:\/|$)/u.test(entry)
    && !/(?:^|\/)vendor(?:\/|$)/u.test(entry)
    && !/(?:^|\/)i18n\/locales(?:\/|$)/u.test(entry)
  )))];
}

function readBytesAtRef(ref, relativePath) {
  try {
    return execFileSync("git", ["show", `${ref}:${relativePath}`], { cwd: repositoryRoot, stdio: ["ignore", "pipe", "ignore"] }).byteLength;
  } catch {
    return 0;
  }
}

function readTextAtRef(ref, relativePath) {
  try {
    return execFileSync("git", ["show", `${ref}:${relativePath}`], {
      cwd: repositoryRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    });
  } catch {
    return null;
  }
}

function sourceLineCount(source) {
  return source ? source.split(/\r?\n/u).length : 0;
}

async function assertSimulationBoundaries() {
  const layers = [
    {
      root: "apps/api/src/platform/simulation",
      forbidden: ["apps/foundry-web", "apps/sim-sandbox-web"]
    },
    {
      root: "apps/foundry-web/src/features/simulation",
      forbidden: ["apps/api/src", "apps/sim-sandbox-web"]
    },
    {
      root: "apps/sim-sandbox-web/src",
      forbidden: ["apps/api/src", "apps/foundry-web/src"]
    }
  ];
  for (const layer of layers) {
    const absoluteRoot = path.join(repositoryRoot, layer.root);
    for (const file of await walk(absoluteRoot)) {
      if (!/\.(?:ts|tsx)$/u.test(file)) continue;
      const source = await readFile(file, "utf8");
      for (const token of layer.forbidden) {
        if (source.includes(token)) violations.push(`${path.relative(repositoryRoot, file)}: simulation layer imports forbidden implementation path ${token}`);
      }
    }
  }
}

async function walk(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") return [];
    throw error;
  }
  const nested = await Promise.all(entries.map((entry) => {
    const absolutePath = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(absolutePath) : [absolutePath];
  }));
  return nested.flat();
}
