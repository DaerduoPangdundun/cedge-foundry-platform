import assert from "node:assert/strict";
import test from "node:test";
import { validatePlatformActionTypeDefinitions } from "../../../actions/validation/platform_action_registry_validation.js";
import {
  OPENAPPLY_PROFILE_ACTION_BINDINGS_ENV,
  buildOpenApplyProjectActionTypes,
  openApplyProfileActionTypes
} from "./actions.js";

const binding = {
  actionTypeId: "update_openapply_family_profile",
  title: "Update OpenApply family profile",
  projectId: "project-hk-school",
  sourceId: "source-openapply-hk-school",
  objectRef: "resource:families",
  objectTypeId: "SchoolFamilyProfile",
  allowedGroups: ["admissions_officers", "school_administrators", "admissions_managers"],
  approvalGroups: ["admissions_managers", "school_administrators"],
  writableProperties: [
    { id: "preferredLanguage", label: "Preferred language", type: "string" },
    { id: "profileCompletenessPct", label: "Profile completeness", type: "number" }
  ]
};

test("OpenApply contributes no executable Action without an explicit project binding", () => {
  assert.deepEqual(openApplyProfileActionTypes({}), []);
});

test("OpenApply builds a proposal, approval and outbox-gated Data Connection Action", () => {
  const actions = openApplyProfileActionTypes({
    [OPENAPPLY_PROFILE_ACTION_BINDINGS_ENV]: JSON.stringify([binding])
  });
  assert.equal(actions.length, 1);
  const action = actions[0]!;
  assert.equal(action.projectId, "project-hk-school");
  assert.equal(action.executionMode, "executor_v0");
  assert.equal(action.approvalRequired, true);
  assert.equal(action.executor?.name, "data_connection_writeback");
  assert.equal(action.executor?.dataConnection?.sourceId, "source-openapply-hk-school");
  assert.equal(action.executor?.dataConnection?.expectedRevisionParameterId, "expectedRevision");
  assert.deepEqual(action.authorization?.allowedGroups, binding.allowedGroups);
  assert.deepEqual(action.authorization?.approvalGroups, binding.approvalGroups);
  assert.equal(action.authorization?.allowedRoles, undefined);
  assert.equal(action.submissionCriteria?.conditions[0]?.left.userAttribute, "group_ids");
  assert.deepEqual(action.effects[0]?.propertyMappings?.map((mapping) => mapping.propertyId), [
    "preferredLanguage",
    "profileCompletenessPct"
  ]);

  const validation = validatePlatformActionTypeDefinitions(actions, {
    objectTypeIds: ["SchoolFamilyProfile"],
    objectTypePropertyIds: new Map([
      ["SchoolFamilyProfile", ["preferredLanguage", "profileCompletenessPct"]]
    ])
  });
  assert.equal(validation.ok, true, validation.issues.map((issue) => issue.message).join("\n"));
});

test("OpenApply action configuration fails closed on malformed or under-governed bindings", () => {
  assert.throws(() => openApplyProfileActionTypes({
    [OPENAPPLY_PROFILE_ACTION_BINDINGS_ENV]: JSON.stringify([{ ...binding, approvalGroups: [] }])
  }), /allowedGroups and approvalGroups/);
  assert.throws(() => openApplyProfileActionTypes({
    [OPENAPPLY_PROFILE_ACTION_BINDINGS_ENV]: JSON.stringify([{
      ...binding,
      allowedGroups: undefined,
      approvalGroups: undefined,
      allowedRoles: ["admissions_officer"],
      approvalRoles: ["admissions_manager"]
    }])
  }), /retired role-based Action controls/);
  assert.throws(() => openApplyProfileActionTypes({
    [OPENAPPLY_PROFILE_ACTION_BINDINGS_ENV]: JSON.stringify([{ ...binding, actionTypeId: "Not Safe" }])
  }), /invalid/);
});

