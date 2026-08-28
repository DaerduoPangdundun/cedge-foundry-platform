import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { RUNTIME_NOTEPAD_RESOURCE_TYPE as notepadResourceType } from "./notepad.js";
import { RUNTIME_NOTEPAD_RESOURCE_TYPE as projectResourceType } from "./projects.js";

describe("Notepad project resource boundary", () => {
  it("shares the lightweight resource identity without coupling Projects to the document protocol", async () => {
    const projectContract = await readFile(new URL("./projects.ts", import.meta.url), "utf8");

    assert.equal(projectResourceType, "runtime-notepad");
    assert.equal(notepadResourceType, projectResourceType);
    assert.match(projectContract, /from "\.\/notepad_resource\.js"/u);
    assert.doesNotMatch(projectContract, /from "\.\/notepad\.js"/u);
  });
});
