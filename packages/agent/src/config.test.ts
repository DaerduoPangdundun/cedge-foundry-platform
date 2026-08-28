import assert from "node:assert/strict";
import test from "node:test";
import { loadAgentConfig } from "./config.js";

test("agent package defaults remain unbound until runtime model resolution", () => {
  const config = loadAgentConfig().provider;

  assert.equal(config.name, "unconfigured");
  assert.equal(config.model, "");
  assert.equal(config.apiBase, "");
  assert.equal(config.apiKey, "");
});
