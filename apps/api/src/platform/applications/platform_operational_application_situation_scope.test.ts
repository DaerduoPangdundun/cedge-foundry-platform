import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import type {
  PlatformOperationalApplicationSituationResponse,
  PlatformOperationalApplicationSituationScope
} from "#shared/applications";
import type {
  PlatformObjectLinkTraversalRequest,
  PlatformObjectSetAccessRequest
} from "#shared/objects";
import {
  OperationalApplicationSituationScopeError,
  parseOperationalApplicationSituationScope,
  parseOperationalApplicationSituationScopePreviewRequest,
  previewOperationalApplicationSituationScope
} from "./platform_operational_application_situation_scope.js";
import { traversePlatformObjectLinks } from "../objects/platform_object_query.js";

test("parses bounded domain-neutral membership-proven scope and rejects unsafe shapes", () => {
  const objectTypeId = `type-${randomUUID()}`;
  const objectId = `object-${randomUUID()}`;
  const objectSetId = `set-${randomUUID()}`;
  const membershipVersion = `membership-${randomUUID()}`;
  const parsed = parseOperationalApplicationSituationScope({
    schemaVersion: "platform.situation-scope/v2",
    anchors: [{
      objectTypeId,
      objectId,
      provenance: { kind: "saved_object_set_member", objectSetId, membershipVersion }
    }],
    expansion: {
      mode: "application_declared_relationships",
      maxDepth: 2,
      maxObjects: 20
    }
  });
  assert.equal(parsed.anchors[0]?.objectTypeId, objectTypeId);
  assert.throws(() => parseOperationalApplicationSituationScope({
    ...parsed,
    anchors: []
  }), OperationalApplicationSituationScopeError);
  assert.throws(() => parseOperationalApplicationSituationScope({
    ...parsed,
    anchors: Array.from({ length: 51 }, (_, index) => ({
      objectTypeId,
      objectId: `${objectId}-${index}`,
      provenance: { kind: "saved_object_set_member", objectSetId, membershipVersion }
    }))
  }), OperationalApplicationSituationScopeError);
  assert.throws(() => parseOperationalApplicationSituationScope({
    ...parsed,
    anchors: [parsed.anchors[0], parsed.anchors[0]]
  }), /duplicate/);
  assert.throws(() => parseOperationalApplicationSituationScope({
    ...parsed,
    expansion: { ...parsed.expansion, maxDepth: 1 }
  }), /maxDepth/);
  assert.throws(() => parseOperationalApplicationSituationScope({
    ...parsed,
    anchors: [{ ...parsed.anchors[0], objectId: "x".repeat(1_001) }]
  }), /no longer than 1000/);
  assert.throws(() => parseOperationalApplicationSituationScope({
    ...parsed,
    expansion: { ...parsed.expansion, maxObjects: 201 }
  }), /maxObjects/);
  assert.throws(() => parseOperationalApplicationSituationScope({
    ...parsed,
    expansion: { ...parsed.expansion, linkTypeIds: [randomUUID()] }
  }), /unsupported fields/);
  assert.throws(() => parseOperationalApplicationSituationScopePreviewRequest({
    scope: parsed,
    focus: { objectTypeId, objectId }
  }), /mutually exclusive/);

  const collisionSafe = parseOperationalApplicationSituationScope({
    ...parsed,
    anchors: [{
      ...parsed.anchors[0],
      objectTypeId: "alpha\0beta",
      objectId: "gamma"
    }, {
      ...parsed.anchors[0],
      objectTypeId: "alpha",
      objectId: "beta\0gamma"
    }]
  });
  assert.equal(collisionSafe.anchors.length, 2);
});

