import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio managed table mutations", () => {
  it("updates matching rows with typed expressions and persists the result", async () => {
    const persistence = fakePersistence();
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-update-test" },
      persistence
    });
    await seedReadinessTable(service);

    const updated = await service.execute({
      sql: `
        UPDATE readiness_status
        SET status = 'ready', score = score + 5
        WHERE id = 2
      `
    }, { projectId: "project-one" });

    assert.equal(updated.execution.rowLimit, 1);
    assert.equal(updated.execution.savedTable?.updatedVia, "SQL Studio UPDATE");
    assert.deepEqual(updated.execution.result.rows, [
      { id: 1, status: "ready", score: 98.5 },
      { id: 2, status: "ready", score: 77 },
      { id: 3, status: "blocked", score: 41 }
    ]);

    const reloaded = createSqlStudioService({
      storage: { namespace: "sql-studio-update-test" },
      persistence
    });
    const queried = await reloaded.execute({
      sql: "SELECT id, status, score FROM readiness_status ORDER BY id"
    }, { projectId: "project-one" });
    assert.deepEqual(queried.execution.result.rows, updated.execution.result.rows);
    const workspace = await reloaded.workspace({ projectId: "project-one" });
    assert.equal(workspace.history[1]?.label, "Rows updated");
  });

  it("evaluates multiple SET assignments from the original row", async () => {
    const service = mutationService("sql-studio-update-simultaneous-test");
    await seedReadinessTable(service);

    const updated = await service.execute({
      sql: "UPDATE readiness_status SET id = id + 10, score = id + 0.5 WHERE id = 1"
    }, { projectId: "project-one" });

    assert.deepEqual(updated.execution.result.rows[0], {
      id: 11,
      status: "ready",
      score: 1.5
    });
  });

  it("deletes only rows matching the required WHERE condition", async () => {
    const service = mutationService("sql-studio-delete-test");
    await seedReadinessTable(service);

    const deleted = await service.execute({
      sql: "DELETE FROM readiness_status WHERE status = 'blocked' OR score < 50"
    }, { projectId: "project-one" });

    assert.equal(deleted.execution.rowLimit, 1);
    assert.equal(deleted.execution.savedTable?.updatedVia, "SQL Studio DELETE");
    assert.deepEqual(deleted.execution.result.rows, [
      { id: 1, status: "ready", score: 98.5 },
      { id: 2, status: "review", score: 72 }
    ]);
    const workspace = await service.workspace({ projectId: "project-one" });
    assert.equal(workspace.history[0]?.label, "Rows deleted");
  });

  it("fails closed for mirror targets and unsafe or incompatible mutations", async () => {
    const service = mutationService("sql-studio-mutation-guard-test");
    await seedReadinessTable(service);
    const cases: Array<[string, string]> = [
      [
        "UPDATE service_visits SET status = 'changed' WHERE business_id = 1",
        SQL_STUDIO_QUERY_ERROR_CODES.writeTargetReadOnly
      ],
      [
        "DELETE FROM service_visits WHERE business_id = 1",
        SQL_STUDIO_QUERY_ERROR_CODES.writeTargetReadOnly
      ],
      [
        "DELETE FROM readiness_status",
        SQL_STUDIO_QUERY_ERROR_CODES.unsupportedStatement
      ],
      [
        "UPDATE readiness_status SET missing = 1 WHERE id = 1",
        SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
      ],
      [
        "UPDATE readiness_status SET id = 'not-an-id' WHERE id = 1",
        SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
      ],
      [
        "UPDATE readiness_status SET status = 'one', status = 'two' WHERE id = 1",
        SQL_STUDIO_QUERY_ERROR_CODES.writeSchemaMismatch
      ]
    ];

    for (const [sql, code] of cases) {
      await assert.rejects(
        () => service.execute({ sql }, { projectId: "project-one" }),
        (error: unknown) => {
          const queryError = error as { details?: Record<string, unknown> };
          assert.equal(queryError.details?.code, code);
          return true;
        }
      );
    }
  });
});

type MutationService = ReturnType<typeof createSqlStudioService>;

function mutationService(namespace: string): MutationService {
  return createSqlStudioService({
    storage: { namespace },
    persistence: fakePersistence()
  });
}

async function seedReadinessTable(service: MutationService): Promise<void> {
  await service.execute({
    sql: "CREATE TABLE readiness_status (id LONG, status STRING, score DOUBLE)"
  }, { projectId: "project-one" });
  await service.execute({
    sql: `
      INSERT INTO readiness_status VALUES
        (1, 'ready', 98.5),
        (2, 'review', 72),
        (3, 'blocked', 41)
    `
  }, { projectId: "project-one" });
}
