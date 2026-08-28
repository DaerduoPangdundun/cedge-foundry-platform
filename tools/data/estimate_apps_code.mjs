#!/usr/bin/env node
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const DEFAULT_ROOT = "apps";
const EXCLUDED_DIRS = new Set([
  ".cache",
  ".git",
  ".vite",
  "__MACOSX",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "outputs",
  "tmp"
]);
const EXCLUDED_FILES = new Set([
  "package-lock.json"
]);
const CODE_EXTENSIONS = new Set([
  ".cjs",
  ".css",
  ".html",
  ".java",
  ".js",
  ".jsx",
  ".json",
  ".jsp",
  ".mjs",
  ".sql",
  ".ts",
  ".tsx",
  ".xml"
]);
const DOC_EXTENSIONS = new Set([
  ".md",
  ".mdx"
]);

const args = new Set(process.argv.slice(2));
const includeDocs = args.has("--include-docs");
const rootArg = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
const scanRoot = path.resolve(process.cwd(), rootArg ?? DEFAULT_ROOT);

function isCodeFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return CODE_EXTENSIONS.has(ext) || (includeDocs && DOC_EXTENSIONS.has(ext));
}

function appFor(relativePath) {
  return relativePath.split(path.sep)[0] || "(root)";
}

function surfaceFor(app) {
  if (app === "api") return "backend";
  if (app === "foundry-web") return "frontend";
  return "other";
}

function bucketFor(relativePath) {
  const normalized = relativePath.replaceAll(path.sep, "/");
  const ext = path.extname(relativePath).toLowerCase();
  const base = path.basename(relativePath);
  if (base.endsWith(".test.ts") || base.endsWith(".test.tsx") || base.endsWith(".spec.ts") || base.endsWith(".spec.tsx")) {
    return "tests";
  }
  if (normalized.includes("/test/") || normalized.includes("/tests/") || normalized.includes("/__tests__/")) {
    return "tests";
  }
  if (normalized.includes("/schema/") || ext === ".sql") return "schema";
  if (ext === ".css") return "styles";
  if ([".json", ".xml", ".html"].includes(ext) || base.startsWith("tsconfig") || base.startsWith("vite.config")) {
    return "config";
  }
  if (DOC_EXTENSIONS.has(ext)) return "docs";
  return "production";
}

function addMetric(map, key, metric) {
  const current = map.get(key) ?? { files: 0, lines: 0, nonBlank: 0, bytes: 0 };
  current.files += metric.files;
  current.lines += metric.lines;
  current.nonBlank += metric.nonBlank;
  current.bytes += metric.bytes;
  map.set(key, current);
}

function fileMetric(content, bytes) {
  const lines = content.length === 0 ? 0 : content.split(/\r\n|\r|\n/).length;
  const nonBlank = content.split(/\r\n|\r|\n/).filter((line) => line.trim().length > 0).length;
  return { files: 1, lines, nonBlank, bytes };
}

async function walk(dir, root, out) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      await walk(path.join(dir, entry.name), root, out);
      continue;
    }
    if (!entry.isFile()) continue;
    if (EXCLUDED_FILES.has(entry.name)) continue;

    const filePath = path.join(dir, entry.name);
    if (!isCodeFile(filePath)) continue;
    const relativePath = path.relative(root, filePath);
    const info = await stat(filePath);
    const content = await readFile(filePath, "utf8");
    out.push({
      relativePath,
      app: appFor(relativePath),
      surface: surfaceFor(appFor(relativePath)),
      bucket: bucketFor(relativePath),
      ext: path.extname(filePath).toLowerCase() || "(none)",
      ...fileMetric(content, info.size)
    });
  }
}

function printTable(title, rows, keyName = "name") {
  console.log(`\n${title}`);
  console.log("-".repeat(title.length));
  const normalized = rows.map((row) => ({
    [keyName]: row[keyName],
    files: row.files,
    lines: row.lines,
    nonBlank: row.nonBlank
  }));
  console.table(normalized);
}

function toRows(map, keyName) {
  return Array.from(map.entries())
    .map(([name, metric]) => ({ [keyName]: name, ...metric }))
    .sort((left, right) => right.nonBlank - left.nonBlank || right.lines - left.lines);
}

const records = [];
await walk(scanRoot, scanRoot, records);

const bySurface = new Map();
const byApp = new Map();
const byBucket = new Map();
const bySurfaceBucket = new Map();
const byExtension = new Map();

for (const record of records) {
  addMetric(bySurface, record.surface, record);
  addMetric(byApp, record.app, record);
  addMetric(byBucket, record.bucket, record);
  addMetric(bySurfaceBucket, `${record.surface}/${record.bucket}`, record);
  addMetric(byExtension, record.ext, record);
}

const total = records.reduce(
  (acc, record) => ({
    files: acc.files + record.files,
    lines: acc.lines + record.lines,
    nonBlank: acc.nonBlank + record.nonBlank,
    bytes: acc.bytes + record.bytes
  }),
  { files: 0, lines: 0, nonBlank: 0, bytes: 0 }
);

console.log(`Scanned: ${path.relative(process.cwd(), scanRoot) || scanRoot}`);
console.log(`Excluded dirs: ${Array.from(EXCLUDED_DIRS).sort().join(", ")}`);
console.log(`Extensions: ${Array.from(CODE_EXTENSIONS).sort().join(", ")}${includeDocs ? ", .md, .mdx" : ""}`);
console.log(`\nTotal: ${total.files} files, ${total.lines.toLocaleString()} lines, ${total.nonBlank.toLocaleString()} non-blank lines`);

printTable("By surface", toRows(bySurface, "surface"), "surface");
printTable("By app", toRows(byApp, "app"), "app");
printTable("By kind", toRows(byBucket, "kind"), "kind");
printTable("By surface/kind", toRows(bySurfaceBucket, "surfaceKind"), "surfaceKind");
printTable("By extension", toRows(byExtension, "ext"), "ext");

const mainProduction = records.filter((record) => ["production", "styles"].includes(record.bucket));
const mainTotal = mainProduction.reduce(
  (acc, record) => ({
    files: acc.files + record.files,
    lines: acc.lines + record.lines,
    nonBlank: acc.nonBlank + record.nonBlank,
    bytes: acc.bytes + record.bytes
  }),
  { files: 0, lines: 0, nonBlank: 0, bytes: 0 }
);
console.log(`\nMain production estimate: ${mainTotal.files} files, ${mainTotal.lines.toLocaleString()} lines, ${mainTotal.nonBlank.toLocaleString()} non-blank lines`);

const primaryFrontendBackend = records.filter((record) =>
  ["frontend", "backend"].includes(record.surface)
  && ["production", "styles", "schema"].includes(record.bucket)
);
const primaryBySurface = new Map();
for (const record of primaryFrontendBackend) {
  addMetric(primaryBySurface, record.surface, record);
}
printTable(
  "Primary frontend/backend estimate (production + styles + schema, no tests/config/legacy)",
  toRows(primaryBySurface, "surface"),
  "surface"
);
