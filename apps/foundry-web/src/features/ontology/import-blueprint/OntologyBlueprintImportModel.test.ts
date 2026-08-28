import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseOntologyBlueprintImport } from "./OntologyBlueprintImportModel";

const projectId = "project-singapore-maritime-operations-english-86949451";
const blueprintText = readOntologyBlueprint("sg-port-call-ontology-blueprint.json");
const weatherExtensionText = readOntologyBlueprint("sg-weather-observation-official-extension-blueprint.json");
const trafficExtensionText = readOntologyBlueprint("sg-port-traffic-statistics-extension-blueprint.json");
const oceansXArrivalsText = readOntologyBlueprint("sg-oceansx-arrivals-ontology-binding-blueprint.json");

describe("parseOntologyBlueprintImport", () => {
  it("creates one governed ontology draft from the Singapore blueprint", () => {
    const preview = parseOntologyBlueprintImport(blueprintText, { projectId });
    expect(preview.summary).toMatchObject({
      objects: 8,
      createdObjects: 8,
      updatedObjects: 0,
      unchangedObjects: 0,
      properties: 128,
      links: 3,
      createdLinks: 3,
      updatedLinks: 0,
      unchangedLinks: 0,
      sources: 8,
      deployedSources: 6,
      preparedSources: 2,
      sourceRows: 404
    });
    expect(preview.draft.payload).toMatchObject({
      projectId,
      blueprintVersion: "2026-07-20.1",
      objectTypes: expect.arrayContaining([
        expect.objectContaining({ id: "PortCall", primaryKey: "portCallId", displayField: "vesselName" })
      ]),
      links: expect.arrayContaining([
        expect.objectContaining({ id: "portcall-vessel", from: "PortCall", to: "Vessel" })
      ]),
      dataSources: expect.arrayContaining([
        expect.objectContaining({
          id: `dataset:${projectId}:sg-maritime-data-pipeline`,
          status: "ready",
          evidence: expect.arrayContaining(["project pipeline sg-maritime-data-pipeline"])
        })
      ]),
      sourceMappings: expect.arrayContaining([
        expect.objectContaining({ targetObjectTypeId: "PortTrafficStatistic", status: "review_required" })
      ])
    });
    expect((preview.draft.payload.objectTypes as Array<{ id: string; dataSources: string[] }>))
      .toContainEqual(expect.objectContaining({
        id: "PortTrafficStatistic",
        dataSources: [`dataset:${projectId}:sg-maritime-data-pipeline`]
      }));
    expect(preview.warnings).toEqual(expect.arrayContaining([
      expect.stringContaining("2 Pipeline source(s)"),
      expect.stringContaining("remain read-only")
    ]));
    expect(preview.requiresGovernedUpdateConfirmation).toBe(false);
  });

  it("binds a materialized Data Connection output to the semantic object plane", () => {
    const text = JSON.stringify({
      projectId,
      projectName: "HK education",
      version: "2026-08-08.1",
      policy: { publishMode: "draft_then_approval", productionWriteback: false },
      objects: [{
        apiName: "HongKongSchool",
        displayName: "Hong Kong school",
        primaryKey: "schoolNo",
        titleProperty: "englishName",
        generatedActionKinds: [],
        source: {
          kind: "data_connection_output",
          outputName: "HongKongSchool",
          resourceId: "mirror-hk-school-snapshot",
          sourceId: "source-hk-schools",
          syncId: "source-hk-schools:sync-rest-records",
          deploymentStatus: "deployed",
          dataClass: "public",
          recordCount: 3489
        },
        properties: [
          { id: "schoolNo", label: "School number", type: "string", required: true, sourceField: "SCHOOL NO." },
          { id: "englishName", label: "English name", type: "string", required: true, sourceField: "ENGLISH NAME" },
          { id: "longitude", label: "Longitude", type: "double", required: false, sourceField: "LONGITUDE", renderHints: ["searchable"] },
          { id: "latitude", label: "Latitude", type: "double", required: false, sourceField: "LATITUDE", renderHints: ["searchable"] }
        ],
        spatial: {
          pointBindings: [{
            bindingId: "school-position",
            longitudePropertyId: "longitude",
            latitudePropertyId: "latitude",
            spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
          }]
        }
      }],
      links: []
    });

    const preview = parseOntologyBlueprintImport(text, { projectId });
    expect(preview.summary).toMatchObject({ objects: 1, sources: 1, sourceRows: 3489 });
    expect(preview.draft.payload).toMatchObject({
      dataSources: [expect.objectContaining({
        id: `dataset:${projectId}:mirror-hk-school-snapshot`,
        kind: "data_connection_output",
        evidence: expect.arrayContaining([
          "data connection source source-hk-schools",
          "data connection sync source-hk-schools:sync-rest-records"
        ])
      })],
      sourceMappings: [expect.objectContaining({
        sourceId: "source-hk-schools",
        artifactId: "source-hk-schools:sync-rest-records",
        targetObjectTypeId: "HongKongSchool"
      })],
      objectTypes: [expect.objectContaining({
        id: "HongKongSchool",
        spatial: {
          pointBindings: [{
            bindingId: "school-position",
            longitudePropertyId: "longitude",
            latitudePropertyId: "latitude",
            spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
          }]
        },
        properties: expect.arrayContaining([
          expect.objectContaining({ id: "longitude", renderHints: ["searchable"] }),
          expect.objectContaining({ id: "latitude", renderHints: ["searchable"] })
        ])
      })]
    });
  });

  it("rejects a source mirror run identifier where a materialized project dataset resource is required", () => {
    const invalid = JSON.parse(JSON.stringify({
      projectId,
      version: "2026-08-09.1",
      policy: { publishMode: "draft_then_approval", productionWriteback: false },
      objects: [{
        apiName: "HongKongSchool",
        displayName: "Hong Kong school",
        primaryKey: "schoolNo",
        titleProperty: "schoolNo",
        generatedActionKinds: [],
        source: {
          kind: "data_connection_output",
          outputName: "HongKongSchool",
          resourceId: "source-mirror:project-one:dataset:output-one:source-one:sync-one",
          sourceId: "source-one",
          syncId: "source-one:sync-one",
          deploymentStatus: "deployed",
          dataClass: "public"
        },
        properties: [{ id: "schoolNo", type: "string", required: true, sourceField: "schoolNo" }]
      }],
      links: []
    }));

    expect(() => parseOntologyBlueprintImport(JSON.stringify(invalid), { projectId }))
      .toThrow("materialized project dataset resource, not a source mirror run");
  });

  it("imports a governed projected-coordinate transform with derived WGS84 properties", () => {
    const text = JSON.stringify({
      projectId,
      version: "2026-08-08.2",
      policy: { publishMode: "draft_then_approval", productionWriteback: false },
      objects: [{
        apiName: "HongKongRegisteredSchoolAccommodation",
        displayName: "Hong Kong school accommodation",
        primaryKey: "recordId",
        titleProperty: "recordId",
        generatedActionKinds: [],
        source: {
          kind: "data_connection_output",
          outputName: "HongKongRegisteredSchoolAccommodation",
          resourceId: "mirror-hk-accommodation",
          sourceId: "source-hk-accommodation",
          syncId: "source-hk-accommodation:sync-rest-records",
          deploymentStatus: "deployed",
          dataClass: "public",
          recordCount: 43100
        },
        properties: [
          { id: "recordId", type: "string", required: true, sourceField: "RECORD_ID" },
          { id: "easting", type: "double", required: false, sourceField: "EASTING" },
          { id: "northing", type: "double", required: false, sourceField: "NORTHING" },
          { id: "longitude", type: "double", required: false },
          { id: "latitude", type: "double", required: false }
        ],
        coordinateTransforms: [{
          id: "hk1980-grid-to-wgs84",
          kind: "projected_point",
          source: {
            srid: 2326,
            proj4Definition: "+proj=tmerc +lat_0=22.31213333333334 +lon_0=114.1785555555556 +k=1 +x_0=836694.05 +y_0=819069.8 +ellps=intl +towgs84=-162.619,-276.959,-161.764,0.067753,-2.243649,-1.158827,-1.094246 +units=m +no_defs",
            eastingPropertyId: "easting",
            northingPropertyId: "northing",
            axisOrder: "easting_northing"
          },
          target: {
            srid: 4326,
            longitudePropertyId: "longitude",
            latitudePropertyId: "latitude",
            axisOrder: "longitude_latitude"
          }
        }],
        spatial: {
          pointBindings: [{
            bindingId: "accommodation-position",
            longitudePropertyId: "longitude",
            latitudePropertyId: "latitude",
            spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
          }]
        }
      }],
      links: []
    });

    const preview = parseOntologyBlueprintImport(text, { projectId });
    const payload = preview.draft.payload as {
      objectTypes: Array<{ coordinateTransforms?: unknown[] }>;
      sourceMappings: Array<{ fields: Array<{ sourceField: string; targetPropertyId: string }> }>;
    };
    expect(payload.objectTypes[0].coordinateTransforms).toEqual([
      expect.objectContaining({ id: "hk1980-grid-to-wgs84", kind: "projected_point" })
    ]);
    expect(payload.sourceMappings[0].fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceField: "EASTING", targetPropertyId: "easting" }),
      expect.objectContaining({ sourceField: "NORTHING", targetPropertyId: "northing" })
    ]));
    expect(payload.sourceMappings[0].fields).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ targetPropertyId: "longitude" }),
      expect.objectContaining({ targetPropertyId: "latitude" })
    ]));
  });

  it("rejects an unsafe or unbound projected-coordinate transform", () => {
    const blueprint = JSON.parse(JSON.stringify({
      projectId,
      version: "2026-08-08.2",
      policy: { publishMode: "draft_then_approval", productionWriteback: false },
      objects: [{
        apiName: "ProjectedObject",
        displayName: "Projected object",
        primaryKey: "id",
        titleProperty: "id",
        generatedActionKinds: [],
        source: { kind: "pipeline_output", outputName: "ProjectedObject", pipelineId: "pipeline-projected", deploymentStatus: "deployed", dataClass: "public" },
        properties: [
          { id: "id", type: "string", required: true, sourceField: "ID" },
          { id: "easting", type: "double", sourceField: "EASTING" },
          { id: "northing", type: "double", sourceField: "NORTHING" },
          { id: "longitude", type: "double" },
          { id: "latitude", type: "double" }
        ],
        coordinateTransforms: [{
          id: "unsafe",
          kind: "projected_point",
          source: { srid: 2326, proj4Definition: "+init=epsg:2326", eastingPropertyId: "easting", northingPropertyId: "northing", axisOrder: "easting_northing" },
          target: { srid: 4326, longitudePropertyId: "longitude", latitudePropertyId: "latitude", axisOrder: "longitude_latitude" }
        }],
        spatial: { pointBindings: [{ bindingId: "point", longitudePropertyId: "longitude", latitudePropertyId: "latitude", spatialReference: { srid: 4326, axisOrder: "longitude_latitude" } }] }
      }],
      links: []
    })) as { objects: Array<{ coordinateTransforms: Array<{ source: { proj4Definition: string }; target: { latitudePropertyId: string } }> }> };

    expect(() => parseOntologyBlueprintImport(JSON.stringify(blueprint), { projectId }))
      .toThrow("has an invalid proj4 definition");
    blueprint.objects[0].coordinateTransforms[0].source.proj4Definition = "+proj=tmerc +lat_0=22.31213333333334 +lon_0=114.1785555555556 +k=1 +x_0=836694.05 +y_0=819069.8 +ellps=intl +units=m +no_defs";
    blueprint.objects[0].coordinateTransforms[0].target.latitudePropertyId = "missingLatitude";
    expect(() => parseOntologyBlueprintImport(JSON.stringify(blueprint), { projectId }))
      .toThrow("latitude has no source field, expression, or constant");
  });

  it("rejects incomplete or non-WGS84 point bindings", () => {
    const invalid = JSON.parse(weatherExtensionText) as {
      objects: Array<{
        spatial: {
          pointBindings: Array<{
            latitudePropertyId: string;
            spatialReference: { srid: number };
          }>;
        };
      }>;
    };
    invalid.objects[0].spatial.pointBindings[0].latitudePropertyId = "missingLatitude";
    expect(() => parseOntologyBlueprintImport(JSON.stringify(invalid), { projectId }))
      .toThrow("references unknown coordinate properties");

    invalid.objects[0].spatial.pointBindings[0].latitudePropertyId = "latitude";
    invalid.objects[0].spatial.pointBindings[0].spatialReference.srid = 3857;
    expect(() => parseOntologyBlueprintImport(JSON.stringify(invalid), { projectId }))
      .toThrow("must use WGS84 longitude/latitude");
  });

  it("rejects a Data Connection source that is not tied to a materialized sync output", () => {
    const text = JSON.stringify({
      projectId,
      version: "2026-08-08.1",
      policy: { publishMode: "draft_then_approval", productionWriteback: false },
      objects: [{
        apiName: "HongKongSchool",
        displayName: "Hong Kong school",
        primaryKey: "schoolNo",
        titleProperty: "schoolNo",
        generatedActionKinds: [],
        source: {
          kind: "data_connection_output",
          outputName: "HongKongSchool",
          sourceId: "source-hk-schools",
          deploymentStatus: "deployed",
          dataClass: "public"
        },
        properties: [{ id: "schoolNo", type: "string", required: true, sourceField: "SCHOOL NO." }]
      }],
      links: []
    });

    expect(() => parseOntologyBlueprintImport(text, { projectId }))
      .toThrow("data_connection_output requires the materialized resourceId");
  });

  it("previews existing resources as explicit governed overlay updates", () => {
    const preview = parseOntologyBlueprintImport(blueprintText, {
      projectId,
      existingObjectTypes: [{
        id: "PortCall",
        projectId,
        resourceId: "sg-maritime-ontology",
        resourceType: "ontology-object",
        resourceName: "03 Maritime Ontology",
        primaryKey: "portCallId",
        displayField: "vesselName",
        dataSources: ["legacy_port_calls"],
        properties: [
          { id: "portCallId", type: "string", required: true, sourceField: "portCallId" },
          { id: "legacyField", type: "string" }
        ]
      }],
      existingLinkTypes: [{
        id: "option-decision",
        from: "DecisionOption",
        to: "DecisionCase",
        sourceProperty: "decisionCaseId",
        targetProperty: "decisionCaseId",
        cardinality: "many_to_one"
      }]
    });
    expect(preview.summary).toMatchObject({
      createdObjects: 7,
      updatedObjects: 1,
      createdLinks: 2,
      updatedLinks: 0,
      unchangedLinks: 1
    });
    expect(preview.requiresGovernedUpdateConfirmation).toBe(true);
    expect(preview.changes.objectTypes).toContainEqual(expect.objectContaining({
      id: "PortCall",
      operation: "update",
      addedProperties: expect.arrayContaining(["vesselName", "sourceId"]),
      dataSourcesChanged: true
    }));
    expect(preview.draft.payload).toMatchObject({
      importOperations: expect.objectContaining({
        updatedObjectTypeIds: ["PortCall"],
        unchangedLinkTypeIds: ["option-decision"]
      }),
      objectTypes: expect.arrayContaining([expect.objectContaining({
        id: "PortCall",
        resourceId: "sg-maritime-ontology",
        resourceType: "ontology-object",
        dataSources: [`dataset:${projectId}:sg-maritime-data-pipeline`],
        projectBinding: expect.objectContaining({ resourceId: "sg-maritime-ontology" })
      })]),
      sourceMappings: expect.not.arrayContaining([expect.objectContaining({ targetObjectTypeId: "PortCall" })]),
      links: expect.not.arrayContaining([expect.objectContaining({ id: "option-decision" })])
    });
  });

  it("creates a source mapping after an existing compatible object overlay is published", () => {
    const initial = parseOntologyBlueprintImport(weatherExtensionText, { projectId });
    const weather = (initial.draft.payload.objectTypes as Array<Record<string, unknown>>)[0];
    const preview = parseOntologyBlueprintImport(weatherExtensionText, {
      projectId,
      existingObjectTypes: [weather as NonNullable<Parameters<typeof parseOntologyBlueprintImport>[1]["existingObjectTypes"]>[number]]
    });

    expect(preview.changes.objectTypes).toContainEqual({ id: "WeatherObservation", operation: "unchanged" });
    expect(preview.draft.payload.objectTypes).toEqual([]);
    expect(preview.draft.payload.sourceMappings).toEqual([
      expect.objectContaining({
        id: "sg_oceansx_weather_wind_speed_licensed:WeatherObservation",
        targetObjectTypeId: "WeatherObservation",
        status: "review_required"
      }),
      expect.objectContaining({
        id: "sg_oceansx_weather_wind_direction_licensed:WeatherObservation",
        targetObjectTypeId: "WeatherObservation",
        status: "review_required"
      }),
      expect.objectContaining({
        id: "sg_oceansx_weather_rainfall_licensed:WeatherObservation",
        targetObjectTypeId: "WeatherObservation",
        status: "review_required"
      }),
    ]);
  });

  it("does not duplicate an existing compatible source mapping on reimport", () => {
    const initial = parseOntologyBlueprintImport(weatherExtensionText, { projectId });
    const weather = (initial.draft.payload.objectTypes as Array<Record<string, unknown>>)[0];
    const mappings = initial.draft.payload.sourceMappings as Array<Record<string, unknown>>;
    const preview = parseOntologyBlueprintImport(weatherExtensionText, {
      projectId,
      existingObjectTypes: [weather as NonNullable<Parameters<typeof parseOntologyBlueprintImport>[1]["existingObjectTypes"]>[number]],
      existingSourceMappings: mappings as NonNullable<Parameters<typeof parseOntologyBlueprintImport>[1]["existingSourceMappings"]>
    });

    expect(preview.draft.payload.sourceMappings).toEqual([]);
  });

  it("fails closed when an import conflicts with a pending draft", () => {
    expect(() => parseOntologyBlueprintImport(blueprintText, {
      projectId,
      pendingObjectTypeIds: ["PortCall"],
      pendingLinkTypeIds: ["option-decision"]
    })).toThrow("pending ontology drafts (object types: PortCall; link types: option-decision)");
  });

  it("previews the official WeatherObservation extension without inventing a row count", () => {
    const preview = parseOntologyBlueprintImport(weatherExtensionText, { projectId });
    expect(preview.summary).toMatchObject({
      objects: 1,
      properties: 18,
      sources: 3,
      deployedSources: 3,
      preparedSources: 0
    });
    expect(preview.summary.sourceRows).toBeUndefined();
    expect(preview.draft.payload).toMatchObject({
      blueprintVersion: "2026-07-23.1",
      objectTypes: [expect.objectContaining({
        id: "WeatherObservation",
        dataSources: [`dataset:${projectId}:project-singapore-maritime-operations-english-86949451-data-pipeline-oceansx-weather-observations`],
        sourceBlueprint: expect.objectContaining({ dataClass: "licensed" }),
        properties: expect.arrayContaining([
          expect.objectContaining({ id: "airTemperatureCelsius", sourceField: "airTemperatureCelsius" })
        ])
      })],
      sourceMappings: [
        expect.objectContaining({
          entityId: "sg_oceansx_weather_wind_speed_licensed",
          targetObjectTypeId: "WeatherObservation",
          status: "review_required"
        }),
        expect.objectContaining({
          entityId: "sg_oceansx_weather_wind_direction_licensed",
          targetObjectTypeId: "WeatherObservation",
          status: "review_required"
        }),
        expect.objectContaining({
          entityId: "sg_oceansx_weather_rainfall_licensed",
          targetObjectTypeId: "WeatherObservation",
          status: "review_required"
        })
      ]
    });
  });

  it("preserves multiple governed Pipeline bindings for one object type", () => {
    const preview = parseOntologyBlueprintImport(trafficExtensionText, { projectId });
    expect(preview.summary).toMatchObject({
      objects: 1,
      sources: 4,
      deployedSources: 4,
      preparedSources: 0,
      sourceRows: 6529
    });
    expect(preview.draft.payload).toMatchObject({
      blueprintVersion: "2026-07-21.3",
      objectTypes: [expect.objectContaining({
        id: "PortTrafficStatistic",
        dataSources: [
          `dataset:${projectId}:sg-maritime-data-pipeline`,
          `dataset:${projectId}:project-singapore-maritime-operations-english-86949451-data-pipeline-a51be4dc`
        ],
        sourceBlueprint: expect.objectContaining({ outputName: "sg_mpa_port_traffic_statistics_20260720" })
      })],
      sourceMappings: expect.arrayContaining([
        expect.objectContaining({ entityId: "sg_mpa_port_traffic_statistics_20260720", rowCount: 5398 }),
        expect.objectContaining({ entityId: "sg_mpa_registered_vessels_monthly_official", rowCount: 377 }),
        expect.objectContaining({ entityId: "sg_mpa_container_throughput_monthly_official", rowCount: 377 }),
        expect.objectContaining({ entityId: "sg_mpa_bunker_sales_monthly_official", rowCount: 377 })
      ])
    });
    expect((preview.draft.payload.dataSources as unknown[])).toHaveLength(2);
  });

  it("accepts licensed OCEANS-X outputs as governed Vessel and PortCall bindings", () => {
    const preview = parseOntologyBlueprintImport(oceansXArrivalsText, { projectId });

    expect(preview.summary).toMatchObject({
      objects: 2,
      createdObjects: 2,
      properties: 37,
      links: 1,
      sources: 2,
      deployedSources: 2,
      preparedSources: 0,
      sourceRows: 172
    });
    expect(preview.draft.payload).toMatchObject({
      blueprintVersion: "2026-07-22.3",
      objectTypes: expect.arrayContaining([
        expect.objectContaining({
          id: "Vessel",
          sourceBlueprint: expect.objectContaining({ dataClass: "licensed" })
        }),
        expect.objectContaining({
          id: "PortCall",
          sourceBlueprint: expect.objectContaining({ dataClass: "licensed" })
        })
      ]),
      sourceMappings: expect.arrayContaining([
        expect.objectContaining({ id: "sg_oceansx_vessels_official:Vessel", rowCount: 84 }),
        expect.objectContaining({ id: "sg_oceansx_arrived_port_calls_official:PortCall", rowCount: 88 })
      ]),
      links: [expect.objectContaining({ id: "portcall-vessel" })]
    });
  });

  it("rejects foreign projects and dangling relationship properties", () => {
    expect(() => parseOntologyBlueprintImport(blueprintText, { projectId: "another-project" }))
      .toThrow(`belongs to project ${projectId}`);
    const parsed = JSON.parse(blueprintText) as { links: Array<Record<string, unknown>> };
    parsed.links[0].sourceProperty = "missingProperty";
    expect(() => parseOntologyBlueprintImport(JSON.stringify(parsed), { projectId }))
      .toThrow("unknown source property PortCall.missingProperty");
  });
});

function readOntologyBlueprint(fileName: string): string {
  return readFileSync(fileURLToPath(new URL(
    `./__fixtures__/${fileName}`,
    import.meta.url
  )), "utf8");
}
