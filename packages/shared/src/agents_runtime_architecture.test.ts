import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

function readAgentsRuntimeSource(): string {
  return readFileSync(join(process.cwd(), "packages", "shared", "src", "agents_runtime.ts"), "utf8");
}

describe("agents runtime architecture", () => {
  it("keeps runtime dynamic node queue contracts ready for independent row storage", () => {
    const source = readAgentsRuntimeSource();

    for (const token of [
      "queueItemId: string",
      "backlogSummary?: PlatformAgentRuntimeDynamicNodeQueueSummary",
      "terminalEvidence?: PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem[]",
      "export interface PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem",
      "health: PlatformAgentRuntimeDynamicNodeQueueHealth",
      "PlatformAgentRuntimeDynamicNodeQueueItemLifecycle",
      "kind: \"owning_agent_run_job\"",
      "kind: \"active_runtime_dynamic_node_row\"",
      "ownerJobId: string",
      "storage: \"platform_agent_jobs_payload\"",
      "storage: \"platform_agent_runtime_dynamic_nodes\"",
      "terminalRows: \"not_available\" | \"terminal_evidence_row_storage\"",
      "terminalAuthority: \"owning_agent_run_job\""
    ]) {
      assert.ok(source.includes(token), `runtime dynamic node queue contract must keep storage-transition token: ${token}`);
    }
  });
});
