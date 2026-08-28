import assert from "node:assert/strict";
import { test } from "node:test";
import { PLATFORM_OBJECT_LINK_AGGREGATION_MAX_OBJECT_IDS } from "#shared/objects";
import { aggregatePostgresObjectLinks } from "../domains/platform_persistence_postgres_object_link_aggregation.js";
import { TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } from "../../../../platform/objects/platform_object_index_security_plan.js";

test("PostgreSQL object link aggregation rejects an oversized object id parameter", async () => {
  let connected = false;
  await assert.rejects(
    () => aggregatePostgresObjectLinks({
      pool: {
        connect: async () => {
          connected = true;
          throw new Error("query should not be reached");
        }
      } as never,
      namespace: "foundry-platform",
      tenant: { organizationId: "org-a", spaceId: "space-a" },
      request: {
        objectTypeId: "Source",
        objectIds: Array.from(
          { length: PLATFORM_OBJECT_LINK_AGGREGATION_MAX_OBJECT_IDS + 1 },
          (_, index) => `object-${index}`
        ),
        linkedObjectTypeId: "Target",
        linkTypeId: "relates-to",
        direction: "outgoing",
        sourceSecurity: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY,
        linkedSecurity: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY
      }
    }),
    /exceeds the 10000-object query budget/
  );
  assert.equal(connected, false);
});
