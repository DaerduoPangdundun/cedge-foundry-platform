import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertActionWritebackResponseContract,
  resolveActionWritebackResponseReferences
} from "./action_writeback_response.js";

describe("Action writeback response contract", () => {
  const schema = [
    { id: "ticketId", path: ["result", "ticketId"], type: "string" as const, required: true },
    { id: "revision", path: ["result", "revision"], type: "long" as const, required: true },
    { id: "acceptedAt", path: ["result", "acceptedAt"], type: "timestamp" as const, required: false }
  ];

  it("accepts a typed response and resolves declared nested values", () => {
    const response = { result: { ticketId: "INC-42", revision: 7 } };
    assert.doesNotThrow(() => assertActionWritebackResponseContract(response, schema));
    assert.equal(resolveActionWritebackResponseReferences({
      kind: "action_writeback_response",
      webhookEffectId: "erp-writeback",
      outputPath: ["result", "ticketId"]
    }, "erp-writeback", response), "INC-42");
  });

  it("rejects a missing required output before object edits", () => {
    assert.throws(
      () => assertActionWritebackResponseContract({ result: { revision: 7 } }, schema),
      /missing required output 'ticketId'/
    );
  });

  it("rejects a response value with the wrong declared type", () => {
    assert.throws(
      () => assertActionWritebackResponseContract({ result: { ticketId: "INC-42", revision: "7" } }, schema),
      /output 'revision'.*must be long/
    );
  });
});
