import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { VERTEX_GRAPH_RESOURCE_TYPE as projectResourceType } from "./projects.js";
import { VERTEX_GRAPH_RESOURCE_TYPE as vertexResourceType } from "./vertex.js";

describe("Vertex project resource boundary", () => {
  it("shares the lightweight resource identity without coupling Projects to the graph protocol", async () => {
    const projectContract = await readFile(new URL("./projects.ts", import.meta.url), "utf8");

    assert.equal(projectResourceType, "runtime-vertex-graph");
    assert.equal(vertexResourceType, projectResourceType);
    assert.match(projectContract, /from "\.\/vertex_resource\.js"/u);
    assert.doesNotMatch(projectContract, /from "\.\/vertex\.js"/u);
  });
});
