import assert from "node:assert/strict";
import test from "node:test";
import { resolveMarketplaceInstallationTarget } from "./marketplace_installation_target.js";

const actor = "user-marketplace-installer";
const projectId = "project-target";

test("resolves an authenticated Marketplace destination including folder, ontology, and markings", async () => {
  const result = await resolveMarketplaceInstallationTarget({
    target: {
      folderId: "folder-apps",
      ontologyId: `ri.ontology.main.ontology.${projectId}`,
      securityMarkingIds: ["INTERNAL", "INTERNAL"],
      installationSuffix: "PROD",
      ontologyInstallPrefix: "Prod",
      ontologyInstallPrefixMode: "display_and_api_name",
      preserveSourceOntologyApiNames: true
    }
  }, projectId, { organizationId: "organization-1", spaceId: "space-1" }, {
    projectAccess: {
      actor,
      actorMarkingIds: ["INTERNAL"],
      organizationId: "organization-1",
      spaceId: "space-1"
    },
    projectResources: {
      getResource: async () => ({
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-08-13T00:00:00.000Z",
        resource: {
          resourceId: "folder-apps",
          projectId,
          name: "Applications",
          kind: "folder",
          resourceType: "folder",
          status: "active",
          icon: "folder-close",
          createdAt: "2026-08-13T00:00:00.000Z",
          createdBy: actor,
          updatedAt: "2026-08-13T00:00:00.000Z",
          updatedBy: actor,
          tags: []
        }
      })
    }
  });

  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.target, {
    projectId,
    organizationId: "organization-1",
    spaceId: "space-1",
    folderId: "folder-apps",
    ontologyId: `ri.ontology.main.ontology.${projectId}`,
    securityMarkingIds: ["INTERNAL"],
    installationSuffix: "PROD",
    ontologyInstallPrefix: "Prod",
    ontologyInstallPrefixMode: "display_and_api_name",
    preserveSourceOntologyApiNames: true
  });
});

test("rejects unsafe installation suffixes and API-name prefixes", async () => {
  const result = await resolveMarketplaceInstallationTarget({
    target: {
      installationSuffix: "bad\nvalue",
      ontologyInstallPrefix: "9 invalid",
      ontologyInstallPrefixMode: "display_and_api_name"
    }
  }, projectId, {}, { projectAccess: { actor } });

  assert.deepEqual(result.issues.map((issue) => issue.code), [
    "installation_target_suffix_invalid",
    "ontology_install_prefix_invalid"
  ]);
});

test("keeps project locking for managed installations and strips it from Bootstrap snapshots", async () => {
  const request = { target: { lockProject: true } };
  const context = { projectAccess: { actor } };

  const production = await resolveMarketplaceInstallationTarget(
    request,
    projectId,
    {},
    context,
    "production"
  );
  const singleton = await resolveMarketplaceInstallationTarget(
    request,
    projectId,
    {},
    context,
    "singleton"
  );
  const bootstrap = await resolveMarketplaceInstallationTarget(
    request,
    projectId,
    {},
    context,
    "bootstrap"
  );

  assert.equal(production.target.lockProject, true);
  assert.equal(singleton.target.lockProject, true);
  assert.equal(bootstrap.target.lockProject, undefined);
});

test("fails closed for cross-project ontology, missing folder, and ungranted markings", async () => {
  const result = await resolveMarketplaceInstallationTarget({
    target: {
      folderId: "missing-folder",
      ontologyId: "ri.ontology.main.ontology.other-project",
      securityMarkingIds: ["SECRET"]
    }
  }, projectId, {}, {
    projectAccess: { actor, actorMarkingIds: ["INTERNAL"] },
    projectResources: {
      getResource: async () => { throw new Error("not found"); }
    }
  });

  assert.deepEqual(result.issues.map((issue) => issue.code), [
    "installation_target_ontology_invalid",
    "installation_target_security_marking_forbidden",
    "installation_target_folder_not_found"
  ]);
});
