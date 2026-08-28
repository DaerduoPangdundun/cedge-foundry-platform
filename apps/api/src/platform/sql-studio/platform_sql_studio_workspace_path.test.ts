import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sqlStudioCanonicalResourcePath } from "./platform_sql_studio_workspace.js";

describe("SQL Studio workspace resource paths", () => {
  it("uses one leading slash when a project has no portfolio", () => {
    assert.equal(
      sqlStudioCanonicalResourcePath("/" + "" + "/新加坡航运"),
      "/新加坡航运"
    );
  });

  it("normalizes persisted duplicate separators without changing URI resources", () => {
    assert.equal(
      sqlStudioCanonicalResourcePath(
        "//新加坡航运//analytics_tables//daily_arrivals"
      ),
      "/新加坡航运/analytics_tables/daily_arrivals"
    );
    assert.equal(
      sqlStudioCanonicalResourcePath("sql-studio://cte/recent_arrivals"),
      "sql-studio://cte/recent_arrivals"
    );
  });
});
