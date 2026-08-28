import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const ORIGIN = "https://www.palantir.com";
const ROOT_PATH = "/docs/foundry/functions/overview/";
const SNAPSHOT_DATE = process.argv[2] ?? new Date().toISOString().slice(0, 10);
const OUTPUT_ROOT = join("docs", "ontology", "functions", "official-reference", SNAPSHOT_DATE);
const MAX_PAGES = 120;
const DOWNLOAD_CONCURRENCY = 8;

function canonicalPath(value) {
  const url = new URL(value, ORIGIN);
  if (!url.pathname.startsWith("/docs/foundry/functions/")) return null;
  const path = url.pathname.endsWith("/") ? url.pathname : `${url.pathname}/`;
  return path;
}

function fileName(path) {
  const slug = path
    .replace(/^\/docs\/foundry\/functions\//, "")
    .replace(/\/$/, "")
    .replaceAll("/", "--");
  return `${slug || "overview"}.html`;
}

function linkedFunctionPages(html) {
  const pages = new Set();
  const hrefPattern = /href=["']([^"'#?]+)["']/giu;
  for (const match of html.matchAll(hrefPattern)) {
    const path = canonicalPath(match[1]);
    if (path) pages.add(path);
  }
  return pages;
}

async function fetchPage(path) {
  const url = `${ORIGIN}${path}`;
  const response = await fetch(url, {
    headers: {
      "user-agent": "FoundryPlatformReferenceArchiver/1.0"
    },
    redirect: "follow"
  });
  if (!response.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${response.status}`);
  }
  return {
    html: await response.text(),
    url: response.url
  };
}

async function loadPage(path) {
  const outputFile = fileName(path);
  try {
    return {
      html: await readFile(join(OUTPUT_ROOT, outputFile), "utf8"),
      url: `${ORIGIN}${path}`,
      outputFile
    };
  } catch {
    const page = await fetchPage(path);
    await writeFile(join(OUTPUT_ROOT, outputFile), page.html, "utf8");
    return { ...page, outputFile };
  }
}

async function main() {
  await mkdir(OUTPUT_ROOT, { recursive: true });
  const queue = [ROOT_PATH];
  const queued = new Set(queue);
  const records = [];

  while (queue.length && records.length < MAX_PAGES) {
    const remaining = MAX_PAGES - records.length;
    const batch = queue.splice(0, Math.min(DOWNLOAD_CONCURRENCY, remaining));
    const pages = await Promise.all(batch.map(async (path) => ({ path, ...await loadPage(path) })));
    for (const { path, html, url, outputFile } of pages) {
      records.push({
        path,
        sourceUrl: url,
        outputFile,
        bytes: Buffer.byteLength(html),
        sha256: await sha256(html)
      });
      for (const linkedPath of linkedFunctionPages(html)) {
        if (!queued.has(linkedPath)) {
          queued.add(linkedPath);
          queue.push(linkedPath);
        }
      }
    }
  }

  records.sort((left, right) => left.path.localeCompare(right.path));
  const manifest = {
    source: `${ORIGIN}/docs/foundry/functions/`,
    snapshotDate: SNAPSHOT_DATE,
    generatedAt: new Date().toISOString(),
    pageCount: records.length,
    pages: records
  };
  await writeFile(join(OUTPUT_ROOT, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  await writeFile(join(OUTPUT_ROOT, "README.md"), readme(manifest), "utf8");
  process.stdout.write(`Archived ${records.length} Palantir Functions pages in ${OUTPUT_ROOT}\n`);
}

async function sha256(value) {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(value).digest("hex");
}

function readme(manifest) {
  const rows = manifest.pages.map((page) =>
    `| [${page.path.replace("/docs/foundry/functions/", "") || "overview"}](${page.outputFile}) | ${page.sourceUrl} | \`${page.sha256.slice(0, 12)}\` |`
  );
  return [
    "# Palantir Foundry Functions official documentation snapshot",
    "",
    `Snapshot date: ${manifest.snapshotDate}`,
    "",
    `Source: ${manifest.source}`,
    "",
    "This directory is an unmodified HTML reference snapshot used to compare the local implementation with the public official design. Refresh it with:",
    "",
    "```powershell",
    `node --use-env-proxy tools/data/download_palantir_functions_reference.mjs ${manifest.snapshotDate}`,
    "```",
    "",
    "| Page | Source URL | SHA-256 |",
    "| --- | --- | --- |",
    ...rows,
    ""
  ].join("\n");
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
});
