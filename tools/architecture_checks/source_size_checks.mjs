const DEFAULT_PRODUCTION_SOURCE_LINE_LIMIT = 2_000;

// Existing debt is frozen at the audited snapshot. Entries may only move down
// or be removed after extraction; new production files receive the default cap.
const GRANDFATHERED_SOURCE_LINE_LIMITS = new Map([
  ["apps/api/src/platform/developer-applications/developer_application_service.ts", 4_944],
  ["apps/api/src/core/runtime/control_plane_services.ts", 3_597],
  ["apps/api/src/platform/foundry-config/foundry_config.ts", 3_468],
  ["packages/shared/src/simulation.ts", 2_999],
  ["apps/foundry-web/src/features/analysis/components/ContourAnalysisWorkspace.tsx", 2_799],
  ["apps/api/src/platform/identity/platform_auth_postgres_repository.ts", 2_657],
  ["packages/notepad-runtime/src/schema-text.ts", 2_442],
  ["apps/foundry-web/src/features/data-connection/panels/source-live/SourceLivePage.tsx", 2_424],
  ["apps/api/src/aip_control/aip_control.ts", 2_377],
  ["packages/shared/src/marketplace.ts", 2_348],
  ["apps/api/src/pipeline/mapping-blueprint-kinds/maritime_mapping_blueprint.ts", 2_328],
  ["packages/notepad-runtime/src/schema-layout.ts", 2_281],
  ["packages/shared/src/actions.ts", 2_212],
  ["apps/api/src/machinery/machinery_runtime_preflight.ts", 2_201],
  ["apps/api/src/ontology/promotion/platform_ontology_promotion_validation.ts", 2_197],
  ["packages/shared/src/notepad.ts", 2_197],
  ["apps/api/src/platform/simulation/rule-runners/town_resident_behavior_tick_output.ts", 2_133],
  ["packages/shared/src/ontology.ts", 2_080],
  ["apps/foundry-web/src/features/machinery/components/MachineryInspector.tsx", 2_047],
  ["packages/shared/src/index.ts", 2_600]
]);

const FILE_SPECIFIC_LIMITS = new Map([
  ["apps/api/src/presets/core/platform_core_runtime_services.ts", 1_300]
]);

export function checkProductionSourceFileSize(file, text, errors) {
  if (!isProductionSource(file)) return;
  const lines = text.length === 0
    ? 0
    : text.split(/\r?\n/u).length - (text.endsWith("\n") ? 1 : 0);
  const limit = FILE_SPECIFIC_LIMITS.get(file)
    ?? GRANDFATHERED_SOURCE_LINE_LIMITS.get(file)
    ?? DEFAULT_PRODUCTION_SOURCE_LINE_LIMIT;
  if (lines > limit) {
    errors.push(`${file}: production source has ${lines} lines; split responsibilities before exceeding the ${limit}-line budget`);
  }
}

function isProductionSource(file) {
  if (!/\.(?:ts|tsx)$/u.test(file)) return false;
  if (!/^(?:apps|packages)\//u.test(file)) return false;
  if (/(?:^|\/)node_modules\//u.test(file) || /(?:^|\/)dist\//u.test(file)) return false;
  if (/\.generated\.(?:ts|tsx)$/u.test(file)) return false;
  return !/(?:\.test|\.spec|\.integration\.test)\.(?:ts|tsx)$/u.test(file);
}