test("resolves randomized anchors and only published application relationships deterministically", async () => {
  const fixture = randomizedFixture();
  const scope = scopeFor(fixture, [fixture.anchor]);
  const first = await resolve(fixture, scope);
  const second = await resolve(fixture, scope);

  assert.equal(first.applicationId, fixture.applicationId);
  assert.equal(first.applicationVersion, 7);
  assert.equal(first.ontologyVersion, fixture.ontologyVersion);
  assert.equal(first.resolvedScope.coverage.state, "ready");
  assert.equal(first.resolvedScope.acceptedAnchors.length, 1);
  assert.equal(first.resolvedScope.objects.length, 2);
  const edge = first.resolvedScope.edges.find((candidate) => candidate.linkTypeId === fixture.linkTypeId);
  assert.ok(edge);
  assert.equal(edge.sourceObjectTypeId, fixture.anchor.objectTypeId);
  assert.equal(edge.targetObjectTypeId, fixture.targetTypeId);
  assert.equal(edge.minimumDepth, 1);
  assert.ok(edge.traversalDirections.includes("outgoing"));
  assert.ok(edge.paths.some((path) => path.depth === 1 && path.steps[0]?.direction === "outgoing"));
  assert.deepEqual(first.applicableActionTypeIds, []);
  assert.equal(first.resolvedScope.scopeHash, second.resolvedScope.scopeHash);
  assert.match(first.resolvedScope.scopeHash, /^[a-f0-9]{64}$/);
  assert.equal(first.resolvedScope.executionEvidenceDigest, second.resolvedScope.executionEvidenceDigest);
  assert.match(first.resolvedScope.executionEvidenceDigest, /^[a-f0-9]{64}$/);
});

test("execution evidence digest changes on property-only drift while identity scope remains stable", async () => {
  const fixture = randomizedFixture();
  const scope = scopeFor(fixture, [fixture.anchor]);
  const first = await resolve(fixture, scope);
  const anchorRecord = fixture.focused.sources
    .flatMap((source) => source.items)
    .find((item) => item.record.objectTypeId === fixture.anchor.objectTypeId)?.record;
  assert.ok(anchorRecord);
  anchorRecord.properties = { signal: `value-${randomUUID()}` };
  anchorRecord.updatedAt = new Date(Date.now() + 1_000).toISOString();
  const second = await resolve(fixture, scope);
  assert.equal(first.resolvedScope.scopeHash, second.resolvedScope.scopeHash);
  assert.notEqual(first.resolvedScope.executionEvidenceDigest, second.resolvedScope.executionEvidenceDigest);
});

test("canonical scope hash is independent of anchor request ordering", async () => {
  const fixture = randomizedFixture();
  const rejectedAnchor = {
    ...fixture.anchor,
    objectTypeId: `type-${randomUUID()}`,
    objectId: `object-${randomUUID()}`
  };
  const forward = await resolve(fixture, scopeFor(fixture, [fixture.anchor, rejectedAnchor]));
  const reverse = await resolve(fixture, scopeFor(fixture, [rejectedAnchor, fixture.anchor]));
  assert.equal(forward.resolvedScope.scopeHash, reverse.resolvedScope.scopeHash);
  assert.equal(forward.resolvedScope.executionEvidenceDigest, reverse.resolvedScope.executionEvidenceDigest);
});

test("fails closed for undeclared types, undeclared sets, and membership drift", async () => {
  const fixture = randomizedFixture();
  const undeclaredType = {
    ...fixture.anchor,
    objectTypeId: `type-${randomUUID()}`
  };
  const undeclaredSet = {
    ...fixture.anchor,
    provenance: {
      ...fixture.anchor.provenance,
      objectSetId: `set-${randomUUID()}`
    }
  };
  const drifted = {
    ...fixture.anchor,
    provenance: {
      ...fixture.anchor.provenance,
      membershipVersion: `membership-${randomUUID()}`
    }
  };
  const result = await resolve(fixture, scopeFor(fixture, [undeclaredType, undeclaredSet, drifted]));
  assert.equal(result.resolvedScope.coverage.state, "blocked");
  assert.deepEqual(result.resolvedScope.rejectedAnchors.map((entry) => entry.reason).sort(), [
    "membership_drift",
    "object_set_not_declared",
    "object_type_not_declared"
  ]);
});

test("fails closed when project-scoped membership cannot be proven or changes during resolution", async () => {
  const missingFixture = randomizedFixture({ omitFocusedAnchor: true });
  const missing = await resolve(missingFixture, scopeFor(missingFixture, [missingFixture.anchor]));
  assert.equal(missing.resolvedScope.rejectedAnchors[0]?.reason, "membership_unproven");

  const driftFixture = randomizedFixture({ focusedMembershipVersion: `membership-${randomUUID()}` });
  const drift = await resolve(driftFixture, scopeFor(driftFixture, [driftFixture.anchor]));
  assert.equal(drift.resolvedScope.rejectedAnchors[0]?.reason, "membership_drift");
});

