import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { WorkshopDraftPayload } from "#shared/workshop";
import { validateWorkshopPublishPayload } from "./workshop_publish_validation.js";
import type { PlatformLogicService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";

describe("canonical Workshop Map publish validation", () => {
  it("accepts governed antimeridian, Shape editing, and spatial search configuration", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapDrawing = {
      enabled: true,
      shapes: ["point", "line", "polygon", "rectangle", "circle"],
      color: "#2d72d2",
      opacity: 0.35,
      outputType: "geojson_feature",
      singleDrawMode: true,
      splitOnAntimeridian: true,
      shapeBasedSelectionEnabled: true,
      shapeEditingEnabled: true,
      geospatialObjectSearchEnabled: true,
      trackSearchEnabled: true,
      trackBreadcrumbFilterEnabled: true,
      measurements: { enabled: true, line: "total", polygonPerimeter: "segments", polygonArea: true },
      clearShapesAfterOperation: true
    };
    map.configuration.mapViewportBoundsBinding = "text-widget:viewport-bounds";

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, true);
    assert.equal(validation.summary.errors, 0);
  });

  it("rejects malformed antimeridian, Shape editing, spatial search, and viewport bindings", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapDrawing = {
      enabled: true,
      shapes: ["triangle"],
      color: "red",
      opacity: 2,
      outputType: "svg",
      singleDrawMode: "yes",
      splitOnAntimeridian: "yes",
      shapeBasedSelectionEnabled: "yes",
      shapeEditingEnabled: 1,
      geospatialObjectSearchEnabled: "yes",
      trackSearchEnabled: "yes",
      trackBreadcrumbFilterEnabled: "yes"
    };
    map.configuration.mapViewportBoundsBinding = "text-widget:missing";

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, false);
    assert.ok(validation.issues.some((issue) => (
      issue.message.includes("antimeridian splitting setting must be a boolean")
    )));
    assert.ok(validation.issues.some((issue) => (
      issue.message.includes("Shape editing setting must be a boolean")
    )));
    assert.ok(validation.issues.some((issue) => (
      issue.message.includes("geospatial object search setting must be a boolean")
    )));
    assert.ok(validation.issues.some((issue) => (
      issue.message.includes("viewport bounds references an unknown text input widget")
    )));
    assert.ok(validation.issues.some((issue) => issue.message.includes("unsupported shape")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("hexadecimal color")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("opacity must be between")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("output type is unsupported")));
  });

  it("rejects malformed local Map interface switches", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapShowLayersPanel = "yes";
    map.configuration.mapLegendCollapsed = "yes";
    map.configuration.mapLegendPanelSize = "wide";
    map.configuration.mapShowBaseLayerPicker = 1;
    map.configuration.mapBasemap = "satellite";
    map.configuration.mapViewportAutoZoom = "selected";
    map.configuration.mapViewportAutoZoomOnlyWhenOutside = "yes";
    map.configuration.mapInitialLongitude = 181;

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, false);
    for (const property of [
      "mapShowLayersPanel",
      "mapLegendCollapsed",
      "mapLegendPanelSize",
      "mapShowBaseLayerPicker",
      "mapBasemap",
      "mapViewportAutoZoom",
      "mapViewportAutoZoomOnlyWhenOutside"
    ]) {
      assert.ok(
        validation.issues.some((issue) => issue.message === `Configuration ${property} is invalid for map.`),
        JSON.stringify(validation.issues)
      );
    }
  });

  it("rejects malformed experimental label placement", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapExperimentalLabels = "yes";

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, false);
    assert.ok(validation.issues.some((issue) => (
      issue.message.includes("Configuration mapExperimentalLabels is invalid for map")
    )));
  });

  it("accepts the official Timeline configuration contract", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration = {
      ...map.configuration,
      timelineEnabled: true,
      allowSelectedTimeChange: true,
      allowLiveModeToggle: true,
      openTimelineByDefault: true,
      timeZone: "utc",
      timeFormat: "24-hour"
    };

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, true);
    assert.equal(validation.summary.errors, 0);
  });

  it("accepts an active project Map Template with canonical variable bindings", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration = {
      ...map.configuration,
      mapLayerConfigurationMode: "template",
      mapTemplateProjectId: "project-1",
      mapTemplateResourceId: "operations-template",
      mapTemplateParameterBindings: { vessels: "vessels" },
      mapOverrideResourceVariableId: "viewport-value",
      mapTemplateRefreshVariableId: "vessels",
      mapShowTemplateLayersPanel: true,
      mapShowHistogram: true,
      mapShowTimelinePanel: true,
      mapEnableClipboardExport: true,
      mapSavingEnabled: true,
      mapShowResourceDialog: false,
      mapDefaultResourceName: "Operations Map"
    };

    const validation = await validateWorkshopPublishPayload(payload, {
      projectId: "project-1",
      projects: projectService({
        projectId: "project-1",
        resourceId: "operations-template",
        resourceType: "runtime-map-template",
        status: "active"
      })
    });

    assert.equal(validation.ok, true, JSON.stringify(validation.issues, null, 2));
    assert.ok(!validation.issues.some((issue) => (
      issue.message.includes("Map Template resource service")
    )));
  });

  it("rejects cross-project or malformed Map Template configuration", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration = {
      ...map.configuration,
      mapLayerConfigurationMode: "template",
      mapTemplateProjectId: "other-project",
      mapTemplateResourceId: "operations-template",
      mapTemplateParameterBindings: { vessels: "missing-variable" },
      mapOverrideResourceVariableId: "vessels",
      mapTemplateRefreshVariableId: "missing-variable",
      mapShowHistogram: true,
      mapSavingEnabled: true,
      mapShowResourceDialog: false
    };

    const validation = await validateWorkshopPublishPayload(payload, {
      projectId: "project-1",
      projects: projectService({
        projectId: "project-1",
        resourceId: "operations-template",
        resourceType: "runtime-map-template",
        status: "draft"
      })
    });

    assert.equal(validation.ok, false);
    assert.ok(validation.issues.some((issue) => issue.message.includes("belong to the Workshop project")), JSON.stringify(validation.issues, null, 2));
    assert.ok(validation.issues.some((issue) => issue.message.includes("existing Workshop variables")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("Override Map RID")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("default resource name")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("active template")));
  });

  it("accepts shared opacity, governed property tooltips, and geometry legend controls", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapObjectLayers = [{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      opacity: 0.45,
      colorStyle: {
        mode: "categorical",
        propertyId: "status",
        mapping: "manual",
        manualColors: { Active: "#00a396" }
      },
      tooltipPropertyIds: ["name", "status"],
      displays: [{
        id: "position",
        kind: "point",
        visible: true,
        legendVisible: false
      }]
    }];

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, true, JSON.stringify(validation.issues, null, 2));
  });

  it("accepts governed opacity by time and rejects malformed or Tile-loaded settings", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapObjectLayers = [{
      id: "events",
      inputObjectSetVariableId: "vessels",
      opacity: 0.8,
      opacityStyle: {
        mode: "time",
        activeOpacity: 1,
        inactiveOpacity: 0.15,
        activeBufferSeconds: 60,
        fadeDurationSeconds: 300,
        hideUntilOccurred: true
      },
      displays: [{ id: "position", kind: "point", loadingMethod: "auto" }]
    }];
    const accepted = await validateWorkshopPublishPayload(payload);
    assert.equal(accepted.ok, true, JSON.stringify(accepted.issues, null, 2));

    const layer = (map.configuration.mapObjectLayers as Array<Record<string, unknown>>)[0]!;
    const display = (layer.displays as Array<Record<string, unknown>>)[0]!;
    display.loadingMethod = "tile";
    const tileRejected = await validateWorkshopPublishPayload(payload);
    assert.ok(tileRejected.issues.some((issue) => issue.message.includes(
      "opacity by time requires Object or Auto loading"
    )));

    display.loadingMethod = "object";
    layer.opacityStyle = {
      mode: "time",
      activeOpacity: 2,
      inactiveOpacity: -1,
      activeBufferSeconds: -1,
      fadeDurationSeconds: 40_000_000,
      hideUntilOccurred: "yes"
    };
    const malformed = await validateWorkshopPublishPayload(payload);
    assert.equal(malformed.ok, false);
    assert.ok(malformed.issues.some((issue) => issue.message.includes("active opacity")));
    assert.ok(malformed.issues.some((issue) => issue.message.includes("fade duration")));
    assert.ok(malformed.issues.some((issue) => issue.message.includes("hide-until-occurred")));
  });

  it("rejects Tile loading with labels or custom tooltips", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapObjectLayers = [{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      tooltipPropertyIds: ["status"],
      displays: [{
        id: "position",
        kind: "point",
        loadingMethod: "tile",
        label: {
          visibility: "hover",
          presentation: "minimal",
          enableHeader: false,
          showMissingData: false,
          rows: [{ type: "display-name" }]
        }
      }]
    }];

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, false);
    assert.ok(validation.issues.some((issue) => issue.message.includes(
      "labels and custom tooltips require Object or Auto loading"
    )), JSON.stringify(validation.issues, null, 2));
  });

  it("rejects Tile loading for unsupported geometry and malformed loading methods", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapObjectLayers = [{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      displays: [{
        id: "density",
        kind: "heatmap",
        loadingMethod: "tile",
        heatmap: { intensity: 1, radius: 24 }
      }, {
        id: "position",
        kind: "point",
        loadingMethod: "stream"
      }]
    }];

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, false);
    assert.ok(validation.issues.some((issue) => issue.message.includes(
      "Tile loading is supported only for point and geoshape displays"
    )), JSON.stringify(validation.issues, null, 2));
    assert.ok(validation.issues.some((issue) => issue.message.includes(
      "loading method is unsupported"
    )));
  });

  it("accepts the official object-array Function input contract", async () => {
    const payload = mapFunctionPayload();
    const definition = mapStyleFunction();
    definition.inputs[0] = {
      ...definition.inputs[0]!,
      type: "array",
      elementType: "object"
    };

    const validation = await validateWorkshopPublishPayload(payload, {
      projectId: "project-1",
      logic: logicService(definition)
    });

    assert.equal(validation.ok, true, JSON.stringify(validation.issues, null, 2));
  });

  it("accepts governed property, time-series, and Function label rows", async () => {
    const payload = mapFunctionPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    const layer = (map.configuration.mapObjectLayers as Array<Record<string, unknown>>)[0]!;
    const functionSource = (layer.colorStyle as Record<string, unknown>).valueSource;
    layer.displays = [{
      id: "position",
      kind: "point",
      label: {
        visibility: "always",
        presentation: "card",
        enableHeader: true,
        showMissingData: false,
        zoom: { min: 3, max: 20 },
        rows: [{ type: "display-name" }, {
          type: "property",
          propertyId: "status",
          displayName: "Status",
          showTitle: true
        }, {
          type: "series",
          propertyId: "speed"
        }, {
          type: "function",
          valueSource: functionSource
        }, {
          type: "linked-object-count",
          linkTypeId: "vessel-port",
          linkedObjectTypeId: "Port",
          direction: "outgoing"
        }]
      }
    }];

    const validation = await validateWorkshopPublishPayload(payload, {
      projectId: "project-1",
      logic: logicService(mapStyleFunction())
    });

    assert.equal(validation.ok, true, JSON.stringify(validation.issues, null, 2));
  });

  it("accepts rich layer tooltips and rejects invalid visibility or Tile loading", async () => {
    const payload = mapFunctionPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    const layer = (map.configuration.mapObjectLayers as Array<Record<string, unknown>>)[0]!;
    layer.displays = [{ id: "position", kind: "point", loadingMethod: "object" }];
    layer.tooltip = {
      visibility: "hover",
      presentation: "card",
      enableHeader: false,
      showMissingData: false,
      rows: [{ type: "property", propertyId: "status" }, {
        type: "series",
        propertyId: "speed"
      }, {
        type: "function",
        valueSource: {
          type: "function",
          functionId: "risk-style",
          version: "2.1.0",
          objectInputId: "objects",
          outputId: "riskByObject",
          identityPath: "objectId",
          argumentBindings: { threshold: "risk-threshold" }
        }
      }, {
        type: "linked-object-count",
        linkTypeId: "vessel-port",
        linkedObjectTypeId: "Port",
        direction: "outgoing"
      }]
    };
    const accepted = await validateWorkshopPublishPayload(payload, {
      projectId: "project-1",
      logic: logicService(mapStyleFunction())
    });
    assert.equal(accepted.ok, true, JSON.stringify(accepted.issues, null, 2));

    const display = (layer.displays as Array<Record<string, unknown>>)[0]!;
    display.loadingMethod = "tile";
    const tileRejected = await validateWorkshopPublishPayload(payload, {
      projectId: "project-1",
      logic: logicService(mapStyleFunction())
    });
    assert.ok(tileRejected.issues.some((issue) => issue.message.includes(
      "labels and custom tooltips require Object or Auto loading"
    )), JSON.stringify(tileRejected.issues, null, 2));

    display.loadingMethod = "object";
    (layer.tooltip as Record<string, unknown>).visibility = "always";
    const malformed = await validateWorkshopPublishPayload(payload, {
      projectId: "project-1",
      logic: logicService(mapStyleFunction())
    });
    assert.ok(malformed.issues.some((issue) => issue.message.includes(
      "tooltips must use hover visibility"
    )), JSON.stringify(malformed.issues, null, 2));
  });

  it("rejects malformed point label settings before publish", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapObjectLayers = [{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      displays: [{
        id: "position",
        kind: "point",
        labelPropertyId: "name",
        label: {
          visibility: "sometimes",
          presentation: "banner",
          enableHeader: "yes",
          showMissingData: 1,
          zoom: { min: 20, max: 10 },
          rows: [{ type: "property", propertyId: "" }, {
            type: "linked-object-count",
            linkTypeId: "",
            linkedObjectTypeId: "Port",
            direction: "sideways"
          }]
        }
      }]
    }];

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, false);
    assert.ok(validation.issues.some((issue) => issue.message.includes("label visibility")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("label presentation")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("label header setting")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("label zoom")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("legacy label property")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("linked-object count")));
  });

  it("rejects stale Function versions and missing required Workshop arguments", async () => {
    const stalePayload = mapFunctionPayload();
    const staleMap = stalePayload.widgets.find((widget) => widget.id === "map-1")!;
    const staleSource = ((staleMap.configuration.mapObjectLayers as Array<Record<string, unknown>>)[0]!
      .colorStyle as Record<string, unknown>).valueSource as Record<string, unknown>;
    staleSource.version = "2.0.0";

    const staleValidation = await validateWorkshopPublishPayload(stalePayload, {
      projectId: "project-1",
      logic: logicService(mapStyleFunction())
    });
    assert.equal(staleValidation.ok, false);
    assert.ok(staleValidation.issues.some((issue) => issue.message.includes(
      "current published Function version"
    )));

    const missingArgumentPayload = mapFunctionPayload();
    const missingMap = missingArgumentPayload.widgets.find((widget) => widget.id === "map-1")!;
    const missingSource = ((missingMap.configuration.mapObjectLayers as Array<Record<string, unknown>>)[0]!
      .colorStyle as Record<string, unknown>).valueSource as Record<string, unknown>;
    delete missingSource.argumentBindings;

    const missingValidation = await validateWorkshopPublishPayload(missingArgumentPayload, {
      projectId: "project-1",
      logic: logicService(mapStyleFunction())
    });
    assert.equal(missingValidation.ok, false);
    assert.ok(missingValidation.issues.some((issue) => issue.message.includes(
      "argument threshold requires a Workshop variable"
    )));
  });

  it("rejects malformed object-layer style and duplicate geometry identities", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapObjectLayers = [{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      opacity: -0.1,
      colorStyle: {
        mode: "continuous",
        propertyId: "",
        domainMode: "manual",
        min: 10,
        max: 5,
        startColor: "red",
        endColor: "#ffffff"
      },
      tooltipPropertyIds: ["name", "name", ""],
      displays: [{ id: "position", kind: "point", visible: "yes" }, {
        id: "position",
        kind: "point",
        legendVisible: 1
      }]
    }];

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, false);
    assert.ok(validation.issues.some((issue) => issue.message.includes("opacity must be between 0 and 1")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("color requires a valid Property, Function, or time-series source")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("Continuous Map colors require valid start and end colors")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("Manual Map color range requires a finite minimum below its maximum")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("tooltip property ids must be non-empty and unique")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("geometry display ids must be unique")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("geometry visibility setting must be a boolean")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("geometry legend visibility setting must be a boolean")));
  });

  it("rejects malformed categorical palettes and continuous range modes", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapObjectLayers = [{
      id: "categories",
      inputObjectSetVariableId: "vessels",
      colorStyle: {
        mode: "categorical",
        propertyId: "status",
        palette: ["#00a396", "#00A396", "blue"]
      },
      displays: [{ id: "position", kind: "point" }]
    }, {
      id: "continuous",
      inputObjectSetVariableId: "vessels",
      colorStyle: {
        mode: "continuous",
        propertyId: "speed",
        domainMode: "percentile",
        startColor: "#dcecff",
        endColor: "#0057b8"
      },
      displays: [{ id: "position", kind: "point" }]
    }];

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, false);
    assert.ok(validation.issues.some((issue) => issue.message.includes("palettes require unique six-digit hex colors")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("range mode is unsupported")));
  });

  it("rejects malformed property-driven point sizes", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapObjectLayers = [{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      displays: [{
        id: "position",
        kind: "point",
        sizeStyle: {
          mode: "property",
          propertyId: "",
          mapping: "logarithmic",
          domainMode: "manual",
          inputMin: 20,
          inputMax: 10,
          outputMin: 50,
          outputMax: 4
        }
      }]
    }];

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, false);
    assert.ok(validation.issues.some((issue) => issue.message.includes("size requires a valid Property, Function, or time-series source")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("size mapping is unsupported")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("size range requires a finite minimum")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("output sizes require an ordered range")));
  });

  it("accepts governed Function sources for color and point size", async () => {
    const payload = canonicalMapPayload();
    payload.variables.push({
      id: "risk-threshold",
      name: "Risk threshold",
      type: { kind: "numeric" },
      definition: { kind: "static", value: 50 }
    });
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    const valueSource = {
      type: "function",
      functionId: "risk-style",
      version: "2.1.0",
      objectInputId: "objects",
      outputId: "riskByObject",
      identityPath: "objectId",
      argumentBindings: { threshold: "risk-threshold" }
    };
    map.configuration.mapObjectLayers = [{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      colorStyle: {
        mode: "continuous",
        valueSource,
        domainMode: "manual",
        min: 0,
        max: 100,
        startColor: "#2d72d2",
        endColor: "#c23030"
      },
      displays: [{
        id: "position",
        kind: "point",
        sizeStyle: {
          mode: "property",
          valueSource,
          mapping: "scaled",
          domainMode: "manual",
          inputMin: 0,
          inputMax: 100,
          outputMin: 8,
          outputMax: 32
        }
      }]
    }];

    let registryReads = 0;
    const validation = await validateWorkshopPublishPayload(payload, {
      projectId: "project-1",
      logic: logicService(mapStyleFunction(), () => { registryReads += 1; })
    });

    assert.equal(validation.ok, true, JSON.stringify(validation.issues, null, 2));
    assert.equal(registryReads, 1, "reused Function sources should share one registry lookup");
    assert.ok(!validation.issues.some((issue) => issue.message.includes(
      "Map Function registry is unavailable"
    )));
  });

  it("rejects Map Function arguments bound to missing or non-primitive variables", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapObjectLayers = [{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      colorStyle: {
        mode: "continuous",
        valueSource: {
          type: "function",
          functionId: "risk-style",
          version: "2.1.0",
          objectInputId: "objects",
          outputId: "riskByObject",
          identityPath: "objectId",
          argumentBindings: {
            missing: "missing-variable",
            objects: "vessels"
          }
        },
        startColor: "#2d72d2",
        endColor: "#c23030"
      }
    }];

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, false);
    assert.ok(validation.issues.some((issue) => issue.message.includes(
      "valid Property, Function, or time-series source"
    )));
  });

  it("accepts numeric time-series styling and rejects categorical time-series color", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapObjectLayers = [{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      colorStyle: {
        mode: "continuous",
        valueSource: { type: "time-series", propertyId: "speed" },
        startColor: "#2d72d2",
        endColor: "#c23030"
      },
      displays: [{
        id: "position",
        kind: "point",
        sizeStyle: {
          mode: "property",
          valueSource: { type: "time-series", propertyId: "speed" },
          mapping: "scaled",
          outputMin: 8,
          outputMax: 32
        }
      }]
    }];
    const accepted = await validateWorkshopPublishPayload(payload);
    assert.equal(accepted.ok, true, JSON.stringify(accepted.issues, null, 2));

    const configuredLayers = map.configuration.mapObjectLayers as Array<{
      colorStyle: { mode: string };
    }>;
    configuredLayers[0]!.colorStyle.mode = "categorical";
    const rejected = await validateWorkshopPublishPayload(payload);
    assert.equal(rejected.ok, false);
    assert.ok(rejected.issues.some((issue) => issue.message.includes("requires continuous mode")));
  });

  it("accepts governed clustering, icon rotation, and heatmap displays", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapObjectLayers = [{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      displays: [{
        id: "direction",
        kind: "point",
        markerShape: "icon",
        iconSource: { type: "fixed", icon: "ship" },
        rotation: {
          mode: "value",
          valueSource: { type: "property", propertyId: "heading" },
          mapping: "none"
        }
      }, {
        id: "clusters",
        kind: "point",
        markerShape: "circle",
        cluster: {
          enabled: true,
          radius: 55,
          maxZoom: 13,
          aggregation: "sum",
          propertyId: "risk",
          colorByValue: true,
          radiusByValue: true
        }
      }, {
        id: "density",
        kind: "heatmap",
        heatmap: { intensity: 1.5, radius: 28, weightPropertyId: "risk" }
      }]
    }];

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, true, JSON.stringify(validation.issues, null, 2));
  });

  it("rejects incompatible or malformed advanced Map displays", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapObjectLayers = [{
      id: "vessels",
      inputObjectSetVariableId: "vessels",
      displays: [{
        id: "bad-icon",
        kind: "point",
        markerShape: "circle",
        iconSource: { type: "fixed", icon: "unknown" },
        rotation: {
          mode: "value",
          valueSource: { type: "time-series", propertyId: "heading" },
          mapping: "scaled",
          inputMin: 10,
          inputMax: 5,
          outputMin: 360,
          outputMax: 0
        },
        cluster: { enabled: true, radius: 5, maxZoom: 30, aggregation: "sum" }
      }, {
        id: "bad-heatmap",
        kind: "heatmap",
        heatmap: { intensity: 10, radius: 0, weightPropertyId: "" }
      }]
    }];

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, false);
    assert.ok(validation.issues.some((issue) => issue.message.includes("icon source is invalid")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("rotation is invalid")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("numeric property")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("cluster radius")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("heatmap intensity")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("heatmap radius")));
  });

  it("accepts governed line segment and H3 displays", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapObjectLayers = [{
      id: "routes",
      inputObjectSetVariableId: "vessels",
      displays: [{
        id: "journey",
        kind: "line-segment",
        sourceBindingId: "origin",
        targetBindingId: "destination",
        width: 4,
        widthStyle: {
          mode: "value",
          valueSource: { type: "property", propertyId: "risk" },
          mapping: "scaled",
          domainMode: "manual",
          inputMin: 0,
          inputMax: 100,
          outputMin: 1,
          outputMax: 12
        },
        strokeStyle: "dashed",
        arrows: true,
        loadingMethod: "object"
      }, {
        id: "grid",
        kind: "h3-hexagon",
        h3BindingId: "service-grid",
        width: 3,
        widthStyle: {
          mode: "value",
          valueSource: { type: "time-series", propertyId: "traffic" },
          mapping: "none"
        },
        strokeStyle: "dotted",
        fill: false,
        loadingMethod: "object"
      }]
    }];

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, true, JSON.stringify(validation.issues, null, 2));
  });

  it("rejects malformed line segment and H3 displays", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapObjectLayers = [{
      id: "routes",
      inputObjectSetVariableId: "vessels",
      displays: [{
        id: "bad-line",
        kind: "line-segment",
        sourceBindingId: "position",
        targetBindingId: "position",
        width: 30,
        widthStyle: {
          mode: "value",
          valueSource: { type: "property", propertyId: "" },
          mapping: "logarithmic",
          domainMode: "manual",
          inputMin: 10,
          inputMax: 5,
          outputMin: 0,
          outputMax: 30
        },
        strokeStyle: "double",
        arrows: "yes"
      }, {
        id: "bad-grid",
        kind: "h3-hexagon",
        h3BindingId: "",
        fill: "yes"
      }]
    }];

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, false);
    assert.ok(validation.issues.some((issue) => issue.message.includes("distinct source and target")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("arrows setting")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("line width")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("stroke style")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("stroke width requires")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("numeric mapping")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("stroke width range")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("ordered output range")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("requires a published H3 binding")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("H3 fill setting")));
  });

  it("accepts governed Choropleth displays and rejects incomplete definitions", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapObjectLayers = [{
      id: "facts",
      inputObjectSetVariableId: "vessels",
      displays: [{
        id: "regions",
        kind: "choropleth",
        regionPropertyId: "regionCode",
        regionObjectTypeId: "Region",
        regionIdentityPropertyId: "code",
        regionShapeBindingId: "boundary",
        value: { kind: "standard", metric: { operation: "count" } },
        startColor: "#d6e4ff",
        endColor: "#0f4c81",
        noDataColor: "#d8e1e8",
        strokeColor: "#ffffff",
        width: 1,
        loadingMethod: "object"
      }]
    }];
    const accepted = await validateWorkshopPublishPayload(payload);
    assert.equal(accepted.ok, true, JSON.stringify(accepted.issues, null, 2));

    const display = (map.configuration.mapObjectLayers as Array<{
      displays: Array<Record<string, unknown>>;
    }>)[0]!.displays[0]!;
    display.regionShapeBindingId = "";
    display.value = { kind: "standard", metric: { operation: "median", propertyId: "risk" } };
    display.endColor = "blue";
    const rejected = await validateWorkshopPublishPayload(payload);
    assert.equal(rejected.ok, false);
    assert.ok(rejected.issues.some((issue) => issue.message.includes("region shape binding")));
    assert.ok(rejected.issues.some((issue) => issue.message.includes("value definition")));
    assert.ok(rejected.issues.some((issue) => issue.message.includes("end color")));
  });

  it("accepts governed track interpolation and rejects malformed track gaps", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapObjectLayers = [{
      id: "vessel-tracks",
      inputObjectSetVariableId: "vessels",
      displays: [{
        id: "reported-track",
        kind: "track-line",
        geometrySource: { type: "track", bindingId: "reported-track" },
        interpolationMode: "linear",
        maxTimeGapSeconds: 900,
        loadingMethod: "object"
      }, {
        id: "current-position",
        kind: "point",
        geometrySource: { type: "track", bindingId: "reported-track" },
        interpolationMode: "last-known",
        maxTimeGapSeconds: 600,
        loadingMethod: "object"
      }]
    }];

    const accepted = await validateWorkshopPublishPayload(payload);
    assert.equal(accepted.ok, true, JSON.stringify(accepted.issues, null, 2));

    const display = (map.configuration.mapObjectLayers as Array<{
      displays: Array<Record<string, unknown>>;
    }>)[0]!.displays[0]!;
    display.interpolationMode = "spline";
    display.maxTimeGapSeconds = 0;
    const rejected = await validateWorkshopPublishPayload(payload);
    assert.equal(rejected.ok, false);
    assert.ok(rejected.issues.some((issue) => issue.message.includes("interpolation mode")));
    assert.ok(rejected.issues.some((issue) => issue.message.includes("maximum time gap")));

    display.kind = "point";
    display.geometrySource = { type: "geopoint", bindingId: "position" };
    const pointRejected = await validateWorkshopPublishPayload(payload);
    assert.ok(pointRejected.issues.some((issue) => (
      issue.message.includes("supported only by track displays")
    )));
  });

  it("rejects malformed Timeline configuration before publish", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration = {
      ...map.configuration,
      timelineEnabled: "yes",
      timeZone: "mars",
      timeFormat: "solar"
    };

    const validation = await validateWorkshopPublishPayload(payload);

    assert.equal(validation.ok, false);
    assert.ok(validation.issues.some((issue) => (
      issue.id?.endsWith(".configuration.timelineEnabled")
    )), JSON.stringify(validation.issues, null, 2));
    assert.ok(validation.issues.some((issue) => (
      issue.id?.endsWith(".configuration.timeZone")
    )));
    assert.ok(validation.issues.some((issue) => (
      issue.id?.endsWith(".configuration.timeFormat")
    )));
  });

  it("verifies reusable overlays against active Map Layer project resources", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapOverlayLayers = [{
      resourceId: "traffic-layer",
      visible: true,
      opacity: 0.6,
      legendVisible: true
    }];

    const validation = await validateWorkshopPublishPayload(payload, {
      projectId: "project-1",
      projects: projectService({
        projectId: "project-1",
        resourceId: "traffic-layer",
        resourceType: "runtime-map-layer",
        status: "active"
      })
    });

    assert.equal(validation.ok, true, JSON.stringify(validation.issues, null, 2));
    assert.equal(validation.summary.errors, 0);
    assert.ok(!validation.issues.some((issue) => (
      issue.message.includes("Map Layer resource service is unavailable")
    )));
  });

  it("rejects malformed, duplicate, and non-active overlay resources", async () => {
    const payload = canonicalMapPayload();
    const map = payload.widgets.find((widget) => widget.id === "map-1")!;
    map.configuration.mapOverlayLayers = [{
      resourceId: "traffic-layer",
      visible: "yes",
      opacity: 1.5
    }, {
      resourceId: "traffic-layer",
      legendVisible: 1
    }, {}];

    const validation = await validateWorkshopPublishPayload(payload, {
      projectId: "project-1",
      projects: projectService({
        projectId: "project-1",
        resourceId: "traffic-layer",
        resourceType: "runtime-map-layer",
        status: "draft"
      })
    });

    assert.equal(validation.ok, false);
    assert.ok(validation.issues.some((issue) => issue.message.includes("visibility setting must be a boolean")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("opacity must be between 0 and 1")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("resource references must be unique")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("must reference a resourceId")));
    assert.ok(validation.issues.some((issue) => issue.message.includes("active Map Layer")));
  });
});

