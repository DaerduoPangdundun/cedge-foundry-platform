import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));
const outputRoot = join(repositoryRoot, "docs", "uiux", "object-explorer", "official-reference");
const pagesDirectory = join(outputRoot, "pages");
const assetsDirectory = join(outputRoot, "assets");
const origin = "https://www.palantir.com";
const refresh = process.argv.includes("--refresh");

const pageSlugs = [
  "overview",
  "getting-started",
  "search-objects",
  "search-syntax",
  "understanding-text-search",
  "analyze-sql",
  "filter-results",
  "explore-charts",
  "view-results",
  "pivot-linked",
  "compare-object-sets",
  "save-explorations",
  "save-lists",
  "apply-actions",
  "generate-urls",
  "configure"
];

function sha256(content) {
  return createHash("sha256").update(content).digest("hex");
}

async function fetchRequired(url, attempt = 1) {
  try {
    const response = await fetch(url, {
      headers: {
        "user-agent": "foundry-platform-reference-downloader/1.0"
      },
      redirect: "follow",
      signal: AbortSignal.timeout(15_000)
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return response;
  } catch (error) {
    if (attempt < 2) return fetchRequired(url, attempt + 1);
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to download ${url}: ${message}`);
  }
}

function objectExplorerAssetUrls(html) {
  const matches = html.matchAll(
    /(?:https?:)?\/\/www\.palantir\.com\/docs\/resources\/foundry\/object-explorer\/[^"'<>\\\s?]+|\/docs\/resources\/foundry\/object-explorer\/[^"'<>\\\s?]+/g
  );
  return new Set(
    [...matches].map(([value]) => {
      if (value.startsWith("//")) return `https:${value}`;
      if (value.startsWith("/")) return `${origin}${value}`;
      return value;
    })
  );
}

await mkdir(pagesDirectory, { recursive: true });
await mkdir(assetsDirectory, { recursive: true });

const assetUrls = new Set();

async function downloadPage(slug) {
  const sourceUrl = `${origin}/docs/foundry/object-explorer/${slug}`;
  const fileName = `${slug}.html`;
  let html;
  let resolvedUrl = sourceUrl;
  let warning;
  if (!refresh) {
    try {
      html = await readFile(join(pagesDirectory, fileName), "utf8");
    } catch {
      // Fetch below when no cached page exists.
    }
  }
  try {
    if (!html) {
      const response = await fetchRequired(sourceUrl);
      html = await response.text();
      resolvedUrl = response.url;
      await writeFile(join(pagesDirectory, fileName), html, "utf8");
    }
  } catch (error) {
    html = await readFile(join(pagesDirectory, fileName), "utf8");
    warning = error instanceof Error ? error.message : String(error);
  }
  for (const assetUrl of objectExplorerAssetUrls(html)) assetUrls.add(assetUrl);
  return {
    slug,
    sourceUrl: resolvedUrl,
    file: `pages/${fileName}`,
    bytes: Buffer.byteLength(html),
    sha256: sha256(html),
    ...(warning ? { warning } : {})
  };
}

const pageRecords = [];
for (let index = 0; index < pageSlugs.length; index += 4) {
  const batch = pageSlugs.slice(index, index + 4);
  pageRecords.push(...await Promise.all(batch.map(downloadPage)));
  console.log(`Downloaded ${pageRecords.length}/${pageSlugs.length} pages`);
}

async function downloadAsset(sourceUrl) {
  const requestedFileName = basename(new URL(sourceUrl).pathname);
  try {
    const content = await readFile(join(assetsDirectory, requestedFileName));
    return {
      sourceUrl,
      file: `assets/${requestedFileName}`,
      bytes: content.byteLength,
      sha256: sha256(content),
      cached: true
    };
  } catch {
    // Download the asset when it is not already present in the local reference.
  }
  try {
    const response = await fetchRequired(sourceUrl);
    const content = Buffer.from(await response.arrayBuffer());
    const fileName = basename(new URL(response.url).pathname);
    await writeFile(join(assetsDirectory, fileName), content);
    return {
      sourceUrl: response.url,
      file: `assets/${fileName}`,
      bytes: content.byteLength,
      sha256: sha256(content)
    };
  } catch (error) {
    return {
      sourceUrl,
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

const pendingAssetUrls = [...assetUrls].sort();
const assetRecords = [];
const assetFailures = [];
for (let index = 0; index < pendingAssetUrls.length; index += 12) {
  const batch = pendingAssetUrls.slice(index, index + 12);
  const records = await Promise.all(batch.map(downloadAsset));
  assetRecords.push(...records.filter((record) => "file" in record));
  assetFailures.push(...records.filter((record) => "error" in record));
  console.log(`Processed ${assetRecords.length + assetFailures.length}/${pendingAssetUrls.length} assets`);
}

const manifest = {
  kind: "palantir_object_explorer_official_reference",
  downloadedAt: new Date().toISOString(),
  sourceRoot: `${origin}/docs/foundry/object-explorer/overview/`,
  pageCount: pageRecords.length,
  assetCount: assetRecords.length,
  assetFailureCount: assetFailures.length,
  pages: pageRecords,
  assets: assetRecords,
  assetFailures
};

await writeFile(join(outputRoot, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(`Downloaded ${pageRecords.length} pages and ${assetRecords.length} assets to ${outputRoot}`);
