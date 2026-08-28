import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { it } from "node:test";
import type {
  MarketplaceFunctionPackage,
  MarketplaceInstallation
} from "#shared/marketplace";
import {
  aliasInputId,
  marketplaceFunctionPackageIssues,
  resolveMarketplaceFunctions
} from "./marketplace_function_package.js";

it("validates digest-bound Function packages and resolves install aliases", () => {
  const packaged = functionPackage("deduplication");
  assert.deepEqual(marketplaceFunctionPackageIssues(packaged), []);
  const first = resolveMarketplaceFunctions([packaged], [], {
    [aliasInputId("weatherFunction", "custom", "region")]: "emea",
    [aliasInputId("weatherFunction", "source", "weather")]: "ri.source.target.weather"
  });
  assert.deepEqual(first, [{
    packagedFunctionId: "weatherFunction",
    installedFunctionId: first[0]!.installedFunctionId,
    version: "0.1.0",
    apiName: "weatherFunction",
    versionMode: "deduplication",
    artifactSha256: packaged.artifact.metadata.sha256,
    customAliases: { region: "emea" },
    sourceAliases: { weather: "ri.source.target.weather" }
  }]);
  assert.match(first[0]!.installedFunctionId, /^ri\.cedgeco\.main\.logic-function\.[a-f0-9-]{36}$/);
});

it("increments deduplicated versions while preserving installed identity and API name", () => {
  const packaged = functionPackage("deduplication");
  const prior: MarketplaceInstallation = {
    installationId: "install-1",
    productId: "weather-product",
    productName: "Weather",
    version: "1.0.0",
    projectId: "project-a",
    projectName: "Project A",
    status: "installed",
    installedAt: "2026-07-27T00:00:00.000Z",
    installedBy: "installer",
    inputValues: {},
    generatedDraftIds: [],
    functionResolutions: [{
      packagedFunctionId: "weatherFunction",
      installedFunctionId: "ri.cedgeco.main.logic-function.5ddf92a2-e3c7-467e-a503-b80b7b834588",
      version: "1.1.0",
      apiName: "weatherFunction2",
      versionMode: "deduplication",
      artifactSha256: packaged.artifact.metadata.sha256,
      customAliases: {},
      sourceAliases: {}
    }]
  };
  const [resolution] = resolveMarketplaceFunctions([packaged], [prior], {});
  assert.equal(resolution?.installedFunctionId, prior.functionResolutions![0]!.installedFunctionId);
  assert.equal(resolution?.apiName, "weatherFunction2");
  assert.equal(resolution?.version, "1.2.0");
});

it("rejects tampered Function artifact bytes", () => {
  const packaged = functionPackage("stable");
  packaged.artifact.contentBase64 = Buffer.from("tampered").toString("base64");
  assert.match(marketplaceFunctionPackageIssues(packaged).join(" "), /do not match the packaged digest/);
});

function functionPackage(versionMode: "deduplication" | "stable"): MarketplaceFunctionPackage {
  const bytes = Buffer.from("immutable-function-artifact");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return {
    versionMode,
    includeSourceCode: false,
    definition: {
      id: "weatherFunction",
      apiName: "weatherFunction",
      version: "2.3.0",
      status: "published",
      source: {
        kind: "code_repository",
        repositoryId: "repo-weather",
        artifact: {
          buildId: "build-weather",
          artifactSha256: sha256,
          entrypoint: "main.js",
          functionName: "default"
        }
      }
    } as unknown as MarketplaceFunctionPackage["definition"],
    artifact: {
      metadata: {
        formatVersion: 1,
        artifactRef: "local://artifact",
        sha256,
        sourceDigest: "a".repeat(64),
        sizeBytes: bytes.length,
        mediaType: "application/vnd.foundry.code-build.v1+json+gzip",
        files: 1,
        compiledFiles: 1,
        entrypoints: ["main.js"],
        languages: ["javascript"],
        publishedAt: "2026-07-28T00:00:00.000Z"
      },
      contentBase64: bytes.toString("base64")
    },
    aliases: {
      formatVersion: 1,
      custom: [{ key: "region", value: "apac" }],
      models: [],
      sources: [{ key: "weather", rid: "ri.source.main.weather" }]
    }
  };
}
