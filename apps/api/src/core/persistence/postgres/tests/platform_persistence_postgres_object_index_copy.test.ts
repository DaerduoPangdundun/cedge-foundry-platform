import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { postgresCopyTextField } from "../domains/platform_persistence_postgres_object_index_copy.js";

describe("Object Index PostgreSQL COPY encoding", () => {
  it("escapes COPY text delimiters without changing JSON payload semantics", () => {
    assert.equal(postgresCopyTextField(null), "\\N");
    assert.equal(
      postgresCopyTextField("tab\tline\nreturn\rslash\\"),
      "tab\\tline\\nreturn\\rslash\\\\"
    );
    const payload = { name: "A\tB", path: "C:\\data", lines: "one\ntwo" };
    const encoded = postgresCopyTextField(JSON.stringify(payload));
    const decoded = encoded.replace(/\\([tnr\\])/g, (_match, escaped: string) => ({
      t: "\t",
      n: "\n",
      r: "\r",
      "\\": "\\"
    })[escaped] ?? escaped);
    assert.deepEqual(JSON.parse(decoded), payload);
  });
});
