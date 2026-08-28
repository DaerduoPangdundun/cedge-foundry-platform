import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const repositoryRoot = path.resolve(import.meta.dirname, "..", "..");
const sourceRootPaths = [
  "apps/foundry-web/src",
  "apps/sim-sandbox-web/src"
];
const MAX_SOURCE_LINES = 1_500;
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".css", ".scss"]);
const EXCLUDED_FILE = /(?:^|\/)(?:dist|node_modules)(?:\/|$)|\.(?:test|spec|stories)\.[^.]+$/u;
const NATIVE_CONTROL_PATTERN = /<(?:button|input|select|textarea)\b/gu;
const CONSOLE_PATTERN = /\bconsole\.(?:debug|log|warn|error)\s*\(/gu;
const SUPPRESSIONS = ["@ts-ignore", "@ts-expect-error", "eslint-disable"];

const baseRef = resolveBaseRef();
const violations = [];
let inspected = 0;

for (const relativePath of changedSourceFiles(baseRef)) {
    if (!SOURCE_EXTENSIONS.has(path.extname(relativePath))) continue;
    if (EXCLUDED_FILE.test(relativePath)) continue;

    const file = path.join(repositoryRoot, relativePath);
    const current = await readFile(file, "utf8");
    const baseline = readAtRef(baseRef, relativePath);
    inspected += 1;

    const currentLines = lineCount(current);
    const baselineLines = baseline === null ? 0 : lineCount(baseline);
    const allowedLines = Math.max(MAX_SOURCE_LINES, baselineLines);
    const isLocaleCatalog = relativePath.includes("/i18n/locales/");
    const baseName = path.posix.basename(relativePath);
    const isUiComponent = relativePath.endsWith(".tsx")
      && !baseName.startsWith("use")
      && !baseName.endsWith("Controller.tsx");
    if (!isLocaleCatalog && isUiComponent && currentLines > allowedLines) {
      violations.push(`${relativePath}: ${currentLines} lines exceeds allowed ${allowedLines}; split the module instead of growing existing debt`);
    }

    compareDebt(relativePath, "native HTML controls", count(current, NATIVE_CONTROL_PATTERN), count(baseline, NATIVE_CONTROL_PATTERN),
      "use Blueprint controls for new UI");
    compareDebt(relativePath, "console calls", count(current, CONSOLE_PATTERN), count(baseline, CONSOLE_PATTERN),
      "use the governed telemetry/logger boundary");
    for (const token of SUPPRESSIONS) {
      compareDebt(relativePath, token, occurrences(current, token), occurrences(baseline, token), "remove the suppression or add a typed boundary");
    }
}

if (violations.length) {
  console.error(`Foundry frontend standards check failed against ${baseRef}:`);
  for (const violation of violations) console.error(`- ${violation}`);
  process.exitCode = 1;
} else {
  console.log(`Foundry frontend standards check passed (${inspected} production files, baseline ${baseRef}).`);
}

function compareDebt(file, label, current, baseline, guidance) {
  if (current > baseline) violations.push(`${file}: ${label} increased ${baseline} -> ${current}; ${guidance}`);
}

function count(source, pattern) {
  if (!source) return 0;
  return source.match(pattern)?.length ?? 0;
}

function occurrences(source, token) {
  if (!source) return 0;
  return source.split(token).length - 1;
}

function lineCount(source) {
  return source.split(/\r?\n/u).length;
}

function resolveBaseRef() {
  const configured = process.env.FOUNDRY_STANDARDS_BASE_REF?.trim();
  if (configured && !/^0+$/u.test(configured) && gitRefExists(configured)) return configured;
  if (gitRefExists("HEAD")) return "HEAD";
  throw new Error("A git baseline is required for the incremental frontend standards gate.");
}

function gitRefExists(ref) {
  try {
    execFileSync("git", ["rev-parse", "--verify", `${ref}^{commit}`], { cwd: repositoryRoot, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function readAtRef(ref, relativePath) {
  try {
    return execFileSync("git", ["show", `${ref}:${relativePath}`], { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
}

function changedSourceFiles(ref) {
  const tracked = execFileSync("git", [
    "diff", "--name-only", "--diff-filter=ACMR", ref, "--", ...sourceRootPaths
  ], { cwd: repositoryRoot, encoding: "utf8" });
  const untracked = execFileSync("git", [
    "ls-files", "--others", "--exclude-standard", "--", ...sourceRootPaths
  ], { cwd: repositoryRoot, encoding: "utf8" });
  return [...new Set(`${tracked}\n${untracked}`.split(/\r?\n/u).map((entry) => entry.trim()).filter(Boolean))];
}
