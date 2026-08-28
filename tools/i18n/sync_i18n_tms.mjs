import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { XMLBuilder, XMLParser } from "fast-xml-parser";
import { readCatalogFragments, writeCatalogFragments } from "./catalog_fragments.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const catalogDirectory = path.join(repositoryRoot, "apps", "foundry-web", "src", "i18n", "catalogs");
const supportedLocales = new Set(["zh-CN", "ja-JP", "de-DE"]);
const [command, ...arguments_] = process.argv.slice(2);

if (command === "export") await exportCatalogs(arguments_[0]);
else if (command === "import") await importCatalog(arguments_[0], arguments_[1]);
else throw new Error("Usage: sync_i18n_tms.mjs export [output-dir] | import <locale> <xliff-file>");

async function exportCatalogs(outputArgument = "build/i18n-tms") {
  const outputDirectory = path.resolve(repositoryRoot, outputArgument);
  await mkdir(outputDirectory, { recursive: true });
  const source = await catalog("en-US");
  for (const locale of supportedLocales) {
    const target = await catalog(locale);
    const units = Object.keys(source).map((key) => ({
      unit: {
        id: Buffer.from(key).toString("base64url"),
        name: key,
        segment: { source: source[key], target: target[key] }
      }
    }));
    const document = {
      "?xml": { version: "1.0", encoding: "UTF-8" },
      xliff: {
        version: "2.0",
        srcLang: "en-US",
        trgLang: locale,
        xmlns: "urn:oasis:names:tc:xliff:document:2.0",
        file: { id: "foundry-web", unit: units.map((entry) => entry.unit) }
      }
    };
    const xml = new XMLBuilder({ ignoreAttributes: false, attributeNamePrefix: "", format: true }).build(document);
    await writeFile(path.join(outputDirectory, `${locale}.xlf`), `${xml}\n`, "utf8");
  }
  console.log(`Exported ${supportedLocales.size} XLIFF 2.0 catalogs to ${path.relative(repositoryRoot, outputDirectory)}`);
}

async function importCatalog(locale, inputArgument) {
  if (!supportedLocales.has(locale) || !inputArgument) {
    throw new Error("Import requires one of zh-CN, ja-JP, de-DE and an XLIFF file");
  }
  const source = await catalog("en-US");
  const current = await catalog(locale);
  const xml = await readFile(path.resolve(repositoryRoot, inputArgument), "utf8");
  const parsed = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "" }).parse(xml);
  const units = array(parsed?.xliff?.file?.unit);
  const next = { ...current };
  for (const unit of units) {
    const key = typeof unit?.name === "string" ? unit.name : Buffer.from(String(unit?.id ?? ""), "base64url").toString("utf8");
    const target = text(unit?.segment?.target).trim();
    if (!(key in source) || !target) throw new Error(`Invalid or empty translated unit: ${key || "<unknown>"}`);
    if (placeholders(source[key]).join("|") !== placeholders(target).join("|")) {
      throw new Error(`Placeholder mismatch for ${key}`);
    }
    next[key] = target;
  }
  const ordered = Object.fromEntries(Object.keys(source).sort((left, right) => left.localeCompare(right)).map((key) => [key, next[key]]));
  await writeCatalogFragments(catalogDirectory, locale, ordered);
  console.log(`Imported ${units.length} translated units into ${path.relative(repositoryRoot, path.join(catalogDirectory, locale))}`);
}

async function catalog(locale) {
  return (await readCatalogFragments(catalogDirectory, locale)).messages;
}

function array(value) {
  return Array.isArray(value) ? value : value ? [value] : [];
}

function text(value) {
  if (typeof value === "string") return value;
  return typeof value?.["#text"] === "string" ? value["#text"] : "";
}

function placeholders(value) {
  return [...value.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/gu)].map((match) => match[1]).sort();
}
