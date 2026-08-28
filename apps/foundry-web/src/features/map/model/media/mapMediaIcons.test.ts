import { describe, expect, it } from "vitest";
import {
  mapMediaIconImageName,
  mapMediaIconReference,
  mapPointMediaIconReference
} from "./mapMediaIcons";

describe("Map media icons", () => {
  it("accepts only governed image media references", () => {
    const reference = mapMediaIconReference({
      kind: "media_reference",
      mediaSourceRid: "ri.mio.main.media-set.vessels",
      mediaId: "media-1",
      contentType: "image/png",
      fileName: "vessel.png"
    });
    expect(reference).toEqual({
      mediaSourceRid: "ri.mio.main.media-set.vessels",
      mediaId: "media-1",
      contentType: "image/png",
      fileName: "vessel.png"
    });
    expect(mapMediaIconReference({
      kind: "media_reference",
      mediaSourceRid: "ri.mio.main.media-set.vessels",
      mediaId: "media-2",
      contentType: "video/mp4"
    })).toBeUndefined();
    expect(mapMediaIconImageName(reference!)).toContain("media-1");
  });

  it("resolves a media-reference property against its Ontology Media Set binding", () => {
    const reference = mapPointMediaIconReference({
      objectTypeId: "Vessel",
      objectId: "vessel-1",
      properties: {
        image: {
          kind: "media_reference",
          mediaSourceRid: "ri.mio.main.media-set.vessels",
          mediaId: "media-1",
          contentType: "image/jpeg"
        }
      }
    }, {
      type: "icon",
      iconSource: { type: "property", propertyId: "image" }
    }, {
      properties: [{
        id: "image",
        type: "media_reference",
        mediaSourceRid: "ri.mio.main.media-set.vessels"
      }]
    } as never);
    expect(reference?.mediaId).toBe("media-1");
  });
});
