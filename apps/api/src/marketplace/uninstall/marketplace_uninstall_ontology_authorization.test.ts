import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  MarketplaceUninstallJob,
  MarketplaceUninstallRequest,
  MarketplaceUninstallResource
} from "#shared/marketplace";
import {
  marketplaceUninstallRequiresOntologyEdit,
  requireMarketplaceUninstallOntologyAuthorization,
  requireRecordedMarketplaceUninstallOntologyAuthorization
} from "./marketplace_uninstall_ontology_authorization.js";

describe("marketplace uninstall ontology authorization", () => {
  it("does not require ontology capability for non-ontology resources", () => {
    const resources = [resource("workshop_module", "module-one")];
    assert.equal(marketplaceUninstallRequiresOntologyEdit(resources), false);
    assert.equal(
      requireMarketplaceUninstallOntologyAuthorization("member", resources, undefined, timestamp),
      undefined
    );
  });

  it("requires ontology edit from the same verified actor", () => {
    const resources = [resource("ontology_object_type", "Asset")];
    const complete = authorization("member", true);
    assert.deepEqual(
      requireMarketplaceUninstallOntologyAuthorization("member", resources, complete, timestamp),
      { principalId: "member", source: "verified_session", authorizedAt: timestamp }
    );
    assert.throws(
      () => requireMarketplaceUninstallOntologyAuthorization(
        "member",
        resources,
        authorization("other-member", true),
        timestamp
      ),
      errorWithStatus(403)
    );
    assert.throws(
      () => requireMarketplaceUninstallOntologyAuthorization(
        "member",
        resources,
        authorization("member", false),
        timestamp
      ),
      errorWithStatus(403)
    );
  });

  it("fails closed for legacy or mismatched persisted authorization evidence", () => {
    const job = uninstallJob();
    const request = uninstallRequest();
    assert.doesNotThrow(() =>
      requireRecordedMarketplaceUninstallOntologyAuthorization(job, request)
    );
    assert.throws(
      () => requireRecordedMarketplaceUninstallOntologyAuthorization(
        { ...job, ontologyEditAuthorization: undefined },
        request
      ),
      errorWithStatus(403)
    );
    assert.throws(
      () => requireRecordedMarketplaceUninstallOntologyAuthorization(job, {
        ...request,
        resources: [resource("ontology_object_type", "InjectedObject")]
      }),
      errorWithStatus(403)
    );
  });
});

const timestamp = "2026-08-11T00:00:00.000Z";
const evidence = {
  principalId: "member",
  source: "verified_session" as const,
  authorizedAt: timestamp
};

function authorization(principalId: string, edit: boolean) {
  return {
    principalId,
    source: "verified_session" as const,
    capabilities: { edit, review: false, publish: false }
  };
}

function resource(
  kind: MarketplaceUninstallResource["kind"],
  resourceId: string
): MarketplaceUninstallResource {
  return { kind, resourceId, resourceName: resourceId, status: "pending" };
}

function uninstallJob(): MarketplaceUninstallJob {
  return {
    uninstallId: "uninstall-one",
    installationId: "installation-one",
    projectId: "project-one",
    status: "awaiting_authorization",
    authorizationDraftId: "draft-one",
    cleanupDraftIds: [],
    resources: [resource("ontology_object_type", "Asset")],
    requestedAt: timestamp,
    requestedBy: "member",
    ontologyEditAuthorization: evidence,
    updatedAt: timestamp
  };
}

function uninstallRequest(): MarketplaceUninstallRequest {
  return {
    uninstallId: "uninstall-one",
    installationId: "installation-one",
    productId: "product-one",
    productName: "Product One",
    version: "1.0.0",
    projectId: "project-one",
    generatedDraftIds: [],
    resources: [resource("ontology_object_type", "Asset")],
    reason: "test",
    requestedAt: timestamp,
    requestedBy: "member",
    ontologyEditAuthorization: evidence,
    status: "requested"
  };
}

function errorWithStatus(status: number): (error: unknown) => boolean {
  return (error: unknown) => {
    assert.equal((error as { status?: number }).status, status);
    return true;
  };
}
