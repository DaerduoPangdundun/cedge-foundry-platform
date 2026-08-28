import assert from "node:assert/strict";
import test from "node:test";
import {
  marketplaceProjectAccess,
  requireMarketplaceInteractiveProjectAccess,
  requireMarketplaceProjectOperationAccess
} from "./marketplace_project_access.js";
import { marketplaceTestProjectAccess } from "./marketplace_project_access.test_support.js";

test("Marketplace preserves server-verified interactive project authority", () => {
  const access = marketplaceProjectAccess(
    {
      projectAccess: {
        actor: "member-one",
        actorGroups: ["cost-engineering"],
        organizationId: "org-one",
        spaceId: "space-one"
      }
    }
  );

  assert.equal(access.actor, "member-one");
  assert.deepEqual(access.actorGroups, ["cost-engineering"]);
  assert.equal(access.unrestricted, undefined);
});

test("Marketplace fails closed when no project authority is supplied", () => {
  assert.throws(
    () => marketplaceProjectAccess({}),
    /was not supplied by a trusted server boundary/
  );
});

test("Marketplace rejects an interactive authority without a verified actor", () => {
  assert.throws(
    () => marketplaceProjectAccess({ projectAccess: { actorGroups: ["cost-engineering"] } }),
    /requires a verified actor/
  );
});

test("Marketplace rejects an actor that does not match verified project authority", () => {
  assert.throws(
    () => requireMarketplaceInteractiveProjectAccess(
      "forged-user",
      { actor: "verified-user" },
      "uninstall retry"
    ),
    /actor does not match verified project access/
  );
});

test("Marketplace permits a registered operation identity to retain the original audit actor", () => {
  const access = marketplaceTestProjectAccess("resume an authorized Marketplace command");
  assert.equal(
    requireMarketplaceProjectOperationAccess(
      "original-installer",
      access,
      "installation recovery",
      "project-one"
    ),
    access
  );
});

test("Marketplace rejects a mismatched interactive operation actor", () => {
  assert.throws(
    () => requireMarketplaceProjectOperationAccess(
      "forged-installer",
      { actor: "verified-installer" },
      "install",
      "project-one"
    ),
    /actor does not match verified project access/
  );
});
