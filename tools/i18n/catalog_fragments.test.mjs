import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  catalogPartForKey,
  catalogParts,
  readCatalogFragments,
  writeCatalogFragments
} from "./catalog_fragments.mjs";

test("catalogPartForKey assigns representative keys to stable domains", () => {
  assert.equal(catalogPartForKey("account.signIn"), "auth");
  assert.equal(catalogPartForKey("ontology.objectTypes"), "ontology");
  assert.equal(catalogPartForKey("detail.actionsMenu"), "ontology-detail");
  assert.equal(catalogPartForKey("actionTypeWizard.title"), "ontology-actions");
  assert.equal(catalogPartForKey("locale.ja-JP"), "shell");
});

test("fragment writes are deterministic and can replace existing files on Windows", async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "foundry-i18n-fragments-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const locale = "en-US";

  const initial = {
    "detail.actionsMenu": "Actions",
    "account.signIn": "Sign in",
    "locale.en-US": "English"
  };
  await writeCatalogFragments(root, locale, initial);
  await writeCatalogFragments(root, locale, {
    ...initial,
    "detail.actionsMenu": "More actions"
  });

  const result = await readCatalogFragments(root, locale);
  assert.deepEqual(result.files, catalogParts.map((part) => `${part}.json`).sort());
  assert.deepEqual(result.messages, {
    "account.signIn": "Sign in",
    "detail.actionsMenu": "More actions",
    "locale.en-US": "English"
  });
  assert.equal(
    await readFile(path.join(root, locale, "ontology-detail.json"), "utf8"),
    '{\n  "detail.actionsMenu": "More actions"\n}\n'
  );
});

test("fragment reads reject duplicate message keys", async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "foundry-i18n-duplicates-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const localeDirectory = path.join(root, "en-US");
  await writeCatalogFragments(root, "en-US", { "account.signIn": "Sign in" });
  await writeFile(path.join(localeDirectory, "duplicate.json"), '{"account.signIn":"Duplicate"}\n', "utf8");

  await assert.rejects(
    readCatalogFragments(root, "en-US"),
    /duplicate key account\.signIn/u
  );
});
