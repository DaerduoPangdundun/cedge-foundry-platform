import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  createSqlStudioService,
  fakePersistence
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio managed Iceberg versions", () => {
  it("commits immutable snapshots and reads numeric, tag, branch, and timestamp references", async () => {
    let clock = Date.parse("2026-07-30T10:00:00.000Z");
    const persistence = fakePersistence();
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-version-test" },
      persistence,
      now: () => {
        clock += 1_000;
        return clock;
      }
    });

    await service.execute({
      sql: "CREATE TABLE versioned_readiness (id LONG, status STRING)"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "ALTER TABLE versioned_readiness CREATE TAG empty_table AS OF VERSION 1"
    }, { projectId: "project-one" });
    const inserted = await service.execute({
      sql: "INSERT INTO versioned_readiness VALUES (1, 'ready'), (2, 'review')"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "ALTER TABLE versioned_readiness CREATE BRANCH before_clearance"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "UPDATE versioned_readiness SET status = 'cleared' WHERE id = 2"
    }, { projectId: "project-one" });

    const versionOne = await service.execute({
      sql: "SELECT * FROM versioned_readiness VERSION AS OF 1"
    }, { projectId: "project-one" });
    const versionTwo = await service.execute({
      sql: "SELECT * FROM versioned_readiness VERSION AS OF 2 ORDER BY id"
    }, { projectId: "project-one" });
    const tag = await service.execute({
      sql: "SELECT * FROM versioned_readiness VERSION AS OF 'empty_table'"
    }, { projectId: "project-one" });
    const branch = await service.execute({
      sql: "SELECT * FROM versioned_readiness VERSION AS OF 'before_clearance' ORDER BY id"
    }, { projectId: "project-one" });
    const officialBranch = await service.execute({
      sql: "SELECT * FROM `before_clearance`.`versioned_readiness` ORDER BY id"
    }, { projectId: "project-one" });
    const versionedTablePath = (await service.workspace({ projectId: "project-one" })).folders
      .flatMap((folder) => folder.tables)
      .find((candidate) => candidate.id === "versioned_readiness")!.path;
    const officialTagByPath = await service.execute({
      sql: `SELECT * FROM \`empty_table\`.\`${versionedTablePath}\``
    }, { projectId: "project-one" });
    const officialSuffixBranch = await service.execute({
      sql: `SELECT * FROM \`${versionedTablePath}\`.branch_before_clearance ORDER BY id`
    }, { projectId: "project-one" });
    const timestamp = await service.execute({
      sql: `SELECT * FROM versioned_readiness TIMESTAMP AS OF '${inserted.execution.completedAt}' ORDER BY id`
    }, { projectId: "project-one" });

    assert.deepEqual(versionOne.execution.result.rows, []);
    assert.deepEqual(tag.execution.result.rows, []);
    assert.notEqual(tag.execution.result.id, branch.execution.result.id);
    assert.deepEqual(versionTwo.execution.result.rows, [
      { id: 1, status: "ready" },
      { id: 2, status: "review" }
    ]);
    assert.deepEqual(branch.execution.result.rows, versionTwo.execution.result.rows);
    assert.deepEqual(officialBranch.execution.result.rows, versionTwo.execution.result.rows);
    assert.deepEqual(officialTagByPath.execution.result.rows, []);
    assert.deepEqual(officialSuffixBranch.execution.result.rows, versionTwo.execution.result.rows);
    assert.deepEqual(timestamp.execution.result.rows, versionTwo.execution.result.rows);

    const workspace = await service.workspace({ projectId: "project-one" });
    const table = workspace.folders
      .find((folder) => folder.id === "analytics_tables")
      ?.tables.find((candidate) => candidate.id === "versioned_readiness");
    assert.deepEqual(table?.snapshotSummary, {
      currentVersion: 3,
      snapshotCount: 3,
      committedAt: table?.snapshotSummary?.committedAt,
      references: [
        {
          name: "before_clearance",
          type: "branch",
          snapshotVersion: 2,
          createdAt: table?.snapshotSummary?.references[0]?.createdAt
        },
        {
          name: "empty_table",
          type: "tag",
          snapshotVersion: 1,
          createdAt: table?.snapshotSummary?.references[1]?.createdAt
        }
      ]
    });

    const reloaded = createSqlStudioService({
      storage: { namespace: "sql-studio-version-test" },
      persistence,
      now: () => {
        clock += 1_000;
        return clock;
      }
    });
    const reloadedBranch = await reloaded.execute({
      sql: "SELECT status FROM versioned_readiness VERSION AS OF 'before_clearance' ORDER BY id"
    }, { projectId: "project-one" });
    assert.deepEqual(reloadedBranch.execution.result.rows, [
      { status: "ready" },
      { status: "review" }
    ]);
    const reloadedOfficialBranch = await reloaded.execute({
      sql: "SELECT status FROM `before_clearance`.`versioned_readiness` ORDER BY id"
    }, { projectId: "project-one" });
    assert.deepEqual(reloadedOfficialBranch.execution.result.rows, reloadedBranch.execution.result.rows);
  });

  it("reads reference-qualified relations in joins and rejects unknown references", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-qualified-reference-test" },
      persistence: fakePersistence()
    });
    await service.execute({
      sql: "CREATE TABLE reference_left (id LONG, label STRING)"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "CREATE TABLE reference_right (id LONG, state STRING)"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "INSERT INTO reference_left VALUES (1, 'alpha')"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "INSERT INTO reference_right VALUES (1, 'before')"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "ALTER TABLE reference_left CREATE BRANCH audit"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "ALTER TABLE reference_right CREATE BRANCH audit"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "UPDATE reference_right SET state = 'after' WHERE id = 1"
    }, { projectId: "project-one" });

    const joined = await service.execute({
      sql: "SELECT l.label, r.state FROM `audit`.`reference_left` l JOIN `audit`.`reference_right` r ON l.id = r.id"
    }, { projectId: "project-one" });
    assert.deepEqual(joined.execution.result.rows, [{ label: "alpha", state: "before" }]);

    await assert.rejects(
      () => service.execute({
        sql: "SELECT * FROM `missing`.`reference_left`"
      }, { projectId: "project-one" }),
      (error: unknown) => {
        const queryError = error as { details?: Record<string, unknown> };
        assert.equal(
          queryError.details?.code,
          SQL_STUDIO_QUERY_ERROR_CODES.invalidVersionReference
        );
        return true;
      }
    );
  });

  it("drops references fail-closed and does not discard the underlying snapshots", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-version-drop-test" },
      persistence: fakePersistence()
    });
    await service.execute({
      sql: "CREATE TABLE version_drop_target (id LONG)"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "ALTER TABLE version_drop_target CREATE TAG baseline"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "ALTER TABLE version_drop_target DROP TAG baseline"
    }, { projectId: "project-one" });

    await assert.rejects(
      () => service.execute({
        sql: "SELECT * FROM version_drop_target VERSION AS OF 'baseline'"
      }, { projectId: "project-one" }),
      (error: unknown) => {
        const queryError = error as { details?: Record<string, unknown> };
        assert.equal(
          queryError.details?.code,
          SQL_STUDIO_QUERY_ERROR_CODES.invalidVersionReference
        );
        return true;
      }
    );

    const version = await service.execute({
      sql: "SELECT * FROM version_drop_target VERSION AS OF 1"
    }, { projectId: "project-one" });
    assert.deepEqual(version.execution.result.rows, []);
  });

  it("matches official idempotent, replace, and retention reference semantics", async () => {
    let clock = Date.parse("2026-07-30T11:00:00.000Z");
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-version-lifecycle-test" },
      persistence: fakePersistence(),
      now: () => {
        clock += 1_000;
        return clock;
      }
    });
    await service.execute({
      sql: "CREATE TABLE retained_target (id LONG)"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "ALTER TABLE retained_target CREATE TAG IF NOT EXISTS release AS OF VERSION 1 RETAIN 7 DAYS"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "INSERT INTO retained_target VALUES (1)"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "ALTER TABLE retained_target CREATE TAG IF NOT EXISTS release AS OF VERSION 2 RETAIN 99 DAYS"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "ALTER TABLE retained_target CREATE OR REPLACE TAG release AS OF VERSION 2 RETAIN 14 DAYS"
    }, { projectId: "project-one" });
    await service.execute({
      sql: "ALTER TABLE retained_target CREATE BRANCH IF NOT EXISTS audit AS OF VERSION 2 RETAIN 30 DAYS WITH SNAPSHOT RETENTION 5 SNAPSHOTS 10 DAYS"
    }, { projectId: "project-one" });

    const workspace = await service.workspace({ projectId: "project-one" });
    const table = workspace.folders
      .find((folder) => folder.id === "analytics_tables")
      ?.tables.find((candidate) => candidate.id === "retained_target");
    assert.deepEqual(table?.snapshotSummary?.references.map((reference) => ({
      name: reference.name,
      type: reference.type,
      snapshotVersion: reference.snapshotVersion,
      maxReferenceAgeDays: reference.maxReferenceAgeDays,
      minSnapshotsToKeep: reference.minSnapshotsToKeep,
      maxSnapshotAgeDays: reference.maxSnapshotAgeDays,
      hasUpdatedAt: Boolean(reference.updatedAt)
    })), [
      {
        name: "audit",
        type: "branch",
        snapshotVersion: 2,
        maxReferenceAgeDays: 30,
        minSnapshotsToKeep: 5,
        maxSnapshotAgeDays: 10,
        hasUpdatedAt: false
      },
      {
        name: "release",
        type: "tag",
        snapshotVersion: 2,
        maxReferenceAgeDays: 14,
        minSnapshotsToKeep: undefined,
        maxSnapshotAgeDays: undefined,
        hasUpdatedAt: true
      }
    ]);
    assert.deepEqual(
      workspace.history.slice(0, 4).map((item) => item.label),
      ["Branch created", "Tag replaced", "Tag unchanged", "Rows inserted"]
    );

    await service.execute({
      sql: "ALTER TABLE retained_target REPLACE TAG release AS OF VERSION 1 RETAIN 21 DAYS"
    }, { projectId: "project-one" });
    const replaced = await service.execute({
      sql: "SELECT * FROM retained_target VERSION AS OF 'release'"
    }, { projectId: "project-one" });
    assert.deepEqual(replaced.execution.result.rows, []);

    await service.execute({
      sql: "ALTER TABLE retained_target DROP TAG IF EXISTS release"
    }, { projectId: "project-one" });
    const idempotentDrop = await service.execute({
      sql: "ALTER TABLE retained_target DROP TAG IF EXISTS release"
    }, { projectId: "project-one" });
    assert.equal(idempotentDrop.execution.result.snapshotSummary?.references.length, 1);

    await assert.rejects(
      () => service.execute({
        sql: "ALTER TABLE retained_target REPLACE TAG missing AS OF VERSION 1"
      }, { projectId: "project-one" }),
      /does not exist/u
    );
    await assert.rejects(
      () => service.execute({
        sql: "ALTER TABLE retained_target CREATE TAG invalid WITH SNAPSHOT RETENTION 2 SNAPSHOTS"
      }, { projectId: "project-one" }),
      /only valid for branches/u
    );
  });

  it("retains branch ancestors beyond the default bounded snapshot window", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-version-retention-window-test" },
      persistence: fakePersistence()
    });
    await service.execute({
      sql: "CREATE TABLE retention_window_target (id LONG)"
    }, { projectId: "project-one" });
    for (let version = 2; version <= 5; version += 1) {
      await service.execute({
        sql: `ALTER TABLE retention_window_target SET TBLPROPERTIES ('cycle'='${version}')`
      }, { projectId: "project-one" });
    }
    await service.execute({
      sql: "ALTER TABLE retention_window_target CREATE BRANCH audit AS OF VERSION 5 WITH SNAPSHOT RETENTION 5 SNAPSHOTS"
    }, { projectId: "project-one" });
    for (let version = 6; version <= 106; version += 1) {
      await service.execute({
        sql: `ALTER TABLE retention_window_target SET TBLPROPERTIES ('cycle'='${version}')`
      }, { projectId: "project-one" });
    }

    const retained = await service.execute({
      sql: "SELECT * FROM retention_window_target VERSION AS OF 1"
    }, { projectId: "project-one" });
    assert.deepEqual(retained.execution.result.rows, []);
    await assert.rejects(
      () => service.execute({
        sql: "SELECT * FROM retention_window_target VERSION AS OF 6"
      }, { projectId: "project-one" }),
      /does not exist/u
    );
  });
});
