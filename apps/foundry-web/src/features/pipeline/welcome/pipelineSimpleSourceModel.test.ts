import { describe, expect, it } from "vitest";
import type { DataConnectionSourceType } from "#shared/data-connection";
import {
  pipelineSimpleSourceCredentialValues,
  pipelineSimpleSourceRequest,
  pipelineSimpleSourceTypeIsConfigurable
} from "./pipelineSimpleSourceModel";

it("only exposes source types with a wizard and executable runtime contract", () => {
  const sourceType: DataConnectionSourceType = {
    id: "source-type",
    name: "Source type",
    family: "test",
    status: "beta",
    description: "",
    icon: "database",
    capabilities: [],
    workerSupport: ["foundry_worker"],
    setupRequirements: [],
    configuration: {
      version: "2",
      connectionModes: ["direct"],
      defaultConnectionMode: "direct",
      fields: [],
      credentialModes: []
    },
    creationAvailability: "wizard",
    runtimeAvailability: "executable"
  };

  expect(pipelineSimpleSourceTypeIsConfigurable(sourceType)).toBe(true);
  expect(pipelineSimpleSourceTypeIsConfigurable({
    ...sourceType,
    runtimeAvailability: "configuration_only"
  })).toBe(false);
  expect(pipelineSimpleSourceTypeIsConfigurable({
    ...sourceType,
    creationAvailability: "preconfigured"
  })).toBe(false);
});

describe("Pipeline simple source model", () => {
  it("keeps secret credential values outside the source configuration request", () => {
    const request = pipelineSimpleSourceRequest({
      configuration: { endpoint: " https://windchill.example.test " },
      connectionMode: "direct",
      credentialMode: "basic",
      locationPath: "/Projects/Maritime",
      name: " Maritime Windchill ",
      sourceId: "source-generated",
      sourceType: sourceType()
    });
    const credentials = pipelineSimpleSourceCredentialValues({
      username: " operator ",
      password: " governed-secret "
    });

    expect(request).toMatchObject({
      sourceId: "source-generated",
      sourceTypeId: "windchill-wrs",
      name: "Maritime Windchill",
      configuration: { endpoint: "https://windchill.example.test" }
    });
    expect(request.configuration).not.toHaveProperty("username");
    expect(request.configuration).not.toHaveProperty("password");
    expect(credentials).toEqual({
      username: "operator",
      password: "governed-secret"
    });
  });
});

function sourceType(): DataConnectionSourceType {
  return {
    id: "windchill-wrs",
    name: "Windchill",
    family: "plm",
    status: "generally_available",
    description: "Windchill WRS",
    icon: "database",
    capabilities: ["batch_sync"],
    workerSupport: ["foundry_worker"],
    egressSupport: ["direct_egress"],
    setupRequirements: [],
    configuration: {
      version: "1",
      connectionModes: ["direct"],
      defaultConnectionMode: "direct",
      fields: [{
        key: "endpoint",
        label: "Endpoint",
        type: "string",
        required: true
      }],
      credentialModes: [{
        id: "basic",
        label: "Basic",
        fields: [
          { key: "username", label: "Username", type: "secret", required: true },
          { key: "password", label: "Password", type: "secret", required: true }
        ]
      }]
    }
  };
}
