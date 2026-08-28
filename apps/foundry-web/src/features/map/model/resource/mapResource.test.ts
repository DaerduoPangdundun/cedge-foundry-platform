import { describe, expect, it } from "vitest";
import {
  MAP_RESOURCE_TYPE,
  mapResourceBinding,
  readRecentMapResourceId,
  recentMapResourceStorageKey,
  savedMapResourceUrl,
  savedMapState,
  savedMapStateNeedsMigration,
  selectRestorableMapResource,
  writeRecentMapResourceId
} from "./mapResource";

describe("map resource state", () => {
  it("restores a time-series color source as a reference without derived values", () => {
    const state = savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [{
          id: "layer-ponds",
          objectTypeId: "Pond",
          name: "Ponds",
          visible: true,
          locked: false,
          color: "#2d72d2",
          style: {
            opacity: 1,
            displays: [{
              id: "pond-position",
              type: "circle",
              visible: true,
              radius: 7,
              radiusStyle: {
                mode: "value",
                valueSource: { type: "time-series", propertyId: "oxygen" },
                mapping: "scaled",
                inputMin: 0,
                inputMax: 10,
                outputMin: 2,
                outputMax: 12
              },
              geometrySource: { type: "geopoint", bindingId: "position" }
            }],
            color: {
              mode: "continuous",
              valueSource: { type: "time-series", propertyId: "oxygen" },
              domainMode: "automatic",
              min: 0,
              max: 10,
              startColor: "#2d72d2",
              endColor: "#f29d49"
            }
          }
        }]
      }
    });

    expect(state?.layers[0]?.style?.color).toEqual({
      mode: "continuous",
      valueSource: { type: "time-series", propertyId: "oxygen" },
      domainMode: "automatic",
      min: 0,
      max: 10,
      startColor: "#2d72d2",
      endColor: "#f29d49"
    });
    expect(state?.layers[0]?.style?.displays[0]).toMatchObject({
      radiusStyle: {
        mode: "value",
        valueSource: { type: "time-series", propertyId: "oxygen" },
        mapping: "scaled",
        inputMin: 0,
        inputMax: 10,
        outputMin: 2,
        outputMax: 12
      }
    });
    expect(JSON.stringify(state)).not.toContain("valuesByObjectId");
  });

  it("ignores an unsupported recent map and selects a restorable resource", () => {
    const current = {
      resourceId: "map-current",
      metadata: {
        mapState: {
          schemaVersion: 3,
          viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
          layers: []
        }
      }
    };
    const legacy = {
      resourceId: "map-legacy",
      metadata: {
        mapState: {
          ...current.metadata.mapState,
          schemaVersion: 99
        }
      }
    };

    expect(selectRestorableMapResource(
      [current, legacy],
      legacy.resourceId
    )?.resourceId).toBe(current.resourceId);
  });

  it("reads only versioned valid map configuration", () => {
    expect(savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [
          {
            id: "layer-vessels",
            objectTypeId: "Vessel",
            name: "Vessels near port",
            visible: true,
            locked: true,
            color: "#2d72d2",
            style: {
              opacity: 0,
              opacityStyle: {
                mode: "time",
                activeOpacity: 0.95,
                inactiveOpacity: 0.1,
                activeBufferSeconds: 30,
                fadeDurationSeconds: 120,
                hideUntilOccurred: true
              },
              displays: [{
                id: "icon-1",
                type: "icon",
                visible: true,
                radius: 32,
                radiusStyle: {
                  mode: "value",
                  valueSource: { type: "property", propertyId: "speed" },
                  mapping: "scaled",
                  inputMin: 0,
                  inputMax: 20,
                  outputMin: 3,
                  outputMax: 18
                },
                shape: "triangle",
                zoom: { min: 5, max: 15 },
                loadingMethod: "tile",
                label: {
                  visible: true,
                  propertyId: "vesselName",
                  zoom: { min: 10, max: 20 }
                }
              }],
              color: {
                mode: "continuous",
                valueSource: { type: "property", propertyId: "speed" },
                min: 0,
                max: 20,
                startColor: "#2d72d2",
                endColor: "#f29d49"
              },
              computedFields: [{
                id: "recommended-speed",
                valueSource: {
                  type: "function",
                  functionId: "recommended-speed",
                  version: "1.0.0",
                  objectInputId: "vessels",
                  outputId: "speedByVessel",
                  identityPath: "objectId"
                }
              }],
              legend: {
                visible: false,
                hiddenEntryIds: ["color", "", "radius:icon-1", "color"]
              }
            },
            includedObjectIds: ["vessel-1", "", "vessel-1", "vessel-2"],
            excludedObjectIds: ["removed-vessel", "", "removed-vessel"]
          },
          { objectTypeId: "", visible: true, color: "#fff" }
        ],
        overlays: [
          {
            projectId: "project-one",
            resourceId: "shipping-overlay",
            visible: false,
            opacity: 1.4
          },
          { projectId: "", resourceId: "invalid", visible: true, opacity: 0.5 }
        ],
        drawings: [
          { id: "zone-1", shape: "rectangle", coordinates: [[103.8, 1.2], [103.9, 1.3]] },
          {
            id: "function-edge-1",
            shape: "line",
            coordinates: [[103.8, 1.2], [103.9, 1.3]],
            searchAroundEdge: {
              source: { objectTypeId: "Vessel", objectId: "vessel-1" },
              target: { objectTypeId: "Port", objectId: "port-1" },
              intermediaries: [{ objectTypeId: "Route", objectId: "route-1" }]
            }
          },
          { id: "", coordinates: [[103.8, 1.2], [103.9, 1.2], [103.9, 1.3]] }
        ],
        annotations: [
          {
            id: "annotation-1",
            shape: "text",
            coordinates: [[103.8, 1.3]],
            title: "Harbour note",
            notes: "Review this location",
            style: {
              color: "#2d72d2",
              fillOpacity: 0.25,
              lineWidth: 4,
              lineDash: "dashed",
              textSize: 18,
              showLocationDot: false
            }
          },
          {
            id: "annotation-invalid",
            shape: "text",
            coordinates: [[103.8, 95]],
            title: "",
            notes: ""
          },
          {
            id: "annotation-invalid-style",
            shape: "text",
            coordinates: [[103.8, 1.3]],
            title: "",
            notes: "",
            style: {
              color: "#2d72d2",
              fillOpacity: 0.25,
              lineWidth: 4,
              lineDash: "dots",
              textSize: 18,
              showLocationDot: false
            }
          }
        ]
      }
    })).toEqual({
      schemaVersion: 3,
      viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
      layers: [{
        id: "layer-vessels",
        objectTypeId: "Vessel",
        name: "Vessels near port",
        visible: true,
        locked: true,
        color: "#2d72d2",
        style: {
          opacity: 0.1,
          opacityStyle: {
            mode: "time",
            activeOpacity: 0.95,
            inactiveOpacity: 0.1,
            activeBufferSeconds: 30,
            fadeDurationSeconds: 120,
            hideUntilOccurred: true
          },
          displays: [{
            id: "icon-1",
            type: "icon",
            visible: true,
            radius: 24,
            radiusStyle: {
              mode: "value",
              valueSource: { type: "property", propertyId: "speed" },
              mapping: "scaled",
              inputMin: 0,
              inputMax: 20,
              outputMin: 3,
              outputMax: 18
            },
            shape: "none",
            iconSource: { type: "fixed", icon: "arrow-up" },
            zoom: { min: 5, max: 15 },
            loadingMethod: "tile",
            label: {
              visibility: "always",
              presentation: "minimal",
              rows: [{
                type: "property",
                propertyId: "vesselName"
              }],
              enableHeader: false,
              showMissingData: false,
              zoom: { min: 10, max: 20 }
            }
          }],
          color: {
            mode: "continuous",
            valueSource: { type: "property", propertyId: "speed" },
            min: 0,
            max: 20,
            startColor: "#2d72d2",
            endColor: "#f29d49"
          },
          computedFields: [{
            id: "recommended-speed",
            valueSource: {
              type: "function",
              functionId: "recommended-speed",
              version: "1.0.0",
              objectInputId: "vessels",
              outputId: "speedByVessel",
              identityPath: "objectId"
            }
          }],
          legend: {
            visible: false,
            hiddenEntryIds: ["color", "radius:icon-1"]
          }
        },
        includedObjectIds: ["vessel-1", "vessel-2"],
        excludedObjectIds: ["removed-vessel"]
      }],
      overlays: [{
        projectId: "project-one",
        resourceId: "shipping-overlay",
        visible: false,
        opacity: 1
      }],
      drawings: [
        { id: "zone-1", shape: "rectangle", coordinates: [[103.8, 1.2], [103.9, 1.3]] },
        {
          id: "function-edge-1",
          shape: "line",
          coordinates: [[103.8, 1.2], [103.9, 1.3]],
          searchAroundEdge: {
            source: { objectTypeId: "Vessel", objectId: "vessel-1" },
            target: { objectTypeId: "Port", objectId: "port-1" },
            intermediaries: [{ objectTypeId: "Route", objectId: "route-1" }]
          }
        }
      ],
      annotations: [{
        id: "annotation-1",
        shape: "text",
        coordinates: [[103.8, 1.3]],
        title: "Harbour note",
        notes: "Review this location",
        style: {
          visible: true,
          color: "#2d72d2",
          fillOpacity: 0.25,
          fillPolygons: true,
          lineWidth: 4,
          lineDash: "dashed",
          lineMeasurement: "none",
          polygonPerimeterMeasurement: "none",
          polygonAreaMeasurement: false,
          textSize: 18,
          textOutlineColor: "#ffffff",
          textValue: "title",
          showLocationDot: false,
          showTooltips: true
        }
      }],
      settings: {
        timeZone: "local",
        timeFormat: "local",
        pollingIntervalSeconds: 20,
        timeSeriesBuckets: 200,
        theme: "light",
        basemap: "none",
        experimentalLabels: false
      }
    });
    expect(savedMapState({ mapState: { schemaVersion: 99 } })).toBeNull();
  });

  it("migrates legacy schema version 1 maps to the current contract", () => {
    const metadata = {
      mapState: {
        schemaVersion: 1,
        viewport: {
          zoom: 10.110446479219593,
          latitude: 1.3777134996244627,
          longitude: 103.73624863920645
        },
        layers: [{
          objectTypeId: "MaritimeReportingPoint",
          name: "Maritime reporting point",
          visible: true,
          color: "#2d72d2",
          style: { radius: 7, opacity: 0.92 },
          excludedObjectIds: []
        }],
        drawings: []
      }
    };

    expect(savedMapState(metadata)).toMatchObject({
      schemaVersion: 3,
      viewport: {
        zoom: 10.110446479219593,
        latitude: 1.3777134996244627,
        longitude: 103.73624863920645
      },
      layers: [{
        id: "legacy-map-layer-0-MaritimeReportingPoint",
        objectTypeId: "MaritimeReportingPoint",
        name: "Maritime reporting point",
        visible: true,
        locked: false,
        color: "#2d72d2"
      }],
      drawings: [],
      annotations: [],
      settings: {
        timeZone: "local",
        timeFormat: "local",
        pollingIntervalSeconds: 20,
        timeSeriesBuckets: 200,
        theme: "light",
        basemap: "none",
        experimentalLabels: false
      }
    });
    expect(savedMapStateNeedsMigration(metadata)).toBe(true);
    expect(savedMapStateNeedsMigration({
      mapState: { ...metadata.mapState, schemaVersion: 99 }
    })).toBe(false);
  });

  it("accepts the current schema when optional drawings are absent", () => {
    const currentState = savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: []
      }
    });
    expect(currentState?.drawings).toEqual([]);
    expect(currentState?.settings).toEqual({
      timeZone: "local",
      timeFormat: "local",
      pollingIntervalSeconds: 20,
      timeSeriesBuckets: 200,
      theme: "light",
      basemap: "none",
      experimentalLabels: false
    });
    expect(currentState?.time).toBeUndefined();
  });

  it("restores only valid official categorical color mapping metadata", () => {
    const state = savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [{
          id: "layer-vessels",
          objectTypeId: "Vessel",
          name: "Vessels",
          visible: true,
          locked: false,
          color: "#2d72d2",
          style: {
            opacity: 1,
            displays: [{
              id: "circle-1",
              type: "circle",
              visible: true,
              radius: 7
            }],
            color: {
              mode: "categorical",
              valueSource: { type: "property", propertyId: "vesselType" },
              mapping: "manual",
              manualColors: {
                Cargo: "#123456",
                Tanker: "red",
                "": "#ffffff"
              }
            }
          },
          includedObjectIds: [],
          excludedObjectIds: []
        }],
        overlays: [],
        drawings: [],
        annotations: []
      }
    });

    expect(state?.layers[0]?.style?.color).toEqual({
      mode: "categorical",
      valueSource: { type: "property", propertyId: "vesselType" },
      mapping: "manual",
      manualColors: { Cargo: "#123456" }
    });
  });

  it("restores only valid map-level saved style snapshots", () => {
    const state = savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [],
        savedStyles: [{
          id: "style-speed",
          name: "Speed",
          layers: [{
            layerId: "fleet",
            color: "#d9822b",
            style: {
              opacity: 0.8,
              displays: [{
                id: "circle-1",
                type: "circle",
                visible: true,
                radius: 12
              }]
            }
          }]
        }, {
          id: "",
          name: "Invalid",
          layers: []
        }],
        activeSavedStyleId: "style-speed"
      }
    });

    expect(state?.activeSavedStyleId).toBe("style-speed");
    expect(state?.savedStyles).toEqual([{
      id: "style-speed",
      name: "Speed",
      layers: [{
        layerId: "fleet",
        color: "#d9822b",
        style: {
          opacity: 0.8,
          displays: [{
            id: "circle-1",
            type: "circle",
            visible: true,
            radius: 12,
            zoom: undefined
          }],
          color: { mode: "fixed" }
        }
      }]
    }]);
  });

  it("parses per-map time display settings and forces UTC to 24-hour time", () => {
    const state = savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [],
        settings: {
          timeZone: "utc",
          timeFormat: "12-hour",
          pollingIntervalSeconds: 45,
          timeSeriesBuckets: 350,
          basemap: "platform-dark"
        }
      }
    });
    expect(state?.settings).toEqual({
      timeZone: "utc",
      timeFormat: "24-hour",
      pollingIntervalSeconds: 45,
      timeSeriesBuckets: 350,
      theme: "light",
      basemap: "platform-dark",
      experimentalLabels: false
    });
    expect(savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [],
        settings: {
          timeZone: "Asia/Singapore",
          timeFormat: "24-hour",
          pollingIntervalSeconds: 20,
          timeSeriesBuckets: 200
        }
      }
    })).toBeNull();
    expect(savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [],
        settings: {
          timeZone: "local",
          timeFormat: "24-hour",
          pollingIntervalSeconds: 0,
          timeSeriesBuckets: 200
        }
      }
    })).toBeNull();
    expect(savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [],
        settings: {
          timeZone: "local",
          timeFormat: "24-hour",
          pollingIntervalSeconds: 20,
          timeSeriesBuckets: 0
        }
      }
    })).toBeNull();
  });

  it("parses line segments without retaining unsupported loading declarations", () => {
    const state = savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [{
          id: "layer-voyage",
          objectTypeId: "Voyage",
          visible: true,
          locked: false,
          color: "#2d72d2",
          style: {
            opacity: 0.8,
            displays: [{
              id: "line-segment-1",
              type: "line-segment",
              visible: true,
              sourceBindingId: "origin",
              targetBindingId: "destination",
              width: 4,
              widthStyle: {
                mode: "value",
                valueSource: {
                  type: "function",
                  functionId: "route-width",
                  version: "1.0.0",
                  objectInputId: "routes",
                  outputId: "widthByRoute",
                  identityPath: "objectId",
                  argumentBindings: { threshold: "width-threshold" }
                },
                mapping: "scaled",
                inputMin: 0,
                inputMax: 100,
                outputMin: 1,
                outputMax: 10
              },
              strokeStyle: "dashed",
              arrows: true,
              zoom: { min: 3, max: 18 },
              loadingMethod: "object"
            }]
          }
        }],
        drawings: []
      }
    });
    expect(state?.layers[0]?.style?.displays[0]).toEqual({
      id: "line-segment-1",
      type: "line-segment",
      visible: true,
      sourceBindingId: "origin",
      targetBindingId: "destination",
      width: 4,
      widthStyle: {
        mode: "value",
        valueSource: {
          type: "function",
          functionId: "route-width",
          version: "1.0.0",
          objectInputId: "routes",
          outputId: "widthByRoute",
          identityPath: "objectId",
          argumentBindings: { threshold: "width-threshold" }
        },
        mapping: "scaled",
        inputMin: 0,
        inputMax: 100,
        outputMin: 1,
        outputMax: 10
      },
      strokeStyle: "dashed",
      arrows: true,
      zoom: { min: 3, max: 18 }
    });
  });

  it("persists only a versioned Function declaration for calculated colors", () => {
    const state = savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [{
          id: "layer-vessels",
          objectTypeId: "Vessel",
          name: "Vessels",
          visible: true,
          locked: false,
          color: "#2d72d2",
          style: {
            opacity: 1,
            displays: [{
              id: "circle-1",
              type: "circle",
              visible: true,
              radius: 7
            }],
            color: {
              mode: "continuous",
              valueSource: {
                type: "function",
                functionId: "recommended-speed",
                version: "1.0.0",
                objectInputId: "vessels",
                outputId: "speedByVessel",
                identityPath: "objectId",
                values: { "vessel-1": 12 }
              },
              min: 2,
              max: 30,
              startColor: "#2d72d2",
              endColor: "#f29d49"
            }
          },
          includedObjectIds: ["vessel-1"],
          excludedObjectIds: []
        }],
        overlays: [],
        drawings: [],
        annotations: []
      }
    });

    expect(state?.layers[0]?.style?.color).toEqual({
      mode: "continuous",
      valueSource: {
        type: "function",
        functionId: "recommended-speed",
        version: "1.0.0",
        objectInputId: "vessels",
        outputId: "speedByVessel",
        identityPath: "objectId"
      },
      min: 2,
      max: 30,
      startColor: "#2d72d2",
      endColor: "#f29d49"
    });
  });

  it("parses and bounds the v3 point clustering contract", () => {
    const state = savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [{
          id: "layer-vessels",
          objectTypeId: "Vessel",
          visible: true,
          locked: false,
          color: "#2d72d2",
          style: {
            opacity: 0.8,
            displays: [{
              id: "clustered-vessels",
              type: "circle",
              visible: true,
              radius: 8,
              cluster: {
                enabled: true,
                radius: 500,
                maxZoom: -4,
                aggregation: "average",
                propertyId: "speed",
                colorByValue: true,
                radiusByValue: false
              }
            }]
          }
        }],
        drawings: []
      }
    });
    expect(state?.layers[0]?.style?.displays[0]).toMatchObject({
      id: "clustered-vessels",
      type: "circle",
      cluster: {
        enabled: true,
        radius: 100,
        maxZoom: 0,
        aggregation: "average",
        propertyId: "speed",
        colorByValue: true,
        radiusByValue: false
      }
    });
  });

  it("persists only declared system Choropleth expression inputs", () => {
    const state = savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [{
          id: "port-calls",
          objectTypeId: "PortCall",
          visible: true,
          locked: false,
          color: "#2d72d2",
          style: {
            opacity: 1,
            displays: [{
              id: "tonnage-density",
              type: "choropleth",
              visible: true,
              regionPropertyId: "countryCode",
              regionObjectTypeId: "CountryRegion",
              regionIdentityPropertyId: "isoCode",
              regionShapeBindingId: "boundary",
              value: {
                kind: "expression",
                aggregations: [{
                  id: "tonnage",
                  metric: { operation: "sum", propertyId: "grossTonnage" }
                }],
                regionProperties: [{ id: "area", propertyId: "areaSquareKm" }],
                expression: {
                  kind: "operator",
                  operator: "divide",
                  args: [
                    { kind: "input", path: "aggregations.tonnage" },
                    { kind: "input", path: "region.area" }
                  ]
                }
              }
            }]
          }
        }]
      }
    });
    expect(state?.layers[0]?.style?.displays[0]).toMatchObject({
      type: "choropleth",
      value: {
        kind: "expression",
        aggregations: [{ id: "tonnage" }],
        regionProperties: [{ id: "area", propertyId: "areaSquareKm" }]
      }
    });
  });

  it("reads an optional time configuration without changing the schema version", () => {
    expect(savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [],
        time: {
          timelineOpen: true,
          latest: false,
          selectedTime: "2026-07-25T05:30:00.000Z",
          rangeStart: "2026-07-25T04:00:00.000Z",
          rangeEnd: "2026-07-25T06:00:00.000Z",
          filterStart: "2026-07-25T05:00:00.000Z",
          filterEnd: "2026-07-25T05:45:00.000Z"
        }
      }
    })?.time).toEqual({
      timelineOpen: true,
      latest: false,
      selectedTime: "2026-07-25T05:30:00.000Z",
      rangeStart: "2026-07-25T04:00:00.000Z",
      rangeEnd: "2026-07-25T06:00:00.000Z",
      filterStart: "2026-07-25T05:00:00.000Z",
      filterEnd: "2026-07-25T05:45:00.000Z"
    });
    expect(savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [],
        time: {
          timelineOpen: true,
          latest: false,
          selectedTime: "not-a-date"
        }
      }
    })?.time).toBeUndefined();
  });

  it("preserves an explicitly empty included object set", () => {
    expect(savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [{
          id: "layer-vessels-empty",
          objectTypeId: "Vessel",
          visible: true,
          color: "#2d72d2",
          includedObjectIds: []
        }]
      }
    })?.layers[0]?.includedObjectIds).toEqual([]);
  });

  it("parses only the explicit v3 track display contract", () => {
    expect(savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [{
          id: "layer-vessel-tracks",
          objectTypeId: "Vessel",
          visible: true,
          locked: false,
          color: "#2d72d2",
          style: {
            opacity: 0.9,
            displays: [{
              id: "track-line-1",
              type: "track-line",
              visible: true,
              trackBindingId: "reported-track",
              interpolationMode: "last-known",
              maxTimeGapSeconds: 900,
              width: 3,
              radius: 4,
              strokeStyle: "dashed",
              color: {
                mode: "time-series",
                propertyId: "speed",
                min: 0,
                max: 20,
                startColor: "#000000",
                endColor: "#ffffff"
              },
              zoom: { min: 3, max: 18 }
            }]
          }
        }]
      }
    })?.layers[0]?.style?.displays[0]).toEqual({
      id: "track-line-1",
      type: "track-line",
      visible: true,
      trackBindingId: "reported-track",
      interpolationMode: "last-known",
      maxTimeGapSeconds: 900,
      width: 3,
      radius: 4,
      strokeStyle: "dashed",
      color: {
        mode: "time-series",
        propertyId: "speed",
        min: 0,
        max: 20,
        startColor: "#000000",
        endColor: "#ffffff"
      },
      zoom: { min: 3, max: 18 }
    });
    expect(savedMapState({
      mapState: {
        schemaVersion: 2,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: []
      }
    })).toBeNull();
  });

  it("migrates the legacy current-track-position display to an official track-backed icon", () => {
    expect(savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [{
          id: "layer-vessel-current-positions",
          objectTypeId: "Vessel",
          visible: true,
          locked: false,
          color: "#2d72d2",
          style: {
            opacity: 0.9,
            displays: [{
              id: "track-marker-1",
              type: "track-marker",
              visible: true,
              trackBindingId: "reported-track",
              interpolationMode: "linear",
              maxTimeGapSeconds: 900,
              width: 2,
              radius: 8,
              zoom: { min: 3, max: 18 }
            }]
          }
        }]
      }
    })?.layers[0]?.style?.displays[0]).toMatchObject({
      id: "icon-1",
      type: "icon",
      radius: 8,
      geometrySource: {
        type: "track",
        bindingId: "reported-track",
        interpolationMode: "linear",
        maxTimeGapSeconds: 900
      },
      rotation: { mode: "automatic" }
    });
  });

  it("persists an official track-backed heatmap geometry source", () => {
    expect(savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [{
          id: "layer-vessel-density",
          objectTypeId: "Vessel",
          visible: true,
          locked: false,
          color: "#2d72d2",
          style: {
            opacity: 0.9,
            displays: [{
              id: "heatmap-1",
              type: "heatmap",
              visible: true,
              intensity: 1.5,
              radius: 32,
              geometrySource: {
                type: "track",
                bindingId: "reported-track",
                interpolationMode: "last-known",
                maxTimeGapSeconds: 900
              },
              weightPropertyId: "cargoWeight",
              zoom: { min: 3, max: 18 }
            }]
          }
        }]
      }
    })?.layers[0]?.style?.displays[0]).toEqual({
      id: "heatmap-1",
      type: "heatmap",
      visible: true,
      intensity: 1.5,
      radius: 32,
      geometrySource: {
        type: "track",
        bindingId: "reported-track",
        interpolationMode: "last-known",
        maxTimeGapSeconds: 900
      },
      weightPropertyId: "cargoWeight",
      zoom: { min: 3, max: 18 }
    });
  });

  it("parses the explicit v3 geoshape display contract", () => {
    expect(savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [{
          id: "layer-port-zones",
          objectTypeId: "PortZone",
          visible: true,
          locked: false,
          color: "#2d72d2",
          style: {
            opacity: 0.8,
            displays: [{
              id: "geoshape-1",
              type: "geoshape",
              visible: true,
              shapeBindingId: "boundary-shape",
              width: 4,
              strokeStyle: "dashed",
              fill: false,
              zoom: { min: 4, max: 16 },
              loadingMethod: "object"
            }]
          }
        }]
      }
    })?.layers[0]?.style?.displays[0]).toEqual({
      id: "geoshape-1",
      type: "geoshape",
      visible: true,
      shapeBindingId: "boundary-shape",
      width: 4,
      strokeStyle: "dashed",
      fill: false,
      zoom: { min: 4, max: 16 },
      loadingMethod: "object"
    });
  });

  it("rejects drawings that do not use the current explicit shape contract", () => {
    expect(savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [],
        drawings: [{
          id: "legacy-zone",
          coordinates: [[103.8, 1.2], [103.9, 1.2], [103.9, 1.3]]
        }]
      }
    })?.drawings).toEqual([]);
  });

  it("restores function Search Around edge and measure metadata", () => {
    expect(savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [],
        drawings: [],
        annotations: [],
        searchAround: {
          edges: [{
            id: "edge-one",
            source: { objectTypeId: "Vessel", objectId: "vessel-one" },
            target: { objectTypeId: "Port", objectId: "port-one" },
            intermediaries: [{ objectTypeId: "Route", objectId: "route-one" }]
          }],
          measures: [{
            measureId: "speed",
            objects: [{ objectTypeId: "Vessel", objectId: "vessel-one" }]
          }]
        }
      }
    })?.searchAround).toEqual({
      edges: [{
        id: "edge-one",
        source: { objectTypeId: "Vessel", objectId: "vessel-one" },
        target: { objectTypeId: "Port", objectId: "port-one" },
        intermediaries: [{ objectTypeId: "Route", objectId: "route-one" }]
      }],
      measures: [{
        measureId: "speed",
        objects: [{ objectTypeId: "Vessel", objectId: "vessel-one" }]
      }]
    });
  });

  it("reads a runtime map binding without inventing scope", () => {
    expect(mapResourceBinding("?projectId=p1&resourceId=m1&resourceName=Port%20map&resourceType=runtime-map")).toEqual({
      projectId: "p1",
      resourceId: "m1",
      resourceName: "Port map",
      resourceType: MAP_RESOURCE_TYPE
    });
    expect(mapResourceBinding(
      "?resourceId=m1&resourceType=runtime-map",
      "project-from-workspace"
    )).toMatchObject({
      projectId: "project-from-workspace",
      resourceId: "m1",
      resourceType: MAP_RESOURCE_TYPE
    });
    expect(mapResourceBinding(
      "?projectId=p1&resourceId=m1"
    )).toMatchObject({
      projectId: "p1",
      resourceId: "m1",
      resourceType: MAP_RESOURCE_TYPE
    });
    expect(mapResourceBinding("")).toMatchObject({
      projectId: undefined,
      resourceId: undefined,
      resourceType: undefined
    });
  });

  it("builds a standalone map resource URL and removes Workshop context", () => {
    expect(savedMapResourceUrl(
      "http://localhost/foundry/?section=map&projectId=p1&applicationId=workshop%3Aone&workshopAppId=one",
      {
        resourceId: "map-one",
        projectId: "p1",
        name: "Port map",
        kind: "workspace",
        resourceType: MAP_RESOURCE_TYPE,
        status: "active",
        icon: "map",
        createdAt: "2026-01-01",
        createdBy: "user",
        updatedAt: "2026-01-01",
        updatedBy: "user",
        tags: []
      }
    )).toBe("/foundry/?section=map&projectId=p1&resourceId=map-one&resourceType=runtime-map&resourceName=Port+map");
  });

  it("stores only the recent saved-map pointer per project", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      }
    };

    writeRecentMapResourceId(storage, "project-one", "map-one");

    expect(recentMapResourceStorageKey("project-one")).toBe(
      "foundry.map.recent-resource:project-one"
    );
    expect(readRecentMapResourceId(storage, "project-one")).toBe("map-one");
    expect(readRecentMapResourceId(storage, "project-two")).toBeUndefined();
  });

});

