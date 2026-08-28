import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { foundryConfigDraftChangesObjectSecurity } from "./foundry_config_object_security_references.js";

describe("Foundry Config Action security ownership detection", () => {
  it("treats read/write access constraints as an object-security change", () => {
    assert.equal(foundryConfigDraftChangesObjectSecurity({
      kind: "action_type",
      payload: {
        id: "action:arrival:confirm",
        authorization: {
          allowedGroups: ["operators"],
          accessConstraints: {
            enabled: true,
            version: "read-write-v1",
            read: {
              classification: { mode: "all", markingIds: ["INTERNAL"] },
              mandatoryMarkingIds: [],
              organizationIds: ["sg-maritime"]
            },
            write: {
              classification: { mode: "all", markingIds: ["INTERNAL"] },
              mandatoryMarkingIds: ["AUDITED"] ,
              organizationIds: ["sg-maritime"]
            }
          }
        }
      }
    }), true);
  });

  it("does not escalate an ordinary group-only Action edit", () => {
    assert.equal(foundryConfigDraftChangesObjectSecurity({
      kind: "action_type",
      payload: {
        id: "action:arrival:confirm",
        authorization: { allowedGroups: ["operators"] }
      }
    }), false);
  });

  it("keeps retired marking fields security-sensitive until they are removed", () => {
    assert.equal(foundryConfigDraftChangesObjectSecurity({
      kind: "action_type",
      payload: {
        id: "action:arrival:confirm",
        authorization: { requiredActorMarkings: ["legacy"] }
      }
    }), true);
  });
});
