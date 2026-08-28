import { describe, expect, it } from "vitest";
import { proposalCanWithdraw } from "./GothamProposalDecisionWorkflow";

describe("Gotham Proposal withdrawal", () => {
  it("is available only to the verified requester while the Proposal remains draft", () => {
    expect(proposalCanWithdraw({ status: "draft" }, { status: "draft", canWithdraw: true })).toBe(true);
    expect(proposalCanWithdraw({ status: "draft" }, { status: "draft", canWithdraw: false })).toBe(false);
    expect(proposalCanWithdraw({ status: "approved" }, { status: "draft", canWithdraw: true })).toBe(false);
    expect(proposalCanWithdraw({ status: "draft" }, { status: "withdrawn", canWithdraw: false })).toBe(false);
  });
});
