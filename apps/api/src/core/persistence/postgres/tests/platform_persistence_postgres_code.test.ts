import assert from "node:assert/strict";
import test from "node:test";
import {
  PostgresPlatformCodePersistence,
  upsertPostgresCodeFile
} from "../domains/platform_persistence_postgres_code.js";

const TEST_TENANT = {
  organizationId: "platform",
  spaceId: "platform-default"
} as const;

test("upsertPostgresCodeFile stores normalized search text beside payload", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    }
  };

  await upsertPostgresCodeFile(client as never, {
    ...TEST_TENANT,
    kind: "code.file.upsert",
    namespace: "foundry",
    createdAt: "2026-06-20T00:00:00.000Z",
    updatedAt: "2026-06-20T00:00:00.000Z",
    file: {
      repoId: "runtime-config",
      path: "transforms/manual.sql",
      language: "sql",
      content: "SELECT CustomerId FROM Orders;",
      size: 30,
      modifiedAt: "2026-06-20T00:00:00.000Z"
    }
  });

  const upsert = queries.find((query) => query.sql.includes("insert into platform_code_files"));
  assert.match(upsert?.sql ?? "", /search_text, payload/);
  assert.match(String(upsert?.params?.at(-2) ?? ""), /transforms\/manual\.sql sql select customerid from orders/);
});

test("PostgresPlatformCodePersistence lists file metadata without loading payload content", async () => {
  const { persistence, queries } = fakeCodePersistence();

  const files = await persistence.listFileMetadata("foundry", "runtime-config", {
    ...TEST_TENANT,
    pathPrefix: "transforms/",
    limit: 25
  });

  assert.equal(files[0]?.path, "transforms/manual.sql");
  const query = queries.find((item) => item.sql.includes("from platform_code_files") && item.sql.includes("path like"));
  assert.ok(query, "metadata query should run against platform_code_files");
  assert.doesNotMatch(query.sql, /\bpayload\b/);
  assert.match(query.sql, /deleted = false/);
  assert.match(query.sql, /path like \$5 escape/);
  assert.match(query.sql, /order by path asc/);
  assert.match(query.sql, /limit \$6/);
  assert.deepEqual(query.params, ["platform", "platform-default", "foundry", "runtime-config", "transforms/%", 25]);
});

test("PostgresPlatformCodePersistence filters file metadata by extension without loading payload content", async () => {
  const { persistence, queries } = fakeCodePersistence();

  const files = await persistence.listFileMetadata("foundry", "runtime-config", {
    ...TEST_TENANT,
    extensions: [".py", ".json"],
    limit: 25
  });

  assert.equal(files[0]?.path, "transforms/manual.sql");
  const query = queries.find((item) => item.sql.includes("from platform_code_files") && item.sql.includes("lower(path) like $5"));
  assert.ok(query, "extension metadata query should run against platform_code_files");
  assert.doesNotMatch(query.sql, /\bpayload\b/);
  assert.match(query.sql, /deleted = false/);
  assert.match(query.sql, /lower\(path\) like \$5 escape/);
  assert.match(query.sql, /lower\(path\) like \$6 escape/);
  assert.match(query.sql, /limit \$7/);
  assert.deepEqual(query.params, ["platform", "platform-default", "foundry", "runtime-config", "%.py", "%.json", 25]);
});

test("PostgresPlatformCodePersistence caps file metadata pages at the persistence boundary", async () => {
  const { persistence, queries } = fakeCodePersistence();

  await persistence.listFileMetadata("foundry", "runtime-config", {
    ...TEST_TENANT,
    limit: 100000
  });

  const query = queries.find((item) => item.sql.includes("from platform_code_files") && item.sql.includes("limit $5"));
  assert.ok(query, "metadata query should run against platform_code_files");
  assert.doesNotMatch(query.sql, /\bpayload\b/);
  assert.match(query.sql, /limit \$5/);
  assert.deepEqual(query.params, ["platform", "platform-default", "foundry", "runtime-config", 5000]);
});

test("PostgresPlatformCodePersistence searches file metadata through search_text candidates", async () => {
  const { persistence, queries } = fakeCodePersistence();

  const files = await persistence.searchFileMetadata("foundry", "runtime-config", "Manual_SQL", 5, TEST_TENANT);

  assert.equal(files[0]?.path, "transforms/manual.sql");
  const query = queries.find((item) => item.sql.includes("with matched_files as materialized"));
  assert.ok(query, "search query should materialize search_text candidates");
  assert.doesNotMatch(query.sql, /\bpayload\b/);
  assert.match(query.sql, /search_text <> ''/);
  assert.match(query.sql, /search_text like \$5 escape/);
  assert.match(query.sql, /deleted = false/);
  assert.deepEqual(query.params, ["platform", "platform-default", "foundry", "runtime-config", "%manual\\_sql%", 5]);
});

test("PostgresPlatformCodePersistence pages repositories with a keyset cursor", async () => {
  const { persistence, queries } = fakeCodePersistence();

  await persistence.listRepositories("foundry", 1000, {
    ...TEST_TENANT,
    projectId: "project-one",
    cursor: { name: "Repo 0500", repoId: "repo-0500" }
  });

  const query = queries.find((item) => item.sql.includes("from platform_code_repositories"));
  assert.ok(query, "repository list query should run against platform_code_repositories");
  assert.match(query.sql, /project_id = \$4/);
  assert.match(query.sql, /status <> 'archived'/);
  assert.match(query.sql, /\(name > \$5 or \(name = \$5 and repo_id > \$6\)\)/);
  assert.match(query.sql, /order by name asc, repo_id asc/);
  assert.match(query.sql, /limit \$7/);
  assert.deepEqual(query.params, [
    "platform",
    "platform-default",
    "foundry",
    "project-one",
    "Repo 0500",
    "repo-0500",
    500
  ]);
});

function fakeCodePersistence() {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("from platform_code_files")) {
        return {
          rows: [{
            repo_id: "runtime-config",
            path: "transforms/manual.sql",
            language: "sql",
            size_bytes: 30,
            modified_at: "2026-06-20T00:00:00.000Z",
            deleted: false,
            deleted_at: null,
            deleted_by: null,
            updated_by: "admin"
          }],
          rowCount: 1
        };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const pool = {
    connect: async () => client
  };
  return {
    persistence: new PostgresPlatformCodePersistence(pool as never, async () => undefined),
    queries
  };
}
