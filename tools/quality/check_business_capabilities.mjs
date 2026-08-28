import { join } from "node:path";
import { loadDotEnv } from "../../build/packages/agent/src/index.js";

const strict = process.argv.includes("--strict");
const VALIDATION_TENANT = Object.freeze({
  organizationId: "platform",
  spaceId: "platform-default"
});
loadDotEnv(join(process.cwd(), ".env"));

// Validate the API dist tree rebuilt by `business-capabilities:check`, never a
// developer machine's persisted .platform registry pointing at an older tree.
process.env.PLATFORM_PLUGIN_REGISTRY_PATH = "deployment/aliyun/platform-plugin-registry.json";

function formatIssue(issue) {
  return [
    issue.severity.toUpperCase(),
    issue.capabilityId,
    issue.field,
    issue.value || "(empty)",
    issue.message
  ].join(" | ");
}

async function main() {
  const [{ createPlatformRuntime, listPlatformRuntimePresets }, { validateRuntimeBusinessCapabilities }] = await Promise.all([
    import("../../apps/api/dist/core/runtime/runtime.js"),
    import("../../apps/api/dist/core/runtime/runtime_business_capability_validation.js")
  ]);
  const presets = listPlatformRuntimePresets();
  let failed = false;

  for (const preset of presets) {
    console.log(`business capability validation starting [${preset.id}]`);
    const runtime = await createPlatformRuntime(process.cwd(), preset.id);
    const metadata = await runtime.metadata();
    const validation = await validateRuntimeBusinessCapabilities(runtime, metadata, VALIDATION_TENANT);

    const { capabilities, errors, warnings } = validation.summary;
    console.log(
      `business capability validation [${preset.id}]: capabilities=${capabilities} errors=${errors} warnings=${warnings}`
    );

    if (validation.issues.length) {
      for (const issue of validation.issues) {
        console.log(formatIssue(issue));
      }
    }

    if (!validation.ok || (strict && warnings > 0)) {
      failed = true;
    }
  }

  if (failed) {
    process.exit(1);
  }
  process.exit(0);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exit(1);
});
