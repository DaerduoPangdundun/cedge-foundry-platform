import { describe, expect, it } from "vitest";
import { savedMapState } from "./mapResource";

describe("map resource display state", () => {
  it("restores official point geometry, automatic rotation, and Media image metadata", () => {
    const state = savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [{
          id: "moving-vessels",
          objectTypeId: "Vessel",
          visible: true,
          locked: false,
          color: "#2d72d2",
          style: {
            opacity: 1,
            displays: [{
              id: "vessel-icon",
              type: "icon",
              visible: true,
              radius: 8,
              geometrySource: {
                type: "track",
                bindingId: "reported-track",
                interpolationMode: "last-known",
                maxTimeGapSeconds: 600
              },
              iconSource: {
                type: "media",
                mediaSourceRid: "ri.mio.main.media-set.vessels",
                mediaId: "media-1",
                fileName: "vessel.png",
                contentType: "image/png"
              },
              rotation: { mode: "automatic" }
            }]
          }
        }]
      }
    });
    expect(state?.layers[0]?.style?.displays[0]).toMatchObject({
      geometrySource: {
        type: "track",
        bindingId: "reported-track",
        interpolationMode: "last-known",
        maxTimeGapSeconds: 600
      },
      iconSource: {
        type: "media",
        mediaSourceRid: "ri.mio.main.media-set.vessels",
        mediaId: "media-1"
      },
      rotation: { mode: "automatic" }
    });
  });

  it("parses the explicit georectified image display contract", () => {
    const state = savedMapState({
      mapState: {
        schemaVersion: 3,
        viewport: { latitude: 1.3, longitude: 103.8, zoom: 10 },
        layers: [{
          id: "aerial-scenes",
          objectTypeId: "AerialScene",
          visible: true,
          locked: false,
          color: "#2d72d2",
          style: {
            opacity: 0.8,
            displays: [{
              id: "official-imagery",
              type: "georectified-image",
              visible: true,
              imageUrlPropertyId: "image_url",
              boundsPropertyId: "image_bounds",
              shapeBindingId: "image-bounds",
              zoom: { min: 4, max: 17 }
            }]
          }
        }]
      }
    });
    expect(state?.layers[0]?.style?.displays[0]).toEqual({
      id: "official-imagery",
      type: "georectified-image",
      visible: true,
      imageUrlPropertyId: "image_url",
      boundsPropertyId: "image_bounds",
      shapeBindingId: "image-bounds",
      zoom: { min: 4, max: 17 }
    });
  });
});
