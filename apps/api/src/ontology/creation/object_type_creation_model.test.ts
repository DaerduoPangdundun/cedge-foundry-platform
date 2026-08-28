import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildOntologyObjectTypeCreationPreview,
  defaultObjectTypeCreationPropertiesForName,
  defaultObjectTypeCreationIconColor,
  pluralizeName
} from "./object_type_creation_model.js";

describe("object type creation model", () => {
  it("does not apply English plural suffixes to non-English or numbered labels", () => {
    assert.equal(pluralizeName("Agent Memory"), "Agent Memories");
    assert.equal(pluralizeName("STRAITREP 扇区"), "STRAITREP 扇区");
    assert.equal(pluralizeName("港口"), "港口");
    assert.equal(pluralizeName("Port 2"), "Port 2");
    assert.equal(pluralizeName("Access"), "Accesses");
  });

  it("normalizes creation preview collection and backing fields", () => {
    const preview = buildOntologyObjectTypeCreationPreview({
      backingMode: "generated",
      backingDatasetName: "Part Dataset",
      backingDatasetLocation: " ontology ",
      permissionDatasetLocation: " ontology/part_dataset ",
      name: "Part",
      developmentStatus: "active",
      displayVisibility: "prominent",
      iconColor: " #D45087 ",
      groupIds: [" platform-operators ", "", "platform-operators", "platform-reviewers"],
      interfaceIds: [" platform-governed-resource ", "custom-interface", "custom-interface", " "]
    }, {
      now: () => "2026-05-24T00:00:00.000Z"
    });

    assert.equal(preview.normalized.backingDatasetName, "part_dataset");
    assert.equal(preview.normalized.backingDatasetLocation, "ontology");
    assert.equal(preview.normalized.permissionDatasetLocation, "ontology/part_dataset");
    assert.equal(preview.normalized.iconColor, "#d45087");
    assert.equal(preview.normalized.developmentStatus, "active");
    assert.equal(preview.normalized.displayVisibility, "prominent");
    assert.deepEqual(preview.normalized.groupIds, ["platform-operators", "platform-reviewers"]);
    assert.deepEqual(preview.normalized.interfaceIds, ["platform-governed-resource", "custom-interface"]);
  });

  it("falls back to the default object type icon color for invalid values", () => {
    const preview = buildOntologyObjectTypeCreationPreview({
      name: "Part",
      iconColor: "blue"
    });

    assert.equal(preview.normalized.iconColor, defaultObjectTypeCreationIconColor);
    assert.equal(preview.normalized.developmentStatus, "experimental");
    assert.equal(preview.normalized.displayVisibility, "normal");
  });

  it("forces promoted object types to prominent visibility and preserves example status", () => {
    const promoted = buildOntologyObjectTypeCreationPreview({
      name: "Promoted asset",
      developmentStatus: "promoted",
      displayVisibility: "hidden"
    });
    const example = buildOntologyObjectTypeCreationPreview({
      name: "Example asset",
      developmentStatus: "example"
    });

    assert.equal(promoted.normalized.developmentStatus, "promoted");
    assert.equal(promoted.normalized.displayVisibility, "prominent");
    assert.equal(example.normalized.developmentStatus, "example");
  });

  it("derives a primary key property from the object name without selecting a title", () => {
    const preview = buildOntologyObjectTypeCreationPreview({
      name: "Agent Memory",
      pluralName: "Agent Memories"
    });

    assert.deepEqual(defaultObjectTypeCreationPropertiesForName("Agent Memory"), [
      {
        id: "Memory_ID",
        apiName: "Memory_ID",
        label: "Memory ID",
        type: "string",
        required: true,
        sourceField: "primary-key",
        developmentStatus: "experimental",
        displayVisibility: "normal"
      }
    ]);
    assert.deepEqual(preview.defaults.properties, defaultObjectTypeCreationPropertiesForName("Agent Memory"));
    assert.deepEqual(preview.normalized.properties, defaultObjectTypeCreationPropertiesForName("Agent Memory"));
    assert.deepEqual(preview.defaults.interfaceIds, []);
    assert.deepEqual(preview.normalized.interfaceIds, []);
    assert.equal(preview.normalized.primaryKey, "Memory_ID");
    assert.equal(preview.normalized.titleProperty, undefined);
  });

  it("preserves project-scoped backing dataset locations", () => {
    const preview = buildOntologyObjectTypeCreationPreview({
      backingMode: "generated",
      backingDatasetName: "Part Dataset",
      backingDatasetLocation: "/Manufacturing Demo/Manufacturing Operations Demo/data",
      name: "Part"
    });

    assert.equal(preview.normalized.backingDatasetLocation, "/Manufacturing Demo/Manufacturing Operations Demo/data");
    assert.equal(
      preview.normalized.permissionDatasetLocation,
      "/Manufacturing Demo/Manufacturing Operations Demo/data/part_dataset"
    );
  });

  it("preserves an explicit read-only object type without generated actions", () => {
    const preview = buildOntologyObjectTypeCreationPreview({
      name: "Queue snapshot",
      generatedActionKinds: []
    });

    assert.deepEqual(preview.normalized.generatedActionKinds, []);
    assert.deepEqual(preview.normalized.actionIds, []);
    assert.deepEqual(preview.generatedActions, []);
  });

  it("does not fabricate action submitter identities", () => {
    const withoutIdentity = buildOntologyObjectTypeCreationPreview({ name: "Part" });
    const withVerifiedIdentity = buildOntologyObjectTypeCreationPreview({
      name: "Part",
      actionSubmission: { scope: "group", principalId: "group-from-session" }
    });
    const withVerifiedOrganization = buildOntologyObjectTypeCreationPreview({
      name: "Part",
      actionSubmission: { scope: "organization", principalId: "organization-from-session" }
    });

    assert.deepEqual(withoutIdentity.defaults.submitterScopes, []);
    assert.deepEqual(withoutIdentity.normalized.actionSubmission, { scope: "user", principalId: "" });
    assert.deepEqual(withVerifiedIdentity.normalized.actionSubmission, {
      scope: "group",
      principalId: "group-from-session"
    });
    assert.deepEqual(withVerifiedOrganization.normalized.actionSubmission, {
      scope: "organization",
      principalId: "organization-from-session"
    });
  });
});
