import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import {
  catalogLocales as locales,
  catalogPartForKey,
  catalogParts,
  readCatalogFragments
} from "../i18n/catalog_fragments.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const catalogDirectory = path.join(repositoryRoot, "apps", "foundry-web", "src", "i18n", "catalogs");
const sourceDirectory = path.join(repositoryRoot, "apps", "foundry-web", "src");
const failures = [];
const catalogs = new Map();
const maximumFragmentLines = 2500;

for (const locale of locales) {
  let loaded;
  try {
    loaded = await readCatalogFragments(catalogDirectory, locale);
  } catch (error) {
    failures.push(`${relative(path.join(catalogDirectory, locale))}: invalid catalog fragments (${message(error)})`);
    continue;
  }

  const expectedFiles = catalogParts.map((part) => `${part}.json`).sort((left, right) => left.localeCompare(right));
  const missingFiles = expectedFiles.filter((file) => !loaded.files.includes(file));
  const extraFiles = loaded.files.filter((file) => !expectedFiles.includes(file));
  if (missingFiles.length) failures.push(`${locale}: missing catalog fragments ${missingFiles.join(", ")}`);
  if (extraFiles.length) failures.push(`${locale}: unexpected catalog fragments ${extraFiles.join(", ")}`);

  for (const [part, { absolutePath: file, value }] of loaded.fragments) {
    if (!isStringDictionary(value)) {
      failures.push(`${relative(file)}: fragment must be a flat string dictionary`);
      continue;
    }
    const lineCount = JSON.stringify(value, null, 2).split("\n").length + 1;
    if (lineCount > maximumFragmentLines) {
      failures.push(`${relative(file)}: ${lineCount} lines exceeds the ${maximumFragmentLines}-line catalog fragment budget`);
    }
    const keys = Object.keys(value);
    if (keys.join("\n") !== [...keys].sort((left, right) => left.localeCompare(right)).join("\n")) {
      failures.push(`${relative(file)}: keys must remain deterministically sorted`);
    }
    for (const [key, text] of Object.entries(value)) {
      const expectedPart = catalogPartForKey(key);
      if (expectedPart !== part) failures.push(`${relative(file)}: ${key} belongs in ${expectedPart}.json`);
      if (!key.trim() || !text.trim()) failures.push(`${relative(file)}: ${key || "<empty>"} must have non-empty text`);
      if (text.includes("\uFFFD") || /(?:鏂囨|姗熻|鍒╃敤|銈サ|銉|锛|銆|鈥|歿)/u.test(text)) {
        failures.push(`${relative(file)}: ${key} contains probable mojibake`);
      }
    }
  }
  catalogs.set(locale, loaded.messages);
}

const monoliths = (await readdir(catalogDirectory, { withFileTypes: true }))
  .filter((entry) => entry.isFile() && entry.name.endsWith(".json"));
if (monoliths.length) failures.push(`i18n: monolithic locale catalogs are forbidden (${monoliths.map((entry) => entry.name).join(", ")})`);

const base = catalogs.get("en-US");
if (base) {
  const baseKeys = Object.keys(base);
  for (const locale of locales.slice(1)) {
    const catalog = catalogs.get(locale);
    if (!catalog) continue;
    const keys = Object.keys(catalog);
    const missing = baseKeys.filter((key) => !(key in catalog));
    const extra = keys.filter((key) => !(key in base));
    if (missing.length) failures.push(`${locale}: missing ${summarize(missing)}`);
    if (extra.length) failures.push(`${locale}: extra ${summarize(extra)}`);
    for (const key of baseKeys) {
      if (!(key in catalog)) continue;
      const expected = placeholders(base[key]);
      const actual = placeholders(catalog[key]);
      if (expected.join("|") !== actual.join("|")) {
        failures.push(`${locale}: ${key} placeholder mismatch (${expected.join(", ")} != ${actual.join(", ")})`);
      }
    }
  }

  const usedKeys = await literalMessageKeys();
  const missingUsedKeys = [...usedKeys].filter((key) => key.includes(".") && !(key in base)).sort();
  if (missingUsedKeys.length) failures.push(`source: missing catalog keys ${summarize(missingUsedKeys)}`);
}

const retiredModules = (await walk(path.join(sourceDirectory, "i18n", "locales")))
  .filter((file) => file.endsWith(".ts") && !locales.some((locale) => file.endsWith(`${locale}.ts`)));
if (retiredModules.length) {
  failures.push(`i18n: retired hand-maintained locale modules remain (${retiredModules.map(relative).join(", ")})`);
}

if (failures.length) {
  console.error("i18n catalog check failed:");
  failures.slice(0, 100).forEach((failure) => console.error(`- ${failure}`));
  if (failures.length > 100) console.error(`- ... ${failures.length - 100} more`);
  process.exitCode = 1;
} else {
  console.log(`i18n catalog check passed (${locales.length} locales, ${catalogParts.length} fragments each, ${Object.keys(base ?? {}).length} keys each, JSON/TMS contract).`);
}

function isStringDictionary(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
    && Object.entries(value).every(([key, text]) => key.length > 0 && typeof text === "string");
}

function placeholders(value) {
  return [...value.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/gu)].map((match) => match[1]).sort();
}

async function literalMessageKeys() {
  const keys = new Set();
  const patterns = [
    /\b(?:i18n\.)?t\(\s*["'`]([^"'`$]+)["'`]\s*[,)]/gu,
    /\b(?:labelKey|titleKey|descriptionKey|messageKey|placeholderKey|ariaLabelKey)\s*:\s*["']([^"']+)["']/gu
  ];
  for (const file of await walk(sourceDirectory)) {
    if (!/\.(?:ts|tsx)$/u.test(file) || file.includes(`${path.sep}i18n${path.sep}locales${path.sep}`)) continue;
    const source = await readFile(file, "utf8");
    patterns.forEach((pattern) => {
      for (const match of source.matchAll(pattern)) keys.add(match[1]);
    });
  }
  return keys;
}

async function walk(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await walk(file));
    else result.push(file);
  }
  return result;
}

function relative(file) {
  return path.relative(repositoryRoot, file).replaceAll(path.sep, "/");
}

function summarize(values) {
  return `${values.length} key(s): ${values.slice(0, 12).join(", ")}${values.length > 12 ? ", ..." : ""}`;
}

function message(error) {
  return error instanceof Error ? error.message : String(error);
}
