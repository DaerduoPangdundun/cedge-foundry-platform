import assert from "node:assert/strict";
import { it } from "node:test";
import type { CodeBuildResourceImports } from "#shared/code";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import { resolveCodeBuildSourceImports } from "./code_build_source_imports.js";

it("resolves only ready exportable Code Repository sources", () => {
  const result = resolveCodeBuildSourceImports(resourceImports(), registry());
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.imports?.sources, [{
    rid: "ri.source.main.weather",
    sourceId: "weather",
    apiName: "weatherApi",
    endpoint: "https://weather.example.test",
    authMode: "api_key",
    secretNames: ["apiKey"],
    webhooks: [{ id: "weather-lookup", apiName: "GetForecast" }]
  }]);
});

it("fails closed when source export or certificate configuration is incomplete", () => {
  const value = registry();
  value.sources[0]!.codeImport!.certificateChainConfigured = false;
  const result = resolveCodeBuildSourceImports(resourceImports(), value);
  assert.equal(result.imports, undefined);
  assert.match(result.diagnostics[0]?.message ?? "", /certificate chain/);
});

function resourceImports(): CodeBuildResourceImports {
  return {
    formatVersion: 1,
    objectTypes: [],
    linkTypes: [],
    sources: [{ rid: "ri.source.main.weather" }],
    functions: [],
    valueTypes: [],
    functionInterfaces: []
  };
}

function registry(): DataConnectionRegistryResponse {
  return {
    sources: [{
      id: "weather",
      rid: "ri.source.main.weather",
      name: "Weather",
      kind: "public_dataset",
      status: "ready",
      runtime: "external_http",
      system: "rest",
      description: "Weather API",
      owner: "data",
      authMode: "api_key",
      endpoint: "https://weather.example.test",
      ontologyDataSources: [],
      capabilities: ["use_in_code"],
      syncIds: [],
      agentIds: [],
      webhookIds: ["weather-lookup"],
      health: { configured: true, diagnostics: [] },
      codeImport: {
        apiName: "weatherApi",
        allowImport: true,
        enableExports: true,
        certificateChainConfigured: true,
        secretNames: ["apiKey"]
      }
    }],
    webhooks: [{
      id: "weather-lookup",
      sourceId: "weather",
      name: "GetForecast",
      direction: "outbound",
      status: "ready",
      endpointPolicy: "allowlisted",
      execution: {
        dispatchMode: "live",
        method: "POST",
        url: "https://weather.example.test/forecast"
      },
      actionTypes: [],
      guardrails: [],
      description: "Forecast lookup"
    }]
  } as unknown as DataConnectionRegistryResponse;
}