function projectService(resource: {
  projectId: string;
  resourceId: string;
  resourceType: string;
  status: string;
}): PlatformProjectService {
  return {
    getResource: async () => ({ resource })
  } as unknown as PlatformProjectService;
}

function logicService(
  definition: LogicFunctionDefinition,
  onGet?: () => void
): PlatformLogicService {
  return {
    getFunction: async () => {
      onGet?.();
      return definition;
    }
  } as unknown as PlatformLogicService;
}

function mapStyleFunction(): LogicFunctionDefinition {
  return {
    id: "risk-style",
    title: { default: "Risk style" },
    description: { default: "Styles vessels by governed risk." },
    version: "2.1.0",
    status: "stable",
    inputs: [{
      id: "objects",
      label: "Objects",
      type: "object_set",
      objectTypeId: "Vessel",
      required: true
    }, {
      id: "threshold",
      label: "Threshold",
      type: "number",
      required: true
    }],
    outputs: [{
      id: "riskByObject",
      label: "Risk by object",
      type: "object",
      mapValueType: "double",
      required: true
    }],
    blocks: [{
      id: "calculate-risk",
      kind: "create_variable",
      label: "Calculate risk",
      outputKey: "riskByObject",
      batchCalculation: {
        sourceRef: "objects",
        identityPath: "objectId",
        calculationSource: "object.properties.risk"
      }
    }],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: ["Vessel"], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    evalSuiteIds: [],
    tags: ["map-style"],
    projectBinding: {
      projectId: "project-1",
      resourceId: "risk-style-resource"
    },
    updatedAt: "2026-08-13T00:00:00.000Z"
  };
}

