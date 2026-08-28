import { readFile, stat } from "node:fs/promises";
import { basename, dirname, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const workspaceRoot = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, (value) => value.slice(1))), "..", "..");
const defaultDistDir = resolve(workspaceRoot, "apps/foundry-web/dist");

export function readInitialAssetReferences(html) {
  const modulePreloads = [];
  const stylesheets = [];
  const entryScripts = [];

  for (const tag of html.match(/<link\b[^>]*>/giu) ?? []) {
    const rel = attribute(tag, "rel");
    const href = attribute(tag, "href");
    if (!href) continue;
    if (rel === "modulepreload") modulePreloads.push(href);
    if (rel === "stylesheet") stylesheets.push(href);
  }
  for (const tag of html.match(/<script\b[^>]*>/giu) ?? []) {
    const src = attribute(tag, "src");
    if (src) entryScripts.push(src);
  }

  return {
    entryScripts: unique(entryScripts),
    modulePreloads: unique(modulePreloads),
    stylesheets: unique(stylesheets)
  };
}

export async function summarizeInitialLoad({
  distDir = defaultDistDir,
  forbiddenJsPrefixes = [],
  limits = {}
} = {}) {
  const html = await readFile(resolve(distDir, "index.html"), "utf8");
  const references = readInitialAssetReferences(html);
  const jsReferences = unique([...references.entryScripts, ...references.modulePreloads]);
  const jsAssets = await Promise.all(jsReferences.map((reference) => assetSummary(distDir, reference, "js")));
  const cssAssets = await Promise.all(references.stylesheets.map((reference) => assetSummary(distDir, reference, "css")));
  const localePreloads = references.modulePreloads.filter((reference) => basename(reference).startsWith("i18n-"));
  const summary = {
    cssAssets: cssAssets.length,
    cssBytes: sum(cssAssets, "bytes"),
    cssGzipBytes: sum(cssAssets, "gzipBytes"),
    jsAssets: jsAssets.length,
    jsBytes: sum(jsAssets, "bytes"),
    jsGzipBytes: sum(jsAssets, "gzipBytes"),
    localePreloads: localePreloads.length
  };
  const violations = [];
  checkLimit(violations, "initial JS assets", summary.jsAssets, limits.maxJsAssets);
  checkLimit(violations, "initial JS KiB", summary.jsBytes / 1024, limits.maxJsKb);
  checkLimit(violations, "initial CSS KiB", summary.cssBytes / 1024, limits.maxCssKb);
  checkLimit(violations, "initial locale preloads", summary.localePreloads, limits.maxLocalePreloads);
  for (const asset of jsAssets) {
    for (const prefix of forbiddenJsPrefixes) {
      if (asset.name.startsWith(prefix)) {
        violations.push(`initial JS asset ${asset.name} matches forbidden prefix ${prefix}`);
      }
    }
  }

  return {
    status: violations.length === 0 ? "ok" : "attention",
    forbiddenJsPrefixes,
    summary,
    limits,
    violations,
    assets: {
      css: cssAssets.sort((left, right) => right.bytes - left.bytes),
      js: jsAssets.sort((left, right) => right.bytes - left.bytes),
      localePreloads
    }
  };
}

function attribute(tag, name) {
  return tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, "iu"))?.[1] ?? null;
}

async function assetSummary(distDir, reference, kind) {
  const pathname = new URL(reference, "http://foundry.local/").pathname.replace(/^\/+/, "");
  const file = resolve(distDir, pathname);
  const escaped = relative(distDir, file).startsWith("..");
  if (escaped) throw new Error(`Initial-load asset escapes dist directory: ${reference}`);
  const [metadata, contents] = await Promise.all([stat(file), readFile(file)]);
  return {
    bytes: metadata.size,
    gzipBytes: gzipSync(contents).byteLength,
    kind,
    name: basename(file),
    reference
  };
}

function checkLimit(violations, label, value, limit) {
  if (limit !== undefined && value > limit) {
    violations.push(`${label} ${round(value)} exceeds ${round(limit)}`);
  }
}

function parseOptions(args) {
  const options = { distDir: defaultDistDir, forbiddenJsPrefixes: [], limits: {} };
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--dist-dir") options.distDir = resolve(args[++index]);
    else if (argument === "--max-js-assets") options.limits.maxJsAssets = positiveNumber(args[++index], argument);
    else if (argument === "--max-js-kb") options.limits.maxJsKb = positiveNumber(args[++index], argument);
    else if (argument === "--max-css-kb") options.limits.maxCssKb = positiveNumber(args[++index], argument);
    else if (argument === "--max-locale-preloads") options.limits.maxLocalePreloads = nonNegativeNumber(args[++index], argument);
    else if (argument === "--forbid-js-prefix") options.forbiddenJsPrefixes.push(requiredText(args[++index], argument));
    else throw new Error(`Unknown argument: ${argument}`);
  }
  return options;
}

function requiredText(value, argument) {
  const text = String(value ?? "").trim();
  if (!text) throw new Error(`${argument} requires a non-empty value`);
  return text;
}

function positiveNumber(value, argument) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${argument} requires a positive number`);
  return parsed;
}

function nonNegativeNumber(value, argument) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`${argument} requires a non-negative number`);
  return parsed;
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function sum(assets, property) {
  return assets.reduce((total, asset) => total + asset[property], 0);
}

function unique(values) {
  return [...new Set(values)];
}

async function main() {
  const report = await summarizeInitialLoad(parseOptions(process.argv.slice(2)));
  console.log(JSON.stringify(report, null, 2));
  if (report.status !== "ok") process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
