import { createHash } from "node:crypto";

export const BASELINE_ADOPTION_LOCK_KEY = 2051700526;
const SHA = /^[a-f0-9]{64}$/u;
const FILE = /^[a-z0-9][a-z0-9_-]*\.sql$/u;
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const fail = (message) => { throw new Error(`Baseline adoption refused: ${message}`); };
const READ_LEDGER = "select version, filename, checksum, status, to_jsonb(ledger) as preserved_row from public.platform_schema_baseline ledger order by version";

export function baselineModuleSetDigest(modules) {
  return digest(modules.map(({ version, filename, checksum }) => ({ version, filename, checksum })));
}

export function validateBaselineAdoptionManifest(manifest) {
  const adoption = manifest.baselineAdoption;
  if (!adoption || adoption.version !== 1 || !Array.isArray(adoption.sourceModules)
    || adoption.sourceModules.length < 7 || !Array.isArray(adoption.targetModules)
    || adoption.targetModules.length !== 7 || manifest.modules?.length < 7) fail("missing or invalid exact consolidation provenance");
  for (const modules of [adoption.sourceModules, adoption.targetModules]) {
    if (new Set(modules.map((row) => row.version)).size !== modules.length) fail("duplicate module identity");
    for (const row of modules) {
      if (!FILE.test(row.filename) || row.version !== row.filename.slice(0, -4) || !SHA.test(row.checksum)) fail("invalid module pin");
    }
  }
  const retired = new Map((manifest.retiredModules ?? []).map((row) => [row.version, row]));
  for (const source of adoption.sourceModules) {
    const row = retired.get(source.version);
    if (!row || row.filename !== source.filename || row.checksum !== source.checksum) fail("source is not checksum-pinned retired provenance");
  }
  adoption.targetModules.forEach((row, index) => {
    if (manifest.modules[index] !== row.filename || manifest.moduleChecksums?.[row.filename] !== row.checksum
      || retired.has(row.version)) fail("target pins differ from active baseline");
  });
  return adoption;
}

export function planBaselineAdoption(manifest, rows) {
  const adoption = validateBaselineAdoptionManifest(manifest);
  const active = manifest.modules.map((filename) => ({ filename, version: filename.slice(0, -4), checksum: manifest.moduleChecksums[filename] }));
  const known = new Map([...manifest.retiredModules, ...active].map((row) => [row.version, row]));
  const ledger = new Map();
  for (const row of rows) {
    if (ledger.has(row.version)) fail("duplicate ledger identity");
    ledger.set(row.version, row);
    const pin = known.get(row.version);
    if (!pin) fail(`unknown ledger version ${row.version}`);
    if (row.filename !== pin.filename || row.checksum !== pin.checksum || row.status !== "applied") fail(`ledger drift or incomplete status for ${row.version}`);
  }
  const present = adoption.targetModules.filter((row) => ledger.has(row.version));
  if (present.length === adoption.targetModules.length) return { status: "already_adopted", insert: [], sourceModuleCount: adoption.sourceModules.length };
  if (present.length) fail("partial target ledger; automatic repair is forbidden");
  for (const row of adoption.sourceModules) if (!ledger.has(row.version)) fail(`missing source ledger version ${row.version}`);
  return { status: "adoption_pending", insert: adoption.targetModules, sourceModuleCount: adoption.sourceModules.length };
}

export function assertBaselineEquivalence(evidence, manifest) {
  const adoption = validateBaselineAdoptionManifest(manifest);
  if (evidence?.kind !== "postgres_schema_baseline_equivalence" || evidence.version !== 1
    || evidence.sourceModuleSetSha256 !== baselineModuleSetDigest(adoption.sourceModules)
    || evidence.targetModuleSetSha256 !== baselineModuleSetDigest(adoption.targetModules)
    || evidence.schemaOnlyDumpEqual !== true || !SHA.test(evidence.sourceSchemaSha256)
    || evidence.sourceSchemaSha256 !== evidence.targetSchemaSha256
    || evidence.catalogEqualExceptLedgerCount !== true || evidence.isolated !== true
    || evidence.networkMode !== "none" || evidence.sourceExecutionExit !== 0 || evidence.targetExecutionExit !== 0
    || evidence.productionDatabaseTouched !== false || !SHA.test(evidence.comparisonReceiptSha256)) fail("isolated exact-module equivalence evidence is missing or mismatched");
}

export async function adoptBaselineMetadata({ client, manifest, evidence, verifyFilesCurrent }) {
  assertBaselineEquivalence(evidence, manifest);
  if (typeof verifyFilesCurrent !== "function") fail("a current manifest/SQL preimage verifier is required");
  let open = false;
  try {
    await client.query("begin"); open = true;
    await client.query("set local lock_timeout = '10s'");
    await client.query("select pg_advisory_xact_lock($1)", [BASELINE_ADOPTION_LOCK_KEY]);
    await client.query("lock table public.platform_schema_baseline in exclusive mode");
    await verifyFilesCurrent();
    const baseline = await client.query(READ_LEDGER);
    const plan = planBaselineAdoption(manifest, baseline.rows);
    if (plan.status === "already_adopted") {
      await verifyFilesCurrent(); await client.query("commit"); open = false;
      return { status: "already_adopted", changed: false, inserted: 0, sourceHistoryRetained: true };
    }
    const hooks = await client.query(`select exists(select 1 from pg_trigger where tgrelid = 'public.platform_schema_baseline'::regclass and not tgisinternal)
      or exists(select 1 from pg_rewrite where ev_class = 'public.platform_schema_baseline'::regclass) as unsafe_hooks`);
    if (hooks.rows[0]?.unsafe_hooks !== false) fail("ledger hooks could write outside the metadata ledger");
    for (const row of plan.insert) {
      const result = await client.query(`insert into public.platform_schema_baseline
        (version, filename, checksum, status, started_at, applied_at, completed_at, error)
        values ($1, $2, $3, 'applied', now(), now(), now(), null)`, [row.version, row.filename, row.checksum]);
      if (result.rowCount !== 1) fail("target ledger insert did not affect exactly one row");
    }
    const after = await client.query(READ_LEDGER);
    if (planBaselineAdoption(manifest, after.rows).status !== "already_adopted"
      || after.rows.length !== baseline.rows.length + plan.insert.length) fail("post-write ledger reconciliation failed");
    const newVersions = new Set(plan.insert.map((row) => row.version));
    const original = after.rows.filter((row) => !newVersions.has(row.version));
    if (digest(original) !== digest(baseline.rows)) fail("original schema history changed");
    await verifyFilesCurrent();
    await client.query("commit"); open = false;
    return { status: "adopted", changed: true, inserted: plan.insert.length, sourceHistoryRetained: true };
  } catch (error) {
    if (open) await client.query("rollback").catch(() => undefined);
    throw error;
  }
}
