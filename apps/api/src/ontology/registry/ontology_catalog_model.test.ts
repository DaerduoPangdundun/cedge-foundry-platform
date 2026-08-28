import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyLinkDefinition, OntologyObjectTypeDefinition, OntologyRegistryResponse } from "#shared/ontology";
import {
  buildOntologyCatalogRouteResponse,
  canonicalOntologySourceMappings,
  ontologySourceMappingFromUnknown,
  withOntologySourceMappings
} from "./ontology_catalog_model.js";

describe("ontology catalog model", () => {
  it("keeps source mappings in their owned namespace instead of semantic definitions", () => {
    const registry = withOntologySourceMappings(ontologyRegistry([objectType("Part")]), [{
      id: "mapping-parts",
      label: "Parts table",
      description: "Physical Parts table",
      sourceId: "source-windchill",
      artifactId: "artifact-parts",
      entityId: "entityset:ProdMgmt/Parts",
      dataSourceId: "dataset-one",
      fieldFingerprint: "fields-v1",
      status: "unmapped",
      fields: [],
      evidence: ["artifact-parts"]
    }]);
    const catalog = buildOntologyCatalogRouteResponse(registry);

    assert.deepEqual(registry.objectTypes.map((item) => item.id), ["Part"]);
    assert.deepEqual(catalog.canonicalObjectTypes.map((item) => item.id), ["Part"]);
    assert.equal(catalog.sourceMappings.length, 1);
    assert.equal(catalog.sourceMappings[0]?.entityId, "entityset:ProdMgmt/Parts");
    assert.equal(catalog.summary.canonicalObjectTypes, 1);
  });

  it("reports semantic collisions and source schema review as owned health issues", () => {
    const registry = ontologyRegistry([
      objectType("Part"),
      { ...objectType("Part"), projectId: "project-one" }
    ]);
    registry.sourceMappings = [{
      id: "mapping-one",
      label: "Parts table",
      description: "Parts physical table",
      sourceId: "source-one",
      artifactId: "artifact-one",
      entityId: "parts",
      dataSourceId: "dataset-one",
      fieldFingerprint: "fingerprint-one",
      status: "review_required",
      fields: [],
      evidence: ["schema digest changed"]
    }];

    const catalog = buildOntologyCatalogRouteResponse(registry);

    assert.equal(catalog.canonicalObjectTypes.length, 1);
    assert.equal(catalog.healthIssues.some((issue) =>
      issue.code === "duplicate_semantic_id" && issue.blocksPublication
    ), true);
    assert.equal(catalog.healthIssues.some((issue) =>
      issue.code === "source_schema_change" && !issue.blocksPublication
    ), true);
    assert.equal(catalog.ok, false);
  });

  it("canonicalizes a project definition to its resource-scoped governed backing", () => {
    const registry = ontologyRegistry([
      {
        ...objectType("Reading"),
        projectId: "project-one",
        dataSources: ["dataset:project-one:lso-readings"],
        objectCount: 0,
        objectCountStatus: "ready"
      },
      {
        ...objectType("Reading"),
        projectId: "project-one",
        resourceId: "pipeline-one",
        resourceType: "data-pipeline",
        projectBinding: {
          projectId: "project-one",
          resourceId: "pipeline-one",
          resourceType: "data-pipeline"
        },
        dataSources: ["dataset:project-one:pipeline-output-readings"],
        objectCount: 24,
        objectCountStatus: "ready"
      }
    ]);

    const catalog = buildOntologyCatalogRouteResponse(registry);

    assert.equal(catalog.canonicalObjectTypes.length, 1);
    assert.equal(catalog.canonicalObjectTypes[0]?.resourceId, "pipeline-one");
    assert.deepEqual(catalog.canonicalObjectTypes[0]?.dataSources, [
      "dataset:project-one:pipeline-output-readings"
    ]);
    assert.equal(catalog.healthIssues.some((issue) =>
      issue.code === "duplicate_semantic_id" && issue.blocksPublication
    ), true);
  });

  it("shows only the newest schema version of the same logical source mapping", () => {
    const older = sourceMapping({
      id: "mapping-weather-fingerprint-one",
      fieldFingerprint: "fingerprint-one",
      schemaDigest: "schema-one",
      observedAt: "2026-07-29T00:00:00.000Z"
    });
    const newer = sourceMapping({
      id: "mapping-weather-fingerprint-two",
      fieldFingerprint: "fingerprint-two",
      schemaDigest: "schema-two",
      observedAt: "2026-07-30T00:00:00.000Z"
    });

    const canonical = canonicalOntologySourceMappings([newer, older]);
    const registry = ontologyRegistry([objectType("WeatherObservation")]);
    registry.sourceMappings = [older, newer];
    const catalog = buildOntologyCatalogRouteResponse(registry);

    assert.deepEqual(canonical.map((mapping) => mapping.id), ["mapping-weather-fingerprint-two"]);
    assert.deepEqual(catalog.sourceMappings.map((mapping) => mapping.id), ["mapping-weather-fingerprint-two"]);
    assert.equal(catalog.summary.sourceMappings, 1);
    assert.equal(registry.sourceMappings.length, 2);
  });

  it("preserves mappings for distinct source entities and target object types", () => {
    const base = sourceMapping({ id: "mapping-weather-base" });
    const distinctEntity = sourceMapping({
      id: "mapping-weather-forecast",
      artifactId: "artifact-forecast",
      entityId: "weather-forecasts"
    });
    const distinctTarget = sourceMapping({
      id: "mapping-weather-target-two",
      targetObjectTypeId: "WeatherForecast"
    });

    assert.deepEqual(
      canonicalOntologySourceMappings([base, distinctEntity, distinctTarget]).map((mapping) => mapping.id),
      ["mapping-weather-base", "mapping-weather-forecast", "mapping-weather-target-two"]
    );
  });

  it("prefers one project-scoped link overlay over a same-id global definition", () => {
    const registry = ontologyRegistry([objectType("PortCall"), objectType("Vessel")]);
    registry.links = [
      linkType("portcall-vessel", { from: "Vessel", to: "PortCall" }),
      linkType("portcall-vessel", {
        from: "PortCall",
        to: "Vessel",
        projectId: "project-one",
        projectBinding: { projectId: "project-one" }
      })
    ];

    const catalog = buildOntologyCatalogRouteResponse(registry);

    assert.equal(catalog.links.length, 1);
    assert.equal(catalog.links[0]?.id, "portcall-vessel");
    assert.equal(catalog.links[0]?.from, "PortCall");
    assert.equal(catalog.links[0]?.to, "Vessel");
    assert.equal(catalog.links[0]?.projectId, "project-one");
  });

  it("normalizes persisted source mapping payloads", () => {
    const mapping = ontologySourceMappingFromUnknown({
      id: "mapping-one",
      label: "Parts",
      description: "Parts mapping",
      sourceId: "source-one",
      artifactId: "artifact-one",
      entityId: "parts",
      dataSourceId: "dataset-one",
      fieldFingerprint: "fingerprint-one",
      status: "mapped",
      fields: [{ sourceField: "NUMBER", sourceType: "varchar", targetPropertyId: "partNumber" }],
      evidence: ["snapshot-one"]
    });

    assert.equal(mapping?.status, "mapped");
    assert.deepEqual(mapping?.fields, [{
      sourceField: "NUMBER",
      sourceType: "varchar",
      targetPropertyId: "partNumber"
    }]);
  });

  it("keeps validated draft links in a distinct non-canonical catalog collection", () => {
    const registry = ontologyRegistry([objectType("PublishedSchool")]);
    const draftLink = linkType("draft-school-link", {
      from: "SchoolSubset",
      to: "PublishedSchool",
      implemented: false,
      projectId: "project-hk"
    });
    const catalog = buildOntologyCatalogRouteResponse(
      registry,
      [{ ...objectType("SchoolSubset"), projectId: "project-hk" }],
      [draftLink]
    );

    assert.deepEqual(catalog.links, []);
    assert.deepEqual(catalog.draftLinks, [draftLink]);
    assert.equal(catalog.summary.links, 0);
    assert.equal(catalog.summary.draftLinks, 1);
  });
});