function mapFunctionPayload(): WorkshopDraftPayload {
  const payload = canonicalMapPayload();
  payload.variables.push({
    id: "risk-threshold",
    name: "Risk threshold",
    type: { kind: "numeric" },
    definition: { kind: "static", value: 50 }
  });
  const map = payload.widgets.find((widget) => widget.id === "map-1")!;
  map.configuration.mapObjectLayers = [{
    id: "vessels",
    inputObjectSetVariableId: "vessels",
    colorStyle: {
      mode: "continuous",
      valueSource: {
        type: "function",
        functionId: "risk-style",
        version: "2.1.0",
        objectInputId: "objects",
        outputId: "riskByObject",
        identityPath: "objectId",
        argumentBindings: { threshold: "risk-threshold" }
      },
      domainMode: "manual",
      min: 0,
      max: 100,
      startColor: "#2d72d2",
      endColor: "#c23030"
    },
    displays: [{
      id: "route-width",
      kind: "line-segment",
      sourceBindingId: "origin",
      targetBindingId: "destination",
      widthStyle: {
        mode: "value",
        valueSource: {
          type: "function",
          functionId: "risk-style",
          version: "2.1.0",
          objectInputId: "objects",
          outputId: "riskByObject",
          identityPath: "objectId",
          argumentBindings: { threshold: "risk-threshold" }
        },
        mapping: "scaled",
        domainMode: "automatic",
        outputMin: 1,
        outputMax: 10
      }
    }]
  }];
  return payload;
}

