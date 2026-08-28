import { describe, expect, it } from "vitest";
import { createSingaporePortCallMachineryDefinition } from "#shared/machinery-maritime";
import type { MachineryProjectCatalog } from "../services/machineryProjectClient";
import {
  applyMachineryProcessLogCandidate,
  machineryPreferredProcessLogCandidate,
  machineryProcessLogCandidates,
} from "./MachineryProcessLogSetup";

const catalog: MachineryProjectCatalog = {
  objectTypes: [
    {
      id: "PortCall",
      label: "Port call",
      editHistoryEnabled: false,
      properties: [{ id: "status", label: "Status", type: "enum", enumValues: ["planned"] }],
    },
    {
      id: "PortCallProcessLog",
      label: "Port call process log",
      editHistoryEnabled: false,
      properties: [
        property("logId", "string"),
        property("portCallId", "string"),
        property("oldState", "string"),
        property("newState", "string"),
        property("occurredAt", "datetime"),
        property("isLatest", "boolean"),
        property("durationMillis", "long"),
        property("path", "string"),
        property("actionTypeRid", "string"),
        property("owningRid", "string"),
      ],
    },
    {
      id: "IncompleteLog",
      label: "Incomplete log",
      editHistoryEnabled: false,
      properties: [property("eventId", "string"), property("state", "string")],
    },
  ],
  links: [],
  actionTypes: [],
};

describe("Machinery standard Process Log setup", () => {
  it("selects and maps the Singapore standard log contract", () => {
    const candidate = machineryPreferredProcessLogCandidate(catalog, "PortCall");
    expect(candidate).toMatchObject({
      objectTypeId: "PortCallProcessLog",
      compatible: true,
      fields: {
        logId: "logId",
        processId: "portCallId",
        oldState: "oldState",
        newState: "newState",
        timestamp: "occurredAt",
        latest: "isLatest",
        durationMillis: "durationMillis",
        path: "path",
        actionTypeRid: "actionTypeRid",
        owningRid: "owningRid",
      },
    });
  });

  it("fails closed when required standard fields are absent", () => {
    const incomplete = machineryProcessLogCandidates(catalog, "PortCall")
      .find((candidate) => candidate.objectTypeId === "IncompleteLog");
    expect(incomplete?.compatible).toBe(false);
    expect(incomplete?.issues).toEqual(expect.arrayContaining([
      "old state (string)",
      "timestamp (timestamp)",
    ]));
  });

  it("replaces the existing binding instead of creating a parallel version", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const candidate = machineryPreferredProcessLogCandidate(catalog, "PortCall")!;
    const applied = applyMachineryProcessLogCandidate(definition, "port-call-object", candidate);
    expect(applied.logBindings).toHaveLength(definition.logBindings.length);
    expect(applied.logBindings[0]?.logObjectTypeId).toBe("PortCallProcessLog");
    expect(applied.mining.source).toBe("both");
  });
});

function property(id: string, type: "string" | "datetime" | "boolean" | "long") {
  return { id, label: id, type, enumValues: [] };
}