function objectType(id: string): OntologyObjectTypeDefinition {
  return {
    id,
    label: id,
    description: `${id} description`,
    category: "business",
    primaryKey: "id",
    displayField: "name",
    dataSources: ["dataset-one"],
    properties: [
      { id: "id", label: "ID", type: "string", required: true },
      { id: "name", label: "Name", type: "string" }
    ],
    tools: []
  };
}

function linkType(
  id: string,
  overrides: Partial<OntologyLinkDefinition> = {}
): OntologyLinkDefinition {
  return {
    ...overrides,
    id: overrides.id ?? id,
    label: overrides.label ?? id,
    description: overrides.description ?? id,
    from: overrides.from ?? "PortCall",
    to: overrides.to ?? "Vessel",
    sourceProperty: overrides.sourceProperty ?? "vesselId",
    targetProperty: overrides.targetProperty ?? "vesselId",
    cardinality: overrides.cardinality ?? "many_to_one",
    dataSources: overrides.dataSources ?? [],
    resolverTools: overrides.resolverTools ?? [],
    implemented: overrides.implemented ?? true
  };
}

function sourceMapping(
  overrides: Partial<OntologyRegistryResponse["sourceMappings"][number]> = {}
): OntologyRegistryResponse["sourceMappings"][number] {
  return {
    id: "mapping-weather",
    label: "Weather observations",
    description: "Physical weather observation mapping",
    sourceId: "source-weather",
    sourceInstanceId: "source-instance-weather",
    syncId: "sync-weather",
    artifactId: "artifact-weather",
    entityId: "weather-observations",
    dataSourceId: "dataset-one",
    fieldFingerprint: "fingerprint-weather",
    status: "unmapped",
    fields: [],
    evidence: [],
    projectId: "project-one",
    ...overrides
  };
}

function ontologyRegistry(objectTypes: OntologyObjectTypeDefinition[]): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-07-17T00:00:00.000Z",
    version: "ontology-v1",
    summary: {
      nodeTypes: objectTypes.length,
      linkTypes: 0,
      dataSources: 1,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 0
    },
    objectTypes,
    links: [],
    dataSources: [{
      id: "dataset-one",
      label: "Dataset one",
      kind: "dataset",
      status: "ready",
      description: "Dataset one",
      evidence: []
    }],
    sourceMappings: [],
    queryPatterns: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}
