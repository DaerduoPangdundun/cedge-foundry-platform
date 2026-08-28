import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import {
  DATA_PIPELINE_RESOURCE_TYPE,
  MACHINERY_RESOURCE_TYPE,
  MODEL_RESOURCE_TYPE,
  MODEL_STUDIO_RESOURCE_TYPE,
  MODEL_TRAINING_JOB_RESOURCE_TYPE
} from "./projects.js";

describe("Project resource identity boundary", () => {
  it("keeps resource identity independent from feature protocols", async () => {
    const projectContract = await readFile(new URL("./projects.ts", import.meta.url), "utf8");

    assert.equal(DATA_PIPELINE_RESOURCE_TYPE, "data-pipeline");
    assert.equal(MACHINERY_RESOURCE_TYPE, "runtime-machinery");
    assert.equal(MODEL_STUDIO_RESOURCE_TYPE, "model-studio");
    assert.equal(MODEL_RESOURCE_TYPE, "model");
    assert.equal(MODEL_TRAINING_JOB_RESOURCE_TYPE, "model-training-job");
    assert.match(projectContract, /from "\.\/pipeline_resource\.js"/u);
    assert.match(projectContract, /from "\.\/machinery_resource\.js"/u);
    assert.match(projectContract, /from "\.\/model_resource\.js"/u);
    assert.doesNotMatch(projectContract, /from "\.\/(?:pipeline|machinery|models)\.js"/u);
  });
});
