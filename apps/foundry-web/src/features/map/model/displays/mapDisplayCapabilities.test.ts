import { describe, expect, it } from "vitest";
import { mapDisplayCapabilities } from "./mapDisplayCapabilities";

describe("map display capabilities", () => {
  it("publishes only displays backed by the object type spatial contract", () => {
    const capabilities = mapDisplayCapabilities({
      id: "Voyage",
      spatial: {
        pointBindings: [
          {
            bindingId: "origin",
            longitudePropertyId: "originLongitude",
            latitudePropertyId: "originLatitude"
          },
          {
            bindingId: "destination",
            longitudePropertyId: "destinationLongitude",
            latitudePropertyId: "destinationLatitude"
          }
        ]
      }
    } as unknown as Parameters<typeof mapDisplayCapabilities>[0]);
    expect(capabilities.find((item) => item.type === "line-segment")?.available).toBe(true);
    expect(capabilities.find((item) => item.type === "heatmap")?.available).toBe(true);
    expect(capabilities.find((item) => item.type === "geoshape")).toMatchObject({
      available: false,
      reason: "requires-geoshape"
    });
    expect(capabilities.find((item) => item.type === "h3-hexagon")).toMatchObject({
      available: false,
      reason: "requires-h3-cell"
    });
    expect(capabilities.find((item) => item.type === "track-line")).toMatchObject({
      available: false,
      reason: "requires-track"
    });
    expect(capabilities.find((item) => item.type === "timeline-event")).toMatchObject({
      available: false,
      reason: "requires-datetime"
    });
  });

  it("enables track displays only for an explicitly published track binding", () => {
    const withTrack = {
      id: "Vessel",
      properties: [],
      spatial: {
        pointBindings: [],
        trackBindings: [{
          bindingId: "reported-track",
          latitudeTimeSeriesPropertyId: "latitudeSeries",
          longitudeTimeSeriesPropertyId: "longitudeSeries"
        }]
      }
    } as unknown as Parameters<typeof mapDisplayCapabilities>[0];
    const capabilities = mapDisplayCapabilities(withTrack);
    expect(capabilities.find((item) => item.type === "heatmap")?.available).toBe(true);
    expect(capabilities.find((item) => item.type === "track-line")?.available).toBe(true);
    expect(capabilities.find((item) => item.type === "track-breadcrumb")?.available).toBe(true);
    expect(capabilities).toHaveLength(11);
  });

  it("enables timeline events only for a declared datetime property", () => {
    const capabilities = mapDisplayCapabilities({
      id: "Observation",
      properties: [
        { id: "observedAt", label: "Observed at", type: "datetime" }
      ]
    } as unknown as Parameters<typeof mapDisplayCapabilities>[0]);
    expect(capabilities.find((item) => item.type === "timeline-event")?.available).toBe(true);
  });

  it("enables geoshape displays only for a published shape binding", () => {
    const capabilities = mapDisplayCapabilities({
      id: "PortZone",
      properties: [{ id: "boundary", label: "Boundary", type: "object" }],
      spatial: {
        pointBindings: [],
        shapeBindings: [{ bindingId: "boundary-shape", propertyId: "boundary" }]
      }
    } as unknown as Parameters<typeof mapDisplayCapabilities>[0]);
    expect(capabilities.find((item) => item.type === "geoshape")?.available).toBe(true);
    expect(capabilities.find((item) => item.type === "circle")?.available).toBe(false);
    expect(capabilities.find((item) => item.type === "heatmap")?.available).toBe(false);
  });

  it("enables H3 displays only for an explicitly published H3 binding", () => {
    const capabilities = mapDisplayCapabilities({
      id: "PondReading",
      properties: [{ id: "h3Cell", label: "H3 cell", type: "string" }],
      spatial: {
        pointBindings: [],
        h3Bindings: [{ bindingId: "observation-grid", propertyId: "h3Cell" }]
      }
    } as unknown as Parameters<typeof mapDisplayCapabilities>[0]);
    expect(capabilities.find((item) => item.type === "h3-hexagon")).toMatchObject({
      available: true
    });
    expect(capabilities.find((item) => item.type === "geoshape")?.available).toBe(false);
  });

  it("enables georectified images only for the governed URL and bounds contract", () => {
    const objectType = {
      id: "AerialImage",
      properties: [
        { id: "imageUrl", label: "Image", type: "string" },
        {
          id: "bounds",
          label: "Bounds",
          type: "geoshape",
          typeClasses: [{ kind: "geo", name: "bounds.imageUrl" }]
        }
      ],
      spatial: {
        pointBindings: [],
        shapeBindings: [{ bindingId: "bounds-shape", propertyId: "bounds" }]
      }
    } as unknown as Parameters<typeof mapDisplayCapabilities>[0];
    expect(
      mapDisplayCapabilities(objectType).find(
        (item) => item.type === "georectified-image"
      )
    ).toMatchObject({ available: true });
    expect(
      mapDisplayCapabilities({
        ...objectType,
        properties: objectType.properties.map((property) => ({
          ...property,
          typeClasses: []
        }))
      }).find((item) => item.type === "georectified-image")
    ).toMatchObject({
      available: false,
      reason: "requires-georectified-image"
    });
  });

  it("enables Choropleth only when a governed region object type is available", () => {
    const facts = {
      id: "PortCall",
      properties: [{ id: "countryCode", label: "Country", type: "string" }]
    } as unknown as Parameters<typeof mapDisplayCapabilities>[0];
    const region = {
      id: "CountryRegion",
      properties: [{ id: "isoCode", label: "ISO code", type: "string" }],
      spatial: {
        pointBindings: [],
        shapeBindings: [{ bindingId: "boundary", propertyId: "geometry" }]
      }
    } as unknown as Parameters<typeof mapDisplayCapabilities>[0];
    expect(
      mapDisplayCapabilities(facts).find((item) => item.type === "choropleth")
    ).toMatchObject({ available: false, reason: "requires-region-object" });
    expect(
      mapDisplayCapabilities(facts, [region]).find((item) => item.type === "choropleth")
    ).toMatchObject({ available: true });
  });
});
