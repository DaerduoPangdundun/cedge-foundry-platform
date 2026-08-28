import assert from "node:assert/strict";
import { it } from "node:test";
import type { CodeFile } from "#shared/code";
import { extractCodeBuildAliases } from "./code_build_aliases.js";

it("extracts immutable custom, model, and imported source aliases", () => {
  const result = extractCodeBuildAliases([file(JSON.stringify({
    version: 1,
    custom: [{ key: "region", value: "apac", presets: ["apac", "emea"] }],
    models: [{ key: "chatModel", rid: "ri.model.main.chat" }],
    sources: [{ key: "weather", rid: "ri.source.main.weather" }]
  }))], {
    formatVersion: 1,
    objectTypes: [],
    linkTypes: [],
    sources: [{ rid: "ri.source.main.weather" }],
    functions: [],
    valueTypes: [],
    functionInterfaces: []
  });
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.aliases?.custom[0]?.value, "apac");
  assert.equal(result.aliases?.models[0]?.rid, "ri.model.main.chat");
  assert.equal(result.aliases?.sources[0]?.rid, "ri.source.main.weather");
});

it("fails closed for duplicate keys and unimported source aliases", () => {
  const result = extractCodeBuildAliases([file(JSON.stringify({
    version: 1,
    custom: [{ key: "shared", value: "x" }],
    models: [{ key: "shared", rid: "ri.model.main.chat" }],
    sources: [{ key: "weather", rid: "ri.source.main.weather" }]
  }))]);
  assert.equal(result.aliases, undefined);
  assert.match(result.diagnostics.map((item) => item.message).join("\n"), /unique within the repository/);
  assert.match(result.diagnostics.map((item) => item.message).join("\n"), /imported in resources.json/);
});

function file(content: string): CodeFile {
  return {
    repoId: "aliases",
    path: "aliases.json",
    language: "json",
    content,
    size: Buffer.byteLength(content),
    modifiedAt: "2026-07-28T00:00:00.000Z"
  };
}
