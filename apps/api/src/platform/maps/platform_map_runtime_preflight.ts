import {
  inspectPlatformMapRuntime,
  platformMapRuntimePolicy
} from "./platform_map_runtime.js";

const policy = platformMapRuntimePolicy();
const health = await inspectPlatformMapRuntime(policy);

process.stdout.write(`${JSON.stringify({
  kind: "platform_map_runtime_preflight",
  policySchemaVersion: policy.schemaVersion,
  policyPath: policy.policyPath,
  ...health
})}\n`);

if (health.status !== "ready") {
  process.stderr.write(`Platform map runtime preflight failed: ${health.reason ?? health.status}\n`);
  process.exitCode = 1;
}
