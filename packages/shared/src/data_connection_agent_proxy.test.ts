import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isDataConnectionAgentProxyFrame } from "./data_connection_agent_proxy.js";

describe("Data Connection Agent proxy protocol", () => {
  it("accepts only declared frame kinds", () => {
    assert.equal(isDataConnectionAgentProxyFrame({
      kind: "data_connection_agent_proxy_ping",
      nonce: "nonce",
      generatedAt: "2026-07-14T00:00:00.000Z"
    }), true);
    assert.equal(isDataConnectionAgentProxyFrame({
      kind: "data_connection_agent_proxy_execute_connector",
      operation: "sync"
    }), false);
  });
});