test("fails closed when the published application or Ontology version changes during resolution", async () => {
  const applicationFixture = randomizedFixture({ focusedApplicationVersion: 8 });
  const applicationDrift = await resolve(applicationFixture, scopeFor(applicationFixture, [applicationFixture.anchor]));
  assert.equal(applicationDrift.resolvedScope.rejectedAnchors[0]?.reason, "application_drift");

  const ontologyFixture = randomizedFixture({ focusedOntologyVersion: `ontology-${randomUUID()}` });
  const ontologyDrift = await resolve(ontologyFixture, scopeFor(ontologyFixture, [ontologyFixture.anchor]));
  assert.equal(ontologyDrift.resolvedScope.rejectedAnchors[0]?.reason, "ontology_drift");
});

test("does not traverse relationships absent from the published application policy", async () => {
  const fixture = randomizedFixture({ includeUnpublishedRelationship: true });
  const result = await resolve(fixture, scopeFor(fixture, [fixture.anchor]));
  assert.equal(result.resolvedScope.coverage.state, "ready");
  assert.equal(result.resolvedScope.coverage.ignoredRelationships, 0);
  assert.equal(result.resolvedScope.edges.length, 1);
});

test("resolves a published incoming relationship with direction and path evidence", async () => {
  const fixture = randomizedFixture();
  const incomingLinkTypeId = `link-${randomUUID()}`;
  const incomingLink = {
    definition: {
      id: incomingLinkTypeId,
      label: incomingLinkTypeId,
      description: incomingLinkTypeId,
      from: fixture.targetTypeId,
      to: fixture.anchor.objectTypeId,
      cardinality: "many-to-many",
      properties: []
    } as never
  };
  fixture.base.ontology.links.push(incomingLink);
  fixture.focused.ontology.links.push(incomingLink);
  const incomingRecord = fixture.focused.sources
    .flatMap((source) => source.items)
    .find((item) => item.record.objectTypeId === fixture.targetTypeId)?.record;
  assert.ok(incomingRecord);
  incomingRecord.links = {
    ...(incomingRecord.links ?? {}),
    [incomingLinkTypeId]: [fixture.anchor.objectId]
  };

  const result = await resolve(fixture, scopeFor(fixture, [fixture.anchor]));
  assert.equal(result.resolvedScope.coverage.state, "ready");
  assert.equal(result.resolvedScope.coverage.unsupportedIncomingLinkTypes, 0);
  const edge = result.resolvedScope.edges.find((candidate) => candidate.linkTypeId === incomingLinkTypeId);
  assert.ok(edge);
  assert.equal(edge.sourceObjectTypeId, fixture.targetTypeId);
  assert.equal(edge.targetObjectTypeId, fixture.anchor.objectTypeId);
  assert.ok(edge.traversalDirections.includes("incoming"));
  assert.ok(edge.paths.some((path) => path.depth === 1 && path.steps[0]?.direction === "incoming"));
});

