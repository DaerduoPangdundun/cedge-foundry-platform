import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAuthSessionResponse } from "#shared/identity";
import { simulationWorkerProcessHttpFailure, verifySimulationWorkerMachineIdentity } from "./http_simulation_worker_process_client.js";

describe("HTTP Simulation Worker machine identity preflight", () => {
  it("accepts the sessionless API-key response emitted for a least-privilege service account", () => {
    const identity = verifySimulationWorkerMachineIdentity(session({
      id: "service-worker",
      source: "api_key",
      permissions: ["simulation.worker-runtime.execute"]
    }));
    assert.deepEqual(identity, { principalId: "service-worker" });
  });

  it("rejects cookie identities and API-key principals with inherited excess permissions", () => {
    assert.throws(() => verifySimulationWorkerMachineIdentity(session({
      id: "human-user",
      source: "verified_session",
      permissions: ["simulation.worker-runtime.execute"]
    })), /API-key authenticated machine identity/);
    assert.throws(() => verifySimulationWorkerMachineIdentity(session({
      id: "overprivileged-service",
      source: "api_key",
      permissions: ["simulation.worker-runtime.execute", "platform.admin"]
    })), /permissions must be exactly/);
  });

  it("classifies authorization and duplicate-worker lease conflicts as non-retryable", () => {
    assert.equal(simulationWorkerProcessHttpFailure(403, { error: "permission denied" }).failureKind, "authorization");
    assert.equal(simulationWorkerProcessHttpFailure(409, {
      error: "simulation worker registration lease does not match"
    }).failureKind, "identity_conflict");
    assert.equal(simulationWorkerProcessHttpFailure(503, { error: "temporarily unavailable" }).failureKind, "retryable");
  });
});

function session(principal: PlatformAuthSessionResponse["principal"]): PlatformAuthSessionResponse {
  return {
    ok: true,
    authenticated: true,
    principal,
    auth: {
      ok: true,
      kind: "platform_auth_status",
      generatedAt: "2026-07-23T02:00:00.000Z",
      mode: "local",
      initialized: true,
      productionReady: true,
      localLoginEnabled: true,
      registrationEnabled: false,
      passwordPolicy: { minLength: 12, requireUppercase: false, requireLowercase: false, requireNumber: false, requireSymbol: false },
      session: { cookieName: "platform_session", ttlSeconds: 3600, secure: false, sameSite: "lax" },
      apiKeys: { enabled: true, managed: true, active: 1, acceptedRequestHeaders: ["authorization"], credentialSources: ["api_key"] },
      users: { total: 1, active: 1, disabled: 0 },
      groups: { total: 0, active: 0, disabled: 0 },
      realms: { total: 1, active: 1, disabled: 0 },
      identitySources: { total: 1, active: 1, disabled: 0 },
      serviceAccounts: { total: 1, active: 1, disabled: 0 }
    }
  } as unknown as PlatformAuthSessionResponse;
}
