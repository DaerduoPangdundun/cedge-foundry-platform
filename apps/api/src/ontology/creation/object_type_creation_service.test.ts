import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createOntologyObjectTypeCreationService,
  readCreationPreviewRequest
} from "./object_type_creation_service.js";

describe("object type creation service", () => {
  it("normalizes preview requests through the service boundary", () => {
    const service = createOntologyObjectTypeCreationService({
      now: () => "2026-05-24T00:00:00.000Z"
    });

    const preview = service.previewObjectTypeCreation({
      name: "Part",
      iconColor: " #D45087 ",
      developmentStatus: "promoted",
      displayVisibility: "hidden",
      properties: [
        { id: "Part Number", label: " Part Number ", type: "string", required: false, developmentStatus: "example", displayVisibility: "prominent" },
        { id: "Updated At", type: "timestamp", required: false },
        { id: "Embedding", type: "vector", required: false }
      ],
      primaryKey: "Part Number",
      titleProperty: "Updated At",
      generatedActionKinds: ["create", "create", "delete"],
      actionSubmission: { scope: "group", principalId: "platform-operators" }
    });

    assert.equal(preview.generatedAt, "2026-05-24T00:00:00.000Z");
    assert.equal(preview.normalized.id, "Part");
    assert.equal(preview.normalized.iconColor, "#d45087");
    assert.equal(preview.normalized.developmentStatus, "promoted");
    assert.equal(preview.normalized.displayVisibility, "prominent");
    assert.equal(preview.normalized.primaryKey, "Part_Number");
    assert.equal(preview.normalized.titleProperty, "Updated_At");
    assert.deepEqual(preview.normalized.generatedActionKinds, ["create", "delete"]);
    assert.deepEqual(preview.normalized.actionSubmission, {
      scope: "group",
      principalId: "platform-operators"
    });
    assert.deepEqual(preview.normalized.properties, [
      {
        id: "Part_Number",
        apiName: "Part_Number",
        developmentStatus: "example",
        displayVisibility: "prominent",
        label: "Part Number",
        required: true,
        sourceField: "Part_Number",
        type: "string"
      },
      {
        id: "Updated_At",
        apiName: "Updated_At",
        developmentStatus: "experimental",
        displayVisibility: "normal",
        label: "Updated At",
        required: false,
        sourceField: "Updated_At",
        type: "timestamp"
      },
      {
        id: "Embedding",
        apiName: "Embedding",
        developmentStatus: "experimental",
        displayVisibility: "normal",
        label: "Embedding",
        required: false,
        sourceField: "Embedding",
        type: "vector"
      }
    ]);
  });

  it("keeps generated dataset fields out of existing datasource previews", () => {
    const service = createOntologyObjectTypeCreationService({
      now: () => "2026-05-24T00:00:00.000Z"
    });

    const preview = service.previewObjectTypeCreation({
      backingMode: "existing",
      datasourceId: " source.parts ",
      backingDatasetName: "part_dataset",
      name: "Part"
    });

    assert.equal(preview.normalized.backingMode, "existing");
    assert.equal(preview.normalized.datasourceId, "source.parts");
    assert.equal(preview.normalized.backingDatasetName, undefined);
    assert.equal(preview.normalized.permissionDatasetLocation, undefined);
  });

  it("keeps an explicit empty generated-action selection", () => {
    const service = createOntologyObjectTypeCreationService();
    const preview = service.previewObjectTypeCreation({
      name: "Weather observation",
      generatedActionKinds: []
    });

    assert.deepEqual(preview.normalized.generatedActionKinds, []);
    assert.deepEqual(preview.generatedActions, []);
  });

  it("falls back from unsupported wizard enum values during preview normalization", () => {
    const service = createOntologyObjectTypeCreationService({
      now: () => "2026-05-24T00:00:00.000Z"
    });

    const preview = service.previewObjectTypeCreation({
      backingMode: "unsupported",
      name: "3D Model",
      id: "3D Model",
      generatedActionKinds: ["create", "destroy", "create"]
    });

    assert.equal(preview.normalized.id, "ObjectType3DModel");
    assert.equal(preview.normalized.backingMode, "generated");
    assert.deepEqual(preview.normalized.generatedActionKinds, ["create"]);
  });

  it("keeps request shape validation in the service boundary", () => {
    const request = readCreationPreviewRequest({
      groupIds: [" platform-operators "],
      interfaceIds: [" platform-governed-resource "],
      backingDatasetLocation: " ontology "
    });

    assert.deepEqual(request.groupIds, [" platform-operators "]);
    assert.deepEqual(request.interfaceIds, [" platform-governed-resource "]);
    assert.equal(request.backingDatasetLocation, " ontology ");
    assert.equal(request.iconColor, undefined);
  });

  it("rejects malformed request bodies before model normalization", () => {
    assert.throws(() => readCreationPreviewRequest([]), {
      name: "Error",
      message: "request body must be an object.",
      status: 400
    });
    assert.throws(() => readCreationPreviewRequest({
      properties: [{ id: 123, type: "string" }]
    }), {
      name: "Error",
      message: "properties[0].id must be a string.",
      status: 400
    });
    assert.throws(() => readCreationPreviewRequest({
      generatedActionKinds: "create"
    }), {
      name: "Error",
      message: "generatedActionKinds must be an array of strings.",
      status: 400
    });
    assert.throws(() => readCreationPreviewRequest({
      interfaceIds: ["ok", 3]
    }), {
      name: "Error",
      message: "interfaceIds must be an array of strings.",
      status: 400
    });
    assert.throws(() => readCreationPreviewRequest({
      iconColor: 42
    }), {
      name: "Error",
      message: "iconColor must be a string.",
      status: 400
    });
    assert.throws(() => readCreationPreviewRequest({
      developmentStatus: "unknown"
    }), /developmentStatus has an unsupported value/u);
    assert.throws(() => readCreationPreviewRequest({
      properties: [{ id: "id", type: "string", developmentStatus: "promoted" }]
    }), /properties\[0\]\.developmentStatus has an unsupported value/u);
  });

  it("accepts the official property matrix and requires complex-type configuration", () => {
    const service = createOntologyObjectTypeCreationService();
    const preview = service.previewObjectTypeCreation({
      properties: [
        { id: "id", type: "integer", required: true },
        { id: "observedAt", type: "timestamp", required: false },
        { id: "tags", type: "array", arrayItemType: "string", required: false },
        { id: "location", type: "geopoint", required: false },
        {
          id: "address",
          type: "struct",
          structFields: [{ id: "street", apiName: "street", label: "Street", type: "string", mainField: true }],
          required: false
        },
        { id: "media", type: "media_reference", mediaSourceRid: "ri.mio.main.media-set.example", required: false }
      ],
      primaryKey: "id",
      titleProperty: "tags"
    });

    assert.equal(preview.normalized.properties[2]?.arrayItemType, "string");
    assert.deepEqual(preview.normalized.properties[4]?.structFields, [{
      id: "street",
      apiName: "street",
      label: "Street",
      type: "string",
      mainField: true
    }]);
    assert.equal(preview.normalized.properties[5]?.mediaSourceRid, "ri.mio.main.media-set.example");
    assert.throws(() => service.previewObjectTypeCreation({
      properties: [{ id: "tags", type: "array", required: false }]
    }), /arrayItemType is required/);
    assert.throws(() => service.previewObjectTypeCreation({
      properties: [{ id: "address", type: "struct", required: false }]
    }), /structFields must contain at least one field/);
    assert.throws(() => service.previewObjectTypeCreation({
      properties: [{ id: "address", type: "struct", structTypeId: "value-type:address", required: false }]
    }), /structFields must contain at least one field|structTypeId is retired/);
    assert.throws(() => service.previewObjectTypeCreation({
      properties: [{ id: "shape", type: "geoshape", required: true }],
      primaryKey: "shape"
    }), /cannot use type/);
  });

  it("rejects every retired property type at the creation boundary", () => {
    const service = createOntologyObjectTypeCreationService();
    for (const type of ["number", "datetime", "enum", "object"]) {
      assert.throws(
        () => service.previewObjectTypeCreation({ properties: [{ id: "legacy", type }] }),
        /unsupported value/
      );
    }
  });
});