test("resolves a randomized two-hop path and stops at the v2 depth boundary", async () => {
  const fixture = randomizedFixture();
  const thirdTypeId = `type-${randomUUID()}`;
  const thirdObjectId = `object-${randomUUID()}`;
  const thirdSetId = `set-${randomUUID()}`;
  const thirdMembershipVersion = `membership-${randomUUID()}`;
  const secondLinkTypeId = `link-${randomUUID()}`;
  const link = {
    definition: {
      id: secondLinkTypeId,
      label: secondLinkTypeId,
      description: secondLinkTypeId,
      from: fixture.targetTypeId,
      to: thirdTypeId,
      cardinality: "many-to-many",
      properties: []
    } as never
  };
  fixture.base.ontology.definitions.push({
    objectTypeId: thirdTypeId,
    label: thirdTypeId,
    required: true,
    status: "available"
  });
  fixture.focused.ontology.definitions.push({
    objectTypeId: thirdTypeId,
    label: thirdTypeId,
    required: true,
    status: "available"
  });
  fixture.base.ontology.links.push(link);
  fixture.focused.ontology.links.push(link);
  const middleRecord = fixture.focused.sources
    .flatMap((source) => source.items)
    .find((item) => item.record.objectTypeId === fixture.targetTypeId)?.record;
  assert.ok(middleRecord);
  middleRecord.links = { ...(middleRecord.links ?? {}), [secondLinkTypeId]: [thirdObjectId] };
  const thirdSource = {
    objectSetId: thirdSetId,
    label: thirdSetId,
    operationalRole: "context" as const,
    objectTypeId: thirdTypeId,
    required: true,
    status: "available" as const,
    total: 1,
    returned: 1,
    membershipVersion: thirdMembershipVersion,
    items: [{
      objectSetId: thirdSetId,
      operationalRole: "context" as const,
      title: thirdObjectId,
      record: {
        objectTypeId: thirdTypeId,
        objectId: thirdObjectId,
        displayName: thirdObjectId,
        properties: {}
      }
    }]
  };
  fixture.base.sources.push({ ...thirdSource, returned: 0, items: [] });
  fixture.focused.sources.push(thirdSource);

  const result = await resolve(fixture, scopeFor(fixture, [fixture.anchor]));
  assert.equal(result.resolvedScope.coverage.state, "ready");
  const third = result.resolvedScope.objects.find((object) => object.objectId === thirdObjectId);
  assert.ok(third);
  assert.equal(third.minimumDepth, 2);
  assert.ok(third.paths.some((path) => path.depth === 2 && path.steps.length === 2));
  const secondEdge = result.resolvedScope.edges.find((edge) => edge.linkTypeId === secondLinkTypeId);
  assert.equal(secondEdge?.minimumDepth, 2);
});

test("fails closed when a declared provenance source is unavailable", async () => {
  const fixture = randomizedFixture();
  const source = fixture.base.sources.find((entry) => entry.objectSetId === fixture.anchor.provenance.objectSetId);
  assert.ok(source);
  source.status = "unavailable";
  const result = await resolve(fixture, scopeFor(fixture, [fixture.anchor]));
  assert.equal(result.resolvedScope.coverage.state, "blocked");
  assert.equal(result.resolvedScope.rejectedAnchors[0]?.reason, "source_unavailable");
});

test("reports the global distinct-object budget and fails closed when it is exhausted", async () => {
  const fixture = randomizedFixture();
  const scope = parseOperationalApplicationSituationScope({
    ...scopeFor(fixture, [fixture.anchor]),
    expansion: {
      mode: "application_declared_relationships",
      maxDepth: 2,
      maxObjects: 1
    }
  });
  const result = await resolve(fixture, scope);
  assert.equal(result.resolvedScope.coverage.state, "partial");
  assert.equal(result.resolvedScope.coverage.objects, 1);
  assert.deepEqual(result.resolvedScope.coverage.objectBudget, {
    limit: 1,
    distinctObjects: 1,
    exhausted: true
  });
  assert.equal(result.resolvedScope.coverage.truncated, true);
});

test("exposes saturated and missing traversal reads and keeps coverage fail-closed", async () => {
  const fixture = randomizedFixture();
  const missingObjectId = `object-${randomUUID()}`;
  const result = await resolve(fixture, scopeFor(fixture, [fixture.anchor]), async (request) => {
    const response = traversePlatformObjectLinks(
      fixture.focused.sources.flatMap((source) => source.items.map((item) => item.record)),
      request
    );
    return {
      ...response,
      total: response.records.length + 1,
      objectIds: [...response.objectIds, missingObjectId],
      missingObjectIds: [missingObjectId]
    };
  });
  assert.equal(result.resolvedScope.coverage.state, "partial");
  assert.ok(result.resolvedScope.coverage.traversal.saturatedCalls > 0);
  assert.ok(result.resolvedScope.coverage.traversal.missingRecords > 0);
  assert.equal(result.resolvedScope.coverage.traversal.complete, false);
});

