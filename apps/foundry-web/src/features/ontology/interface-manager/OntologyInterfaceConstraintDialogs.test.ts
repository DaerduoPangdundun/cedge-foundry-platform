import { describe, expect, it } from "vitest";
import {
  duplicateConstraintParameterIndexes,
  interfaceConstraintIdConflict
} from "./OntologyInterfaceConstraintDialogs";

describe("interface constraint validation", () => {
  it("blocks a new constraint whose stable id already exists", () => {
    expect(interfaceConstraintIdConflict("linkedPort", ["linkedPort", "linkedVessel"])).toBe(true);
  });

  it("allows an existing constraint to retain its stable id", () => {
    expect(interfaceConstraintIdConflict("linkedPort", ["linkedPort"], "linkedPort")).toBe(false);
  });

  it("identifies every parameter participating in a duplicate id", () => {
    expect(duplicateConstraintParameterIndexes([
      { id: "portId", label: "Port", type: "string", required: true },
      { id: "status", label: "Status", type: "string", required: false },
      { id: "portId", label: "Port copy", type: "string", required: false }
    ])).toEqual([0, 2]);
  });

  it("leaves unique and incomplete parameter ids to their dedicated validation", () => {
    expect(duplicateConstraintParameterIndexes([
      { id: "portId", label: "Port", type: "string", required: true },
      { id: "", label: "", type: "string", required: true }
    ])).toEqual([]);
  });
});
