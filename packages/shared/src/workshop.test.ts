import { describe, expect, it } from "vitest";
import { normalizeWorkshopDraftPayload } from "./workshop.js";

describe("Workshop canonical payload normalization", () => {
  const canonical = {
    schemaVersion: 1,
    id: "operations",
    name: "Operations",
    variables: [],
    widgets: [],
    layout: {
      pages: [{
        id: "main",
        title: "Main",
        root: {
          id: "root",
          kind: "container",
          direction: "columns",
          children: [],
        },
      }],
      overlays: [],
    },
    events: [],
    settings: {
      defaultPageId: "main",
      routing: { enabled: true, preservePage: true },
      stateSaving: { enabled: false, preservePage: true },
    },
  } as const;

  it("compiles the canonical module contract", () => {
    expect(normalizeWorkshopDraftPayload(canonical)).toMatchObject({
      schemaVersion: 1,
      id: "operations",
      name: "Operations",
      variables: [],
      widgets: [],
      events: [],
    });
  });

  it("rejects retired flat fields", () => {
    expect(() => normalizeWorkshopDraftPayload({ ...canonical, placedWidgets: [] }))
      .toThrow("Legacy Workshop field placedWidgets");
  });

  it("requires all five canonical module sections", () => {
    const { settings: _settings, ...incomplete } = canonical;
    expect(() => normalizeWorkshopDraftPayload(incomplete))
      .toThrow();
  });
});
