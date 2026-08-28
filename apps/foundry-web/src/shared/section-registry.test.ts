import { describe, expect, it } from "vitest";
import {
  isSectionId,
  sectionDefs,
  sectionDefinition,
  sectionFromRouteValue,
  sectionFromRuntime,
  productRailSectionIds
} from "./section-registry";

describe("Control Panel section routing", () => {
  it("uses controlPanel as the canonical section id", () => {
    expect(isSectionId("controlPanel")).toBe(true);
    expect(isSectionId("aipControl")).toBe(false);
    expect(sectionFromRouteValue("controlPanel")).toBe("controlPanel");
  });

  it("rejects removed AIP control route aliases", () => {
    expect(sectionFromRouteValue("aipControl")).toBeNull();
    expect(sectionFromRouteValue("aip-control")).toBeNull();
    expect(sectionFromRuntime("aipControl")).toBeNull();
  });
});

describe("section preload policy", () => {
  it("keeps heavy feature bundles behind explicit navigation intent", () => {
    expect(sectionDefs.every((definition) => !("preload" in definition))).toBe(true);
  });
});

describe("Developer Console section routing", () => {
  it("routes canonical and OSDK aliases to the platform application", () => {
    expect(isSectionId("developerConsole")).toBe(true);
    expect(sectionFromRouteValue("developer-console")).toBe("developerConsole");
    expect(sectionFromRouteValue("osdk")).toBe("developerConsole");
    expect(sectionFromRuntime("developerconsole")).toBe("developerConsole");
  });
});

describe("retired Gotham section routing", () => {
  it("does not expose the former standalone application or its aliases", () => {
    expect(isSectionId("gotham")).toBe(false);
    expect(sectionFromRouteValue("operations-center")).toBeNull();
    expect(sectionFromRouteValue("ops-center")).toBeNull();
    expect(sectionFromRuntime("operational-intelligence")).toBeNull();
  });
});

describe("Map section routing", () => {
  it("routes the standalone Map application through canonical and documented aliases", () => {
    expect(isSectionId("map")).toBe(true);
    expect(sectionFromRouteValue("map-application")).toBe("map");
    expect(sectionFromRuntime("maps")).toBe("map");
    expect(sectionDefinition("map").capabilities).toContain("core.map-runtime");
  });
});

describe("official Scenario routing", () => {
  it("exposes Scenario only through the Vertex product surface", () => {
    expect(isSectionId("scenarios")).toBe(false);
    expect(sectionFromRouteValue("scenarios")).toBeNull();
    expect(sectionFromRuntime("scenario")).toBeNull();
  });
});

describe("retired Toolbox section routing", () => {
  it("does not expose the former standalone toolbox page", () => {
    expect(isSectionId("toolboxes")).toBe(false);
    expect(sectionFromRouteValue("toolboxes")).toBeNull();
    expect(sectionFromRouteValue("toolbox")).toBeNull();
    expect(sectionFromRuntime("toolboxes")).toBeNull();
  });
});

describe("application launcher ordering", () => {
  it("places ontology first, moves resource management beside object browsing, and keeps settings last", () => {
    expect(productRailSectionIds[0]).toBe("ontology");
    const resourceManagementIndex = productRailSectionIds.indexOf("resourceManagement");
    expect(productRailSectionIds[resourceManagementIndex + 1]).toBe("objectExplorer");
    expect(productRailSectionIds.at(-1)).toBe("controlPanel");
  });
});