function canonicalMapPayload(): WorkshopDraftPayload {
  return {
    schemaVersion: 1,
    id: "map-validation",
    name: "Map validation",
    description: "Validate governed Map configuration.",
    variables: [{
      id: "vessels",
      name: "Vessels",
      type: { kind: "object_set", objectTypeIds: ["Vessel"] },
      definition: { kind: "ontology_object_set", objectTypeIds: ["Vessel"] }
    }, {
      id: "viewport-value",
      name: "Viewport value",
      type: { kind: "string" },
      definition: { kind: "static", value: "" }
    }],
    widgets: [{
      id: "viewport-bounds",
      kind: "textInput",
      name: "Viewport bounds",
      inputs: { value: { variableId: "viewport-value" } },
      outputs: { value: { variableId: "viewport-value" } },
      configuration: {}
    }, {
      id: "map-1",
      kind: "map",
      name: "Map",
      inputs: { objects: { variableId: "vessels" } },
      outputs: {},
      configuration: { mapSourceMode: "local" }
    }],
    layout: {
      pages: [{
        id: "main",
        title: "Main",
        root: {
          id: "main-layout",
          kind: "container",
          direction: "columns",
          children: [{ id: "viewport-layout", kind: "widget", widgetId: "viewport-bounds" }, {
            id: "map-layout",
            kind: "widget",
            widgetId: "map-1"
          }]
        }
      }],
      overlays: []
    },
    events: [],
    settings: {
      defaultPageId: "main",
      routing: { enabled: false, preservePage: false },
      stateSaving: { enabled: false, preservePage: false }
    }
  };
}