test("production scope contract and resolver contain no domain or deployment identifiers", () => {
  const sources = [
    readFileSync(new URL("./platform_operational_application_situation_scope.ts", import.meta.url), "utf8"),
    readFileSync(new URL("../../routes/applications.ts", import.meta.url), "utf8")
  ].join("\n");
  for (const forbidden of [
    "AquacultureFarm",
    "CultureUnit",
    "ShrimpBatch",
    "WaterQualityReading",
    "DEMO-",
    "project-singapore",
    "culture-unit-farm",
    "harvest-plan-customer-order"
  ]) {
    assert.equal(sources.includes(forbidden), false, `production SituationScope must not contain ${forbidden}`);
  }
});

type Fixture = ReturnType<typeof randomizedFixture>;

function randomizedFixture(options: {
  omitFocusedAnchor?: boolean;
  focusedMembershipVersion?: string;
  focusedApplicationVersion?: number;
  focusedOntologyVersion?: string;
  includeUnpublishedRelationship?: boolean;
} = {}) {
  const applicationId = `app-${randomUUID()}`;
  const projectId = `project-${randomUUID()}`;
  const anchorTypeId = `type-${randomUUID()}`;
  const targetTypeId = `type-${randomUUID()}`;
  const anchorObjectId = `object-${randomUUID()}`;
  const targetObjectId = `object-${randomUUID()}`;
  const anchorSetId = `set-${randomUUID()}`;
  const targetSetId = `set-${randomUUID()}`;
  const membershipVersion = `membership-${randomUUID()}`;
  const targetMembershipVersion = `membership-${randomUUID()}`;
  const linkTypeId = `link-${randomUUID()}`;
  const unpublishedLinkTypeId = `link-${randomUUID()}`;
  const ontologyVersion = `ontology-${randomUUID()}`;
  const anchor: PlatformOperationalApplicationSituationScope["anchors"][number] = {
    objectTypeId: anchorTypeId,
    objectId: anchorObjectId,
    provenance: {
      kind: "saved_object_set_member",
      objectSetId: anchorSetId,
      membershipVersion
    }
  };
  const base = situation({
    applicationId,
    ontologyVersion,
    anchorTypeId,
    targetTypeId,
    anchorSetId,
    targetSetId,
    membershipVersion,
    targetMembershipVersion,
    linkTypeId,
    anchorObjectId,
    targetObjectId,
    focused: false
  });
  const focused = situation({
    applicationId,
    ontologyVersion: options.focusedOntologyVersion ?? ontologyVersion,
    anchorTypeId,
    targetTypeId,
    anchorSetId,
    targetSetId,
    membershipVersion: options.focusedMembershipVersion ?? membershipVersion,
    targetMembershipVersion,
    linkTypeId,
    unpublishedLinkTypeId: options.includeUnpublishedRelationship ? unpublishedLinkTypeId : undefined,
    anchorObjectId,
    targetObjectId,
    focused: true,
    omitFocusedAnchor: options.omitFocusedAnchor,
    applicationVersion: options.focusedApplicationVersion
  });
  return {
    applicationId,
    projectId,
    ontologyVersion,
    anchor,
    targetTypeId,
    targetObjectId,
    linkTypeId,
    base,
    focused
  };
}

function scopeFor(
  _fixture: Fixture,
  anchors: PlatformOperationalApplicationSituationScope["anchors"]
): PlatformOperationalApplicationSituationScope {
  return parseOperationalApplicationSituationScope({
    schemaVersion: "platform.situation-scope/v2",
    anchors,
    expansion: {
      mode: "application_declared_relationships",
      maxDepth: 2,
      maxObjects: Math.max(anchors.length, 20)
    }
  });
}

async function resolve(
  fixture: Fixture,
  scope: PlatformOperationalApplicationSituationScope,
  traverseOverride?: (
    request: PlatformObjectLinkTraversalRequest,
    access?: PlatformObjectSetAccessRequest
  ) => ReturnType<typeof traversePlatformObjectLinks> | Promise<ReturnType<typeof traversePlatformObjectLinks>>
) {
  const projectId = fixture.projectId;
  return previewOperationalApplicationSituationScope(
    {} as never,
    fixture.applicationId,
    { projectId },
    scope,
    {
      loadSituation: async (focus) => focus ? fixture.focused : fixture.base,
      objectSetAccess: {
        organizationId: "org-operational-application-test",
        spaceId: "space-operational-application-test",
        projectId,
        scope: "project",
        principal: { kind: "user", id: `principal-${randomUUID()}` }
      } as never,
      objects: {
        traverse: async (
          request: PlatformObjectLinkTraversalRequest,
          access?: PlatformObjectSetAccessRequest
        ) => {
          assert.equal(access?.projectId, projectId);
          assert.equal(access?.scope, "project");
          if (traverseOverride) return traverseOverride(request, access);
          return traversePlatformObjectLinks(
            fixture.focused.sources.flatMap((source) => source.items.map((item) => item.record)),
            request
          );
        }
      } as never
    }
  );
}

