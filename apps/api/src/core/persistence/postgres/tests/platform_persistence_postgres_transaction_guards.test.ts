import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const domainsDirectory = new URL("../domains/", import.meta.url);

test("governed PostgreSQL domain transactions install local lock and idle guards", () => {
  const domainFiles = readdirSync(domainsDirectory)
    .filter((filename) => filename.endsWith(".ts"))
    .sort();
  let governedTransactions = 0;
  for (const filename of domainFiles) {
    const source = readFileSync(new URL(`../domains/${filename}`, import.meta.url), "utf8");
    const transactionCount = source.match(/client\.query\("begin"\)/g)?.length ?? 0;
    if (!transactionCount) continue;
    governedTransactions += transactionCount;
    const guardedTransactionCount = source.match(
      /for \(const statement of writeBatchTransactionGuardStatements\(\)\)/g
    )?.length ?? 0;
    assert.equal(
      guardedTransactionCount,
      transactionCount,
      `${filename} must install write guards for every transaction`
    );
  }
  assert.ok(governedTransactions > 0, "at least one governed PostgreSQL domain transaction must be scanned");
});
