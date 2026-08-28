import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WriteProposalRecord } from "#shared/actions";
import type { PlatformGovernedWriteExecutor } from "../proposals/write_proposal_service.js";
import { createRoutedGovernedWriteExecutor } from "./routed_governed_write_executor.js";

describe("routed governed write executor", () => {
  it("routes readiness and dry-run by immutable executor binding", async () => {
    const calls: string[] = [];
    const executor = createRoutedGovernedWriteExecutor([
      stubExecutor("data_connection_writeback", calls),
      stubExecutor("logic_function", calls)
    ]);
    const proposal = stubProposal("logic_function");
    assert.deepEqual(executor.readiness?.(proposal).checks, ["logic_function"]);
    const dryRun = await executor.dryRun(proposal);
    assert.equal(dryRun.executorName, "logic_function");
    assert.deepEqual(calls, ["logic_function:readiness", "logic_function:dryRun"]);
  });

  it("fails closed for unregistered and duplicate executor identities", async () => {
    assert.throws(
      () => createRoutedGovernedWriteExecutor([
        stubExecutor("logic_function", []),
        stubExecutor("logic_function", [])
      ]),
      /routes must be unique/
    );
    const executor = createRoutedGovernedWriteExecutor([]);
    const dryRun = await executor.dryRun(stubProposal("missing"));
    assert.equal(dryRun.ok, false);
    assert.match(dryRun.blockers.join(" "), /No governed write executor is registered for 'missing'/);
  });
});

function stubExecutor(name: string, calls: string[]): PlatformGovernedWriteExecutor {
  return {
    name,
    readiness: () => {
      calls.push(`${name}:readiness`);
      return { checks: [name] };
    },
    dryRun: async (proposal) => {
      calls.push(`${name}:dryRun`);
      return {
        ok: true,
        checkedAt: "2026-07-28T00:00:00.000Z",
        executorName: name,
        operation: proposal.operation,
        blockers: [],
        warnings: [],
        realWriteEnabled: false,
        mutationSubmitted: false
      };
    }
  };
}

function stubProposal(executorName: string): WriteProposalRecord {
  return {
    proposalId: "proposal-1",
    createdAt: "2026-07-28T00:00:00.000Z",
    status: "approved",
    mode: "write_proposed",
    riskLevel: "medium",
    title: "",
    question: "",
    operation: "unknown",
    executorBinding: {
      name: executorName,
      supported: true,
      notes: []
    },
    target: "",
    rationale: "",
    evidencePreview: [],
    actions: [],
    approvalRequired: true,
    blockedReason: ""
  };
}
