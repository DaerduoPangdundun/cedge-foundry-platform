import { describe, expect, it } from "vitest";
import { officialRuntimeCapabilities } from "./FunctionRuntimeCapabilitiesPanel";

describe("Function language capability matrix", () => {
  it("matches the official cross-language differences", () => {
    expect(officialRuntimeCapabilities("aip_logic")).toMatchObject({
      functionsOnModels: true,
      externalApiCalls: false,
      deployedExecution: false
    });
    expect(officialRuntimeCapabilities("typescript_v1")).toMatchObject({
      webhooks: true,
      ontologyInterfaces: false,
      deployedExecution: false
    });
    expect(officialRuntimeCapabilities("typescript_v2")).toMatchObject({
      ontologyInterfaces: true,
      externalApiCalls: true,
      deployedExecution: true
    });
    expect(officialRuntimeCapabilities("python")).toMatchObject({
      pipelineBuilder: true,
      ontologyInterfaces: false,
      deployedExecution: true
    });
    expect(officialRuntimeCapabilities("ontology_sql")).toMatchObject({
      ontologyObjects: true,
      ontologyEdits: false,
      workshop: true,
      semanticSearch: false,
      serverlessExecution: false,
      marketplace: false
    });
  });
});
