import { createHash } from "node:crypto";
import { readFile, readdir, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";

const root = resolve(process.cwd());
const baselineDir = join(root, "apps", "api", "schema", "baseline");
const manifestPath = join(baselineDir, "manifest.json");
const apply = process.argv.slice(2).includes("--apply");
const unknownArguments = process.argv.slice(2).filter((argument) => argument !== "--apply");

if (unknownArguments.length > 0) {
  throw new Error(`Unknown arguments: ${unknownArguments.join(", ")}`);
}

const groups = [
  {
    target: "82_data_execution_storage_convergence.sql",
    sources: [
      "89_data_connection_dataset_kernel_retention.sql",
      "89_data_connection_mirrored_rows_active_index.sql",
      "89_data_connection_mirrored_rows_project_source_index.sql",
      "89_dataset_kernel_projection_heads.sql",
      "89_execution_payload_content_addressing.sql",
      "89_logic_run_history_summary_keyset.sql"
    ]
  },
  {
    target: "83_marketplace_storage_convergence.sql",
    sources: [
      "89_marketplace_catalog_projection.sql",
      "89_marketplace_catalog_projection_rls.sql",
      "89_marketplace_dataset_kernel_retention.sql",
      "89_marketplace_installation_digest_summary.sql",
      "89_marketplace_installation_pagination.sql",
      "89_marketplace_installation_pagination_index_name.sql",
      "89_marketplace_installation_payload_budget.sql",
      "89_marketplace_product_blob_reference_indexes.sql"
    ]
  },
  {
    target: "84_object_index_query_convergence.sql",
    sources: [
      "89_object_index_data_source_type_index.sql",
      "89_object_index_ontology_bindings.sql",
      "89_object_index_tenant_count_functions.sql",
      "89_object_index_tenant_search_functions.sql",
      "89_object_index_z_project_delta_layers.sql",
      "89_object_index_zz_active_search_candidates.sql"
    ]
  },
  {
    target: "85_object_index_storage_convergence.sql",
    sources: [
      "89_object_index_zzz_vacuum_latency.sql",
      "89_object_index_zzzz_snapshot_references.sql",
      "89_object_index_zzzzz_effective_key_lookup.sql",
      "89_object_index_zzzzzz_effective_location_width.sql",
      "89_object_index_zzzzzzz_snapshot_seals.sql"
    ]
  },
  {
    target: "86_pipeline_project_search_convergence.sql",
    sources: [
      "89_pipeline_event_replay_incremental_sweeps.sql",
      "89_pipeline_version_control_kernel.sql",
      "89_pipeline_version_control_z_fk_indexes.sql",
      "89_pipeline_version_control_z_index_cleanup.sql",
      "89_pipeline_version_control_z_workspace_gc_indexes.sql",
      "89_platform_execution_project_finished_index.sql",
      "89_platform_security_spatial_shapes_force_rls.sql",
      "89_project_resource_directory_projection.sql",
      "89_project_resource_directory_projection_metadata.sql",
      "89_project_resource_file_branch_pointer_integrity.sql",
      "89_search_candidate_functions.sql"
    ]
  },
  {
    target: "87_transaction_integrity_convergence.sql",
    sources: [
      "89_tool_results_retention.sql",
      "89_transaction_payload_content_addressing.sql",
      "89_transaction_payload_z_blob_retention.sql",
      "89_transaction_projection_head_integrity.sql"
    ]
  }
];

const digestSource = "zz_logic_run_history_digest_metadata.sql";
const digestTarget = "99_row_level_security.sql";
const retirementDate = "2026-08-11";
const retirementReason = "Absorbed in exact execution order into a bounded domain anchor during the reviewed 2026-08-11 clean-baseline squash; preserve the prior checksum without replaying the retired module.";

function checksum(source) {
  return createHash("sha256").update(source, "utf8").digest("hex");
}

function moduleVersion(filename) {
  return basename(filename, ".sql");
}

function section(filename, source) {
  return [
    `-- BEGIN ABSORBED MODULE: ${filename}`,
    source.trimEnd(),
    `-- END ABSORBED MODULE: ${filename}`,
    ""
  ].join("\n");
}

const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const activeModules = Array.isArray(manifest.modules) ? manifest.modules : [];
const retiredModules = Array.isArray(manifest.retiredModules) ? manifest.retiredModules : [];
const allSources = groups.flatMap((group) => group.sources).concat(digestSource);
const sourceSet = new Set(allSources);
const targetSet = new Set(groups.map((group) => group.target));

if (sourceSet.size !== allSources.length) throw new Error("Squash source modules must be unique.");
const alreadySquashed = allSources.every((source) => !activeModules.includes(source))
  && [...targetSet].every((target) => activeModules.includes(target))
  && allSources.every((source) => retiredModules.some((item) => item.version === moduleVersion(source)));
if (alreadySquashed) {
  console.log(JSON.stringify({
    kind: "foundry_platform_postgres_baseline_squash_status",
    status: "already_applied",
    activeModules: activeModules.length,
    anchors: [...targetSet]
  }, null, 2));
  process.exit(0);
}
for (const source of allSources) {
  if (!activeModules.includes(source)) throw new Error(`Active baseline is missing squash source ${source}.`);
}
for (const target of targetSet) {
  if (activeModules.includes(target)) throw new Error(`Refusing to overwrite existing baseline anchor ${target}.`);
}

const diskModules = (await readdir(baselineDir))
  .filter((filename) => /^[a-z0-9][a-z0-9_-]*\.sql$/.test(filename))
  .sort();
if (diskModules.join("|") !== activeModules.join("|")) {
  throw new Error("Baseline SQL files must exactly match manifest order before squash.");
}

const contents = new Map();
for (const filename of allSources.concat(digestTarget)) {
  contents.set(filename, await readFile(join(baselineDir, filename), "utf8"));
}

const newModules = activeModules.filter((filename) => !sourceSet.has(filename));
for (const group of groups) newModules.push(group.target);
newModules.sort();

const newRetirements = allSources.map((filename) => ({
  version: moduleVersion(filename),
  filename,
  checksum: checksum(contents.get(filename)),
  retiredAt: retirementDate,
  reason: retirementReason
}));
const retiredVersions = new Set(retiredModules.map((item) => item.version));
for (const retirement of newRetirements) {
  if (retiredVersions.has(retirement.version)) {
    throw new Error(`Retired baseline version already exists: ${retirement.version}.`);
  }
}
const generatedAnchors = groups.map((group) => ({
  filename: group.target,
  source: [
    `-- Clean-rebuild domain anchor generated by ${basename(import.meta.filename)}.`,
    "-- Do not apply this consolidated module incrementally to a pre-squash database.",
    "",
    ...group.sources.map((filename) => section(filename, contents.get(filename)))
  ].join("\n")
}));
const consolidatedDigestTarget = [
  contents.get(digestTarget).trimEnd(),
  "",
  section(digestSource, contents.get(digestSource))
].join("\n");

const generatedModuleSources = new Map(generatedAnchors.map((anchor) => [anchor.filename, anchor.source]));
generatedModuleSources.set(digestTarget, consolidatedDigestTarget);
const nextModuleChecksums = {};
for (const filename of newModules) {
  const source = generatedModuleSources.get(filename)
    ?? await readFile(join(baselineDir, filename), "utf8");
  nextModuleChecksums[filename] = checksum(source);
}
const nextManifest = {
  ...manifest,
  modules: newModules,
  moduleChecksums: nextModuleChecksums,
  retiredModules: retiredModules
    .concat(newRetirements)
    .sort((left, right) => left.version.localeCompare(right.version))
};

const report = {
  kind: "foundry_platform_postgres_baseline_squash_plan",
  apply,
  before: activeModules.length,
  after: newModules.length,
  retired: newRetirements.length,
  anchors: generatedAnchors.map(({ filename, source }) => ({
    filename,
    lines: source.split(/\r?\n/).length,
    checksum: checksum(source)
  })),
  digestTarget: {
    filename: digestTarget,
    lines: consolidatedDigestTarget.split(/\r?\n/).length,
    checksum: checksum(consolidatedDigestTarget)
  }
};

if (apply) {
  for (const anchor of generatedAnchors) {
    await writeFile(join(baselineDir, anchor.filename), anchor.source, "utf8");
  }
  await writeFile(join(baselineDir, digestTarget), consolidatedDigestTarget, "utf8");
  await writeFile(manifestPath, `${JSON.stringify(nextManifest, null, 2)}\n`, "utf8");
  for (const filename of allSources) await rm(join(baselineDir, filename));
}

console.log(JSON.stringify(report, null, 2));
