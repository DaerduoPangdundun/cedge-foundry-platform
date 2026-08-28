import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const moduleDirectory = dirname(fileURLToPath(import.meta.url));
const serviceModules = [
  "platform_agents.ts",
  "platform_agent_registry_operations.ts",
  "platform_agent_session_operations.ts",
  "platform_agent_job_operations.ts",
  "platform_agent_draft_operations.ts",
  "platform_agent_service_support.ts",
  "platform_agent_runtime.ts",
  "platform_agent_handle.ts",
  "platform_agent_runtime_driver.ts",
  "platform_agent_runtime_kernel.ts",
  "platform_agent_runtime_kernel_plugins.ts",
  "platform_agent_runtime_profile.ts",
  "platform_agent_runtime_session.ts",
  "platform_agent_runtime_session_plugin.ts",
  "platform_agent_runtime_session_projection.ts",
  "platform_agent_runtime_session_read.ts",
  "platform_agent_runtime_model_loop.ts",
  "platform_agent_runtime_retrieval.ts",
  "platform_agent_runtime_messages.ts",
  "platform_agent_runtime_tool_definitions.ts",
  "platform_agent_runtime_tool_results.ts",
  "platform_agent_runtime_answers.ts",
  "platform_agent_job_progress_model.ts",
  "platform_agent_job_progress_events.ts",
  "platform_agent_awareness_summary_types.ts",
  "platform_agent_awareness_product_summary_types.ts",
  "platform_agent_awareness_catalog_summaries.ts",
  "platform_agent_awareness_platform_catalog_summaries.ts",
  "platform_agent_awareness_provider.ts"
];

test("keeps Agent Studio service responsibilities below the 1000-line module ceiling", () => {
  for (const fileName of serviceModules) {
    const source = readFileSync(join(moduleDirectory, fileName), "utf8");
    const lineCount = source.split(/\r?\n/u).length;
    assert.ok(lineCount <= 1000, `${fileName} has ${lineCount} lines; split its responsibilities before adding more`);
  }
});

test("keeps the Agent runtime kernel independent from concrete drivers and persistence", () => {
  const source = readFileSync(join(moduleDirectory, "platform_agent_runtime_kernel.ts"), "utf8");
  for (const forbiddenDependency of [
    "platform_agent_runtime_model_loop",
    "platform_persistence",
    "OpenAICompatibleChat",
    "PlatformToolService",
    "runAndStore"
  ]) {
    assert.equal(
      source.includes(forbiddenDependency),
      false,
      `Agent runtime kernel must not depend on ${forbiddenDependency}`
    );
  }
});

test("keeps the default policy plugin mounted and model tool execution kernel-guarded", () => {
  const runtimeSource = readFileSync(join(moduleDirectory, "platform_agent_runtime.ts"), "utf8");
  const toolCallSource = readFileSync(join(moduleDirectory, "platform_agent_runtime_tool_calls.ts"), "utf8");

  assert.match(runtimeSource, /createPlatformAgentRuntimeKernel\s*\(/u);
  assert.match(runtimeSource, /createPlatformAgentGovernedWritePolicyPlugin\s*\(/u);
  assert.match(toolCallSource, /kernel\.authorizeTool\s*\(/u);
  assert.match(toolCallSource, /policyPluginId/u);
  assert.match(toolCallSource, /policyDecision:\s*"deny"/u);
});

test("routes production Agent run entrypoints through the Handle-owned default driver", () => {
  const executionSource = readFileSync(
    join(moduleDirectory, "platform_agent_run_execution.ts"),
    "utf8"
  );
  const driverSource = readFileSync(
    join(moduleDirectory, "platform_agent_runtime_driver.ts"),
    "utf8"
  );
  assert.match(executionSource, /executePlatformAgentRuntimeWithHandle\(/);
  assert.doesNotMatch(executionSource, /runAgentWithToolRuntime\(/);
  assert.match(driverSource, /createPlatformAgentHandle\(/);
  assert.match(driverSource, /runAgentWithToolRuntime\(/);
});

test("selects explicit runtime profiles at headless Job and interactive Lite session boundaries", () => {
  const jobSource = readFileSync(join(moduleDirectory, "platform_agent_job_execution.ts"), "utf8");
  const sessionSource = readFileSync(join(moduleDirectory, "platform_agent_session_operations.ts"), "utf8");
  const harnessSource = readFileSync(join(moduleDirectory, "platform_agent_harness_execution.ts"), "utf8");
  const harnessJobSource = readFileSync(join(moduleDirectory, "platform_agent_harness_suite_job_execution.ts"), "utf8");
  assert.match(jobSource, /runtimeProfileId:\s*"headless_job"/);
  assert.match(sessionSource, /runtimeProfileId:\s*"assist"/);
  assert.match(harnessSource, /runtimeProfileId:\s*hooks\?\.runtimeProfileId\s*\?\?\s*"test_harness"/);
  assert.match(harnessJobSource, /runtimeProfileId:\s*"headless_job"/);
});

test("keeps Profiles registered and routes durable Job recovery through Handle resume", () => {
  const profileSource = readFileSync(join(moduleDirectory, "platform_agent_runtime_profile.ts"), "utf8");
  const driverSource = readFileSync(join(moduleDirectory, "platform_agent_runtime_driver.ts"), "utf8");
  const jobSource = readFileSync(join(moduleDirectory, "platform_agent_job_execution.ts"), "utf8");
  assert.match(profileSource, /createPlatformAgentRuntimeProfileRegistry/);
  assert.match(profileSource, /Agent runtime profile .* is not registered/);
  assert.match(profileSource, /cannot replace the profile capability service/);
  assert.match(driverSource, /resolvePlatformAgentRuntimeProfile/);
  assert.match(driverSource, /resumePlatformAgentHandle/);
  assert.match(driverSource, /capabilities\.resume === "unsupported"/);
  assert.match(jobSource, /runtimeResumeState:/);
  assert.match(jobSource, /runtimeProfileId:\s*"headless_job"/);
});

test("exposes durable runtime sessions only through the scoped replay read model", () => {
  const readSource = readFileSync(join(moduleDirectory, "platform_agent_runtime_session_read.ts"), "utf8");
  const routeSource = readFileSync(join(moduleDirectory, "../../routes/agent_run_routes.ts"), "utf8");
  assert.match(readSource, /requireAgentTenantScope\(filters\)/);
  assert.match(readSource, /loadRuntimeSession\(runId, tenant\)/);
  assert.match(readSource, /projectPlatformAgentRuntimeSessionLogs/);
  assert.match(routeSource, /\/runs\/:runId\/runtime-session/);
  assert.match(routeSource, /requireAgentProjectAccess\(request, context, filters, "read"\)/);
});
