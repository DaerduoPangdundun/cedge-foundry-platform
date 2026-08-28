import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  acceptanceConfigStatus,
  acceptanceUsage,
  parseAcceptanceArgs
} from "./aip_logic_ontology_acceptance_cli.mjs";

describe("AIP Logic/Ontology acceptance CLI", () => {
  it("parses bounded execution options and rejects unknown flags", () => {
    assert.deepEqual(parseAcceptanceArgs([
      "--execute",
      "--project-id", "project-one",
      "--direction", "outgoing"
    ]), {
      execute: true,
      help: false,
      checkConfig: false,
      projectId: "project-one",
      direction: "outgoing"
    });
    assert.throws(() => parseAcceptanceArgs(["--unknown"]), /unknown argument/);
    assert.throws(() => parseAcceptanceArgs(["--direction", "sideways"]), /incoming or outgoing/);
  });

  it("reports only missing variable names and never credential values", () => {
    const environment = {
      PLATFORM_AIP_LOGIC_ACCEPTANCE_USER_A_USERNAME: "user-a",
      PLATFORM_AIP_LOGIC_ACCEPTANCE_USER_A_PASSWORD: "secret-a"
    };
    const status = acceptanceConfigStatus(environment, parseAcceptanceArgs(["--execute"]));
    assert.equal(status.ok, false);
    assert.equal(status.missing.includes("PLATFORM_AIP_LOGIC_ACCEPTANCE_USER_A_USERNAME"), false);
    assert.equal(JSON.stringify(status).includes("secret-a"), false);
    assert.equal(status.missing.includes("PLATFORM_AIP_LOGIC_ACCEPTANCE_FUNCTION_ID"), true);
  });

  it("publishes credential-free help", () => {
    const usage = acceptanceUsage();
    assert.match(usage, /--check-config/);
    assert.match(usage, /without requiring credentials/);
    assert.doesNotMatch(usage, /PASSWORD=/);
  });
});