function situation(input: {
  applicationId: string;
  ontologyVersion: string;
  anchorTypeId: string;
  targetTypeId: string;
  anchorSetId: string;
  targetSetId: string;
  membershipVersion: string;
  targetMembershipVersion: string;
  linkTypeId: string;
  unpublishedLinkTypeId?: string;
  anchorObjectId: string;
  targetObjectId: string;
  focused: boolean;
  applicationVersion?: number;
  omitFocusedAnchor?: boolean;
}): PlatformOperationalApplicationSituationResponse {
  const anchorRecord = {
    objectTypeId: input.anchorTypeId,
    objectId: input.anchorObjectId,
    displayName: input.anchorObjectId,
    properties: {},
    links: {
      [input.linkTypeId]: [input.targetObjectId],
      ...(input.unpublishedLinkTypeId ? { [input.unpublishedLinkTypeId]: [input.targetObjectId] } : {})
    }
  };
  const targetRecord = {
    objectTypeId: input.targetTypeId,
    objectId: input.targetObjectId,
    displayName: input.targetObjectId,
    properties: {}
  };
  return {
    ok: true,
    kind: "platform_operational_application_situation",
    generatedAt: new Date().toISOString(),
    applicationId: input.applicationId,
    applicationVersion: input.applicationVersion ?? 7,
    scope: { projectId: `project-${randomUUID()}` },
    projection: {
      mode: "current",
      source: "saved_object_set_current",
      coverage: "available",
      ontology: "current",
      diagnostics: []
    },
    ontology: {
      mode: "current",
      coverage: "available",
      source: "current_registry",
      version: input.ontologyVersion,
      definitions: [input.anchorTypeId, input.targetTypeId].map((objectTypeId) => ({
        objectTypeId,
        label: objectTypeId,
        required: true,
        status: "available" as const
      })),
      links: [{
        definition: {
          id: input.linkTypeId,
          label: input.linkTypeId,
          description: input.linkTypeId,
          from: input.anchorTypeId,
          to: input.targetTypeId,
          cardinality: "many-to-many",
          properties: []
        } as never
      }],
      queryPatterns: [],
      diagnostics: []
    },
    state: "ready",
    summary: { sources: 2, available: 2, unavailable: 0, total: 2, returned: input.focused ? 2 : 0 },
    performance: {
      totalMs: 1,
      applicationLookupMs: 1,
      ontologyProjectionMs: 1,
      sourceLoadMs: 1,
      sourceReferences: 2,
      uniqueSourceReads: 2,
      sourceCacheHits: 0,
      maxConcurrentSourceReads: 2,
      limitPerSource: 25
    },
    sources: [{
      objectSetId: input.anchorSetId,
      label: input.anchorSetId,
      operationalRole: "focus",
      objectTypeId: input.anchorTypeId,
      required: true,
      status: "available",
      total: 1,
      returned: input.focused && !input.omitFocusedAnchor ? 1 : 0,
      membershipVersion: input.membershipVersion,
      items: input.focused && !input.omitFocusedAnchor ? [{
        objectSetId: input.anchorSetId,
        operationalRole: "focus",
        title: input.anchorObjectId,
        record: anchorRecord
      }] : []
    }, {
      objectSetId: input.targetSetId,
      label: input.targetSetId,
      operationalRole: "context",
      objectTypeId: input.targetTypeId,
      required: true,
      status: "available",
      total: 1,
      returned: input.focused ? 1 : 0,
      membershipVersion: input.targetMembershipVersion,
      items: input.focused ? [{
        objectSetId: input.targetSetId,
        operationalRole: "context",
        title: input.targetObjectId,
        record: targetRecord
      }] : []
    }],
    diagnostics: []
  };
}
