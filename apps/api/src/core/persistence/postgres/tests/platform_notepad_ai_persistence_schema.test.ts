import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const originalSchema = readConsolidatedBaselineModule("72_execution_kernel_logic_convergence.sql");
const retryConvergenceSchema = readFileSync(
  new URL("../../../../../schema/baseline/70_governed_write_outbox_and_notepad_retry_convergence.sql", import.meta.url),
  "utf8"
);
const schema = `${originalSchema}\n${retryConvergenceSchema}`;

const repositories = [
  "platform_persistence_postgres_notepad_ai_jobs.ts",
  "platform_persistence_postgres_notepad_ai_sessions.ts",
  "platform_persistence_postgres_notepad_ai_audit.ts"
].map((filename) => readFileSync(new URL(`../domains/${filename}`, import.meta.url), "utf8"));

test("Notepad AI owns queue, ordered conversation, and immutable audit tables", () => {
  for (const table of [
    "platform_notepad_ai_jobs",
    "platform_notepad_ai_sessions",
    "platform_notepad_ai_session_messages",
    "platform_notepad_ai_audit_records"
  ]) {
    assert.match(schema, new RegExp(`create table if not exists ${table}\\b`));
    assert.match(schema, new RegExp(`alter table ${table} force row level security`));
    assert.match(schema, new RegExp(`create policy ${table}_tenant_isolation`));
  }
  assert.match(schema, /for values|platform_notepad_ai_jobs_claim_idx|status in \('queued', 'running'\)/);
  assert.match(schema, /add column max_attempts integer/);
  assert.match(schema, /alter column max_attempts set default 3/);
  assert.match(schema, /alter column max_attempts set not null/);
  assert.match(schema, /add column next_attempt_at timestamptz/);
  assert.match(schema, /foreign key \(organization_id, space_id, namespace, session_id\)/);
  assert.match(schema, /primary key \(organization_id, space_id, namespace, session_id, sequence\)/);
});

test("Notepad AI migration verifies rows before removing its generic records", () => {
  assert.match(schema, /without a governed project/);
  assert.match(schema, /Notepad AI convergence left % unmatched legacy rows/);
  assert.match(schema, /delete from platform_records/);
  assert.match(schema, /notepad-ai-job/);
  assert.match(schema, /notepad-ai-session-message/);
  assert.match(schema, /notepad-ai-application-preparation/);
});

test("PostgreSQL Notepad AI repositories no longer route through generic records", () => {
  for (const repository of repositories) {
    assert.doesNotMatch(repository, /platform_records/);
    assert.doesNotMatch(repository, /getPostgresRecord|listPostgresRecords|upsertPostgresRecord/);
    const transactionCount = repository.match(/client\.query\("begin"\)/g)?.length ?? 0;
    const guardedTransactionCount = repository.match(
      /for \(const statement of writeBatchTransactionGuardStatements\(\)\)/g
    )?.length ?? 0;
    assert.equal(guardedTransactionCount, transactionCount, "every Notepad AI transaction must install write guards");
  }
  assert.match(repositories[0] ?? "", /for update skip locked/);
  assert.match(repositories[0] ?? "", /attempt < max_attempts/);
  assert.match(repositories[0] ?? "", /next_attempt_at is null or next_attempt_at <= \$4::timestamptz/);
  assert.match(repositories[0] ?? "", /and lease_until > \$8::timestamptz/);
  assert.match(repositories[1] ?? "", /platform_notepad_ai_session_messages/);
  assert.match(repositories[2] ?? "", /platform_notepad_ai_audit_records/);
  assert.match(repositories[2] ?? "", /serializedPostgresJsonbValue/);
  assert.doesNotMatch(repositories[2] ?? "", /JSON\.stringify\((record|payload|event\.payload)\)/);
});

test("Notepad AI proposal audit and durable job success commit atomically", () => {
  const jobs = repositories[0] ?? "";
  const completion = jobs.match(
    /async completeJobWithProposal\([\s\S]*?\n  async requestCancellation/
  )?.[0] ?? "";

  assert.match(completion, /and updated_at = \$17::timestamptz and lease_token = \$18/);
  assert.match(completion, /and lease_until > \$13::timestamptz/);
  assert.match(completion, /insertPostgresNotepadAiProposalAudit/);
  assert.match(completion, /notepad-ai\.job-succeeded/);
  assert.match(completion, /client\.query\("rollback"\)/);
  assert.ok(
    completion.indexOf("insertPostgresNotepadAiProposalAudit") < completion.lastIndexOf('client.query("commit")'),
    "proposal audit must be inserted before the job completion transaction commits"
  );
});
