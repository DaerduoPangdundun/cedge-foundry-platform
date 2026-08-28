import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { agentRecord } from "../connectors/service.test_support.js";
import { createInMemoryConnectorAgentRegistry } from "../agents/connector_agent_registry.js";
import { createPersistentConnectorAgentRegistryStore } from "./connector_agent_registry_store.js";

const TEST_TENANT = { organizationId: "org-test", spaceId: "space-test" } as const;

describe("persistent connector agent registry store", () => {
  it("returns bounded connector-agent pages with an explicit cursor", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createPersistentConnectorAgentRegistryStore({
      storage: { namespace: "connector-agent-registry-pages" },
      persistence
    });

    for (let index = 0; index < 620; index += 1) {
      const agentId = `agent-${String(index).padStart(3, "0")}`;
      await store.upsert(agentRecord({ agentId }), TEST_TENANT);
    }

    const first = await store.listPage({ ...TEST_TENANT, limit: 200 });
    const second = await store.listPage({ ...TEST_TENANT, limit: 200, cursor: first.nextCursor });

    assert.equal(first.agents.length, 200);
    assert.equal(first.agents.at(0)?.agentId, "agent-000");
    assert.deepEqual(first.nextCursor, { agentId: "agent-199" });
    assert.equal(second.agents.at(0)?.agentId, "agent-200");
  });

  it("finds one dispatchable connector agent without listing registry pages", async () => {
    const persistence = createMemoryPlatformPersistence();
    const connectorAgents = persistence.connectorAgents;
    assert.ok(connectorAgents);
    connectorAgents.listConnectorAgentsPage = async () => {
      throw new Error("dispatch selection must not list connector-agent pages");
    };
    const store = createPersistentConnectorAgentRegistryStore({
      storage: { namespace: "connector-agent-registry-dispatch" },
      persistence
    });
    await store.upsert(agentRecord({
      agentId: "dispatch-agent",
      connectorIds: ["test.connector"],
      dispatchEgress: {
        kind: "data_connection_connector_agent_dispatch_egress",
        decision: "allowed",
        rule: "allowlisted_host",
        evaluatedAt: "2026-06-13T00:00:00.000Z",
        endpoint: "http://agent.example:62100",
        protocol: "http",
        hostname: "agent.example",
        diagnostics: []
      }
    }), TEST_TENANT);

    const selected = await store.findDispatchable(
      "test.connector",
      "2026-06-13T00:00:00.000Z",
      TEST_TENANT
    );
    assert.equal(selected?.agentId, "dispatch-agent");
  });

  it("passes tenant scope through exact, list, and upsert persistence operations", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createPersistentConnectorAgentRegistryStore({
      storage: { namespace: "connector-agent-registry-tenants" },
      persistence
    });
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };

    await store.upsert(agentRecord({ agentId: "shared-agent", displayName: "Tenant A" }), tenantA);
    await store.upsert(agentRecord({ agentId: "shared-agent", displayName: "Tenant B" }), tenantB);

    assert.equal((await store.get("shared-agent", tenantA))?.displayName, "Tenant A");
    assert.equal((await store.get("shared-agent", tenantB))?.displayName, "Tenant B");
    assert.deepEqual((await store.listPage(tenantA)).agents.map((agent) => agent.displayName), ["Tenant A"]);
    assert.deepEqual((await store.listPage(tenantB)).agents.map((agent) => agent.displayName), ["Tenant B"]);
  });

});
