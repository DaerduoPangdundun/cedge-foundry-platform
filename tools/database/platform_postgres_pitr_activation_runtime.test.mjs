import assert from "node:assert/strict";
import test from "node:test";

import { createPitrActivationRuntime } from "./platform_postgres_pitr_activation_runtime.mjs";

const config = { stanza: "foundry-platform" };
const options = { sourceContainer: "foundry-platform-postgres", timeoutMs: 60_000, readyTimeoutMs: 30_000 };
const verifiedImageId = `sha256:${"a".repeat(64)}`;
const healthyContainer = {
  State: { Running: true, Health: { Status: "healthy" }, StartedAt: "2026-08-10T00:00:00.000Z" },
  Config: { Image: "postgis/postgis:18-3.6-alpine", Env: ["POSTGRES_USER=foundry_platform", "POSTGRES_DB=foundry_platform"] },
  Image: `sha256:${"b".repeat(64)}`,
  Mounts: [{ Type: "volume", Name: "foundry_platform_postgres_data", Destination: "/var/lib/postgresql" }]
};

function executor(calls, container = healthyContainer) {
  return async (step) => {
    calls.push(step);
    const outputs = {
      "activation-source-inspect": JSON.stringify([container]),
      "activation-source-inspect-settings": "180004|off||replica|1234567890123456789\n",
      "activation-source-inspect-inventory": "1000000|360\n",
      "activation-postgres-health": JSON.stringify([{ State: { Running: true, Health: { Status: "healthy" } } }])
    };
    return { exitCode: 0, timedOut: false, stdout: outputs[step.id] ?? "", stderr: "" };
  };
}

test("PITR activation runtime recreates only PostgreSQL and preserves explicit continuity probes", async () => {
  const calls = [];
  const runtime = createPitrActivationRuntime({ root: process.cwd(), config, options, environment: {}, verifiedImageId }, { runCommand: executor(calls) });
  const state = await runtime.inspectPostgres();
  assert.equal(state.dataVolume, "foundry_platform_postgres_data");
  assert.equal(state.systemId, "1234567890123456789");
  assert.equal(state.applicationTables, 360);
  assert.equal(state.pitrActive, false);
  await runtime.validateComposeOverlay();
  await runtime.recreatePostgres();
  assert.equal(await runtime.waitHealthy(), true);
  await runtime.initializeArchive(state.user);

  const compose = calls.find((step) => step.id === "activation-compose-config");
  assert.deepEqual(compose.args.slice(0, 5), ["compose", "-f", "compose.yaml", "-f", "compose.postgres-pitr.yaml"]);
  const recreate = calls.find((step) => step.id === "activation-postgres-recreate");
  assert.ok(recreate.args.includes("--no-deps"));
  assert.ok(recreate.args.includes("--force-recreate"));
  assert.equal(recreate.args.at(-1), "postgres");
  assert.equal(calls.some((step) => step.args?.includes("volume") && step.args?.includes("rm")), false);
  assert.deepEqual(calls.filter((step) => step.id?.startsWith("activation-")).map((step) => step.id).slice(-4), [
    "activation-stanza-create", "activation-archive-precheck", "activation-wal-switch", "activation-archive-postcheck"
  ]);
  for (const id of ["activation-stanza-create", "activation-archive-precheck", "activation-archive-postcheck"]) {
    assert.equal(calls.find((step) => step.id === id).args.includes("--repo=1"), false);
  }
});

test("PITR activation runtime rejects an ambiguous source data-volume identity", async () => {
  const calls = [];
  const ambiguous = { ...healthyContainer, Mounts: [
    ...healthyContainer.Mounts,
    { Type: "volume", Name: "other", Destination: "/var/lib/postgresql" }
  ] };
  const runtime = createPitrActivationRuntime({ root: process.cwd(), config, options, environment: {}, verifiedImageId }, { runCommand: executor(calls, ambiguous) });
  await assert.rejects(runtime.inspectPostgres(), /data volume identity is unavailable/);
  assert.equal(calls.some((step) => step.id === "activation-postgres-recreate"), false);
});