test("OpenApply builds project-scoped Actions only from an approved resource contract", () => {
  const actions = buildOpenApplyProjectActionTypes({
    projectId: "project-hk-school",
    sourceId: "data-connection-project-hk-school-openapply",
    sourceResourceId: "data-connection-project-hk-school-openapply",
    sourceResourceType: "data-connection-source",
    sourceResourceName: "Hong Kong OpenApply",
    resourceConfigJson: JSON.stringify([{
      id: "families",
      name: "Families",
      path: "/families",
      idField: "id",
      updatedAtField: "updated_at",
      writebackPathTemplate: "/families/{id}",
      writebackFields: ["preferredLanguage", "profileCompletenessPct"]
    }]),
    actionBindingsJson: JSON.stringify([{
      actionTypeId: binding.actionTypeId,
      title: binding.title,
      objectRef: binding.objectRef,
      objectTypeId: binding.objectTypeId,
      allowedGroups: binding.allowedGroups,
      approvalGroups: binding.approvalGroups,
      writableProperties: binding.writableProperties
    }])
  });

  assert.equal(actions.length, 1);
  assert.equal(actions[0]?.projectId, "project-hk-school");
  assert.equal(actions[0]?.resourceId, "data-connection-project-hk-school-openapply");
  assert.equal(actions[0]?.projectBinding?.resourceType, "data-connection-source");
  assert.equal(actions[0]?.executor?.dataConnection?.sourceId, "data-connection-project-hk-school-openapply");
});

test("OpenApply project Action generation rejects scope overrides and unapproved fields", () => {
  const request = {
    projectId: "project-hk-school",
    sourceId: "source-authoritative",
    sourceResourceId: "resource-authoritative",
    sourceResourceType: "data-connection-source",
    sourceResourceName: "Hong Kong OpenApply",
    resourceConfigJson: JSON.stringify([{
      id: "families",
      name: "Families",
      path: "/families",
      idField: "id",
      updatedAtField: "updated_at",
      writebackPathTemplate: "/families/{id}",
      writebackFields: ["preferredLanguage"]
    }]),
    actionBindingsJson: ""
  };
  const tenantBinding = {
    actionTypeId: binding.actionTypeId,
    title: binding.title,
    objectRef: binding.objectRef,
    objectTypeId: binding.objectTypeId,
    allowedGroups: binding.allowedGroups,
    approvalGroups: binding.approvalGroups,
    writableProperties: binding.writableProperties
  };

  assert.throws(() => buildOpenApplyProjectActionTypes({
    ...request,
    actionBindingsJson: JSON.stringify([{ ...tenantBinding, sourceId: "source-spoofed" }])
  }), /must not override server-owned/);
  assert.throws(() => buildOpenApplyProjectActionTypes({
    ...request,
    actionBindingsJson: JSON.stringify([tenantBinding])
  }), /absent from resource 'families' writebackFields: profileCompletenessPct/);
  assert.throws(() => buildOpenApplyProjectActionTypes({
    ...request,
    resourceConfigJson: JSON.stringify([{
      id: "families", name: "Families", path: "/families", writebackFields: ["preferredLanguage"]
    }]),
    actionBindingsJson: JSON.stringify([{ ...tenantBinding, writableProperties: tenantBinding.writableProperties.slice(0, 1) }])
  }), /idField, updatedAtField, writebackPathTemplate/);
  assert.throws(() => buildOpenApplyProjectActionTypes({
    ...request,
    resourceConfigJson: JSON.stringify([{
      id: "families",
      name: "Families",
      path: "/families",
      idField: "id",
      updatedAtField: "updated_at",
      writebackPathTemplate: "https://other-tenant.example/families/{id}",
      writebackFields: ["preferredLanguage"]
    }]),
    actionBindingsJson: JSON.stringify([{ ...tenantBinding, writableProperties: tenantBinding.writableProperties.slice(0, 1) }])
  }), /writebackPathTemplate must be relative/);
});
