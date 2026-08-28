import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { platformDataConnectionSourceTypes } from "./source_type_catalog.js";
import { sourceTypeConfiguration } from "./source_type_configuration.js";
import { PLATFORM_DATA_CONNECTION_SOURCE_TYPE_DEFINITIONS } from "./source_type_definitions.js";

describe("data connection source type catalog", () => {
  it("keeps priority source types first without mutating display order", () => {
    const sourceTypes = platformDataConnectionSourceTypes();

    assert.deepEqual(sourceTypes.slice(0, 8).map((sourceType) => sourceType.id), [
      "abfs-gen2",
      "postgresql",
      "redis",
      "codebeamer-rest",
      "windchill-wrs",
      "oceans-x-weather",
      "oceans-x-vessel",
      "rest-api"
    ]);
    assert.deepEqual(sourceTypes.slice(0, 8).map((sourceType) => sourceType.displayOrder), [
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined
    ]);
  });

  it("returns cloned mutable arrays without mutating source type definitions", () => {
    const [firstSourceType] = platformDataConnectionSourceTypes();
    firstSourceType.capabilities.push("mutated");
    firstSourceType.semanticCapabilities?.push("mutated.semantic");
    firstSourceType.workerSupport.push("local_runtime");
    firstSourceType.egressSupport?.push("agent_proxy");
    firstSourceType.setupRequirements.push("mutated");

    const [nextSourceType] = platformDataConnectionSourceTypes();
    const definition = PLATFORM_DATA_CONNECTION_SOURCE_TYPE_DEFINITIONS.find(
      (sourceType) => sourceType.id === firstSourceType.id
    );

    assert.equal(nextSourceType.capabilities.includes("mutated"), false);
    assert.equal(nextSourceType.semanticCapabilities?.includes("mutated.semantic") ?? false, false);
    assert.equal(nextSourceType.workerSupport.includes("local_runtime"), false);
    assert.equal(nextSourceType.egressSupport?.filter((mode) => mode === "agent_proxy").length, 1);
    assert.equal(nextSourceType.setupRequirements.includes("mutated"), false);
    assert.equal(definition?.capabilities.includes("mutated"), false);
  });

  it("publishes branded education connector icons and provider-neutral mail capabilities", () => {
    const sourceTypes = platformDataConnectionSourceTypes();
    const expectedIcons = new Map([
      ["openapply-public-api", "/assets/data-connection/openapply.svg"],
      ["microsoft-graph-education", "/assets/data-connection/microsoft.svg"],
      ["gmail-personal", "/assets/data-connection/gmail.svg"],
      ["school-knowledge-documents", "/assets/data-connection/school-documents.svg"],
      ["kafka", "/assets/data-connection/kafka.svg"]
    ]);
    for (const [sourceTypeId, iconUrl] of expectedIcons) {
      assert.equal(sourceTypes.find((sourceType) => sourceType.id === sourceTypeId)?.iconUrl, iconUrl);
    }
    assert.equal(sourceTypes.find((sourceType) => sourceType.id === "gmail-personal")?.semanticCapabilities?.includes("mail.read"), true);
    assert.equal(sourceTypes.find((sourceType) => sourceType.id === "microsoft-graph-education")?.semanticCapabilities?.includes("mail.read"), true);
  });

  it("publishes a configuration contract for every creatable source type", () => {
    const sourceTypes = platformDataConnectionSourceTypes().filter((sourceType) => sourceType.status !== "planned");
    assert.equal(sourceTypes.length > 0, true);
    for (const sourceType of sourceTypes) {
      assert.ok(sourceType.configuration, `${sourceType.id} configuration contract`);
      assert.equal(sourceType.configuration.fields.every((field) => Boolean(field.key && field.label)), true);
      assert.equal(sourceType.configuration.credentialModes.length > 0, true);
      assert.equal(sourceType.configuration.connectionModes.includes(sourceType.configuration.defaultConnectionMode), true);
    }
  });

  it("publishes required setup fields and worker-backed connection modes", () => {
    const sourceTypes = platformDataConnectionSourceTypes();
    const postgresql = sourceTypes.find((sourceType) => sourceType.id === "postgresql");
    const abfs = sourceTypes.find((sourceType) => sourceType.id === "abfs-gen2");
    const localRuntime = sourceTypeConfiguration({
      id: "ptc-creo",
      name: "PTC Creo",
      family: "CAD",
      status: "experimental",
      description: "Creo",
      icon: "cube",
      capabilities: [],
      workerSupport: ["local_runtime"],
      setupRequirements: []
    });

    assert.deepEqual(postgresql?.configuration?.connectionModes, ["direct", "agent"]);
    assert.deepEqual(postgresql?.workerSupport, ["foundry_worker"]);
    assert.deepEqual(postgresql?.egressSupport, ["direct_egress", "agent_proxy"]);
    const windchill = sourceTypes.find((sourceType) => sourceType.id === "windchill-wrs");
    assert.deepEqual(windchill?.workerSupport, ["foundry_worker"]);
    assert.deepEqual(windchill?.egressSupport, ["direct_egress", "agent_proxy"]);
    assert.equal(postgresql?.configuration?.fields.find((field) => field.key === "endpoint")?.required, true);
    assert.equal(postgresql?.configuration?.fields.find((field) => field.key === "database")?.required, true);
    assert.equal(postgresql?.configuration?.credentialModes[0]?.fields.every((field) => field.required), true);
    assert.deepEqual(localRuntime.connectionModes, ["agent"]);
    assert.equal(localRuntime.defaultConnectionMode, "agent");
    assert.deepEqual(abfs?.configuration?.connectionModes, ["direct", "agent"]);
    const oceansXVessel = sourceTypes.find((sourceType) => sourceType.id === "oceans-x-vessel");
    const oceansXWeather = sourceTypes.find((sourceType) => sourceType.id === "oceans-x-weather");
    assert.equal(oceansXVessel?.iconUrl, "/assets/data-connection/oceans-x-symbol.png");
    assert.equal(oceansXVessel?.configuration?.fields.find((field) => field.key === "endpoint")?.defaultValue, undefined);
    assert.equal(oceansXWeather?.configuration?.fields.find((field) => field.key === "endpoint")?.defaultValue, undefined);
    const oceansXVesselApiField = oceansXVessel?.configuration?.fields.find((field) => field.key === "apiRoot");
    assert.equal(oceansXVesselApiField?.defaultValue, "/api/v1/vessel/positions/1.0.0/snapshot");
    assert.ok(oceansXVesselApiField?.options?.includes("/api/v1/vessel/positions/1.0.0/snapshot"));
    assert.equal(oceansXVessel?.configuration?.fields.find((field) => field.key === "apiKeyHeader")?.defaultValue, "apikey");
    assert.deepEqual(oceansXVessel?.configuration?.credentialModes.map((mode) => mode.id), ["apiKey"]);
  });
});
