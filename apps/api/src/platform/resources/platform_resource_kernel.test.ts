import assert from "node:assert/strict";
import test from "node:test";
import {
  assertPlatformResourceKindDefinition,
  assertPlatformResourceRelationUpsert,
  assertPlatformResourceUpsert
} from "./platform_resource_kernel.js";

test("resource kernel accepts governed dotted kind ids and versioned schemas", () => {
  const definition = assertPlatformResourceKindDefinition({
    namespace: "foundry-platform",
    kindId: "platform.aip-control.settings",
    displayName: "AIP Control settings",
    scope: "platform",
    lifecycle: "versioned",
    currentSchemaVersion: 1
  });
  assert.equal(definition.lifecycle, "versioned");
});

test("resource kernel rejects DDL-shaped ad hoc kind ids", () => {
  assert.throws(() => assertPlatformResourceKindDefinition({
    namespace: "foundry-platform",
    kindId: "source_mapping",
    displayName: "Source mapping",
    scope: "project",
    lifecycle: "versioned",
    currentSchemaVersion: 1
  }), /invalid platform resource kind id/);
});

test("resource upserts require explicit schema versions and payloads", () => {
  assert.throws(() => assertPlatformResourceUpsert({
    namespace: "foundry-platform",
    resourceId: "settings",
    kindId: "platform.aip-control.settings",
    name: "AIP Control settings",
    schemaVersion: 0,
    body: {},
    changedAt: "2026-07-17T00:00:00.000Z"
  }), /positive integer/);
});

test("resource relations require governed kinds and distinct endpoints", () => {
  const relation = assertPlatformResourceRelationUpsert({
    namespace: "foundry-platform",
    relationId: "relation-a",
    relationKind: "platform.depends-on",
    sourceResourceId: "resource-a",
    targetResourceId: "resource-b",
    createdAt: "2026-07-17T00:00:00.000Z"
  });
  assert.equal(relation.relationKind, "platform.depends-on");
  assert.throws(() => assertPlatformResourceRelationUpsert({
    ...relation,
    targetResourceId: "resource-a"
  }), /cannot point to itself/);
  assert.throws(() => assertPlatformResourceRelationUpsert({
    ...relation,
    relationKind: "depends_on"
  }), /invalid platform resource relation kind/);
});
