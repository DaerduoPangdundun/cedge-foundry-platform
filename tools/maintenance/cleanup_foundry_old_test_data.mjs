import { pathToFileURL } from "node:url";

export function retiredFoundryTestDataCleanupPlan() {
  return {
    ok: true,
    status: "retired",
    destructive: false,
    reason: "The legacy generic record/key-value stores were removed by Storage Kernel convergence.",
    replacement: "Use cleanup_foundry_test_namespace.mjs for isolated test namespaces or a domain-owned cleanup command."
  };
}

function main() {
  const plan = retiredFoundryTestDataCleanupPlan();
  console.log(JSON.stringify(plan, null, 2));
}

const invokedPath = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === invokedPath) main();
