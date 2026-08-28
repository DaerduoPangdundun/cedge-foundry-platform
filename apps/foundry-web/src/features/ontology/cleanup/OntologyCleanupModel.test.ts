import { describe, expect, it } from "vitest";
import type { ObjectType } from "../../../shared/types";
import {
  cleanupCandidates,
  DEFAULT_CLEANUP_SETTINGS,
  validateCleanupSettings
} from "./OntologyCleanupModel";

function objectType(overrides: Partial<ObjectType> = {}): ObjectType {
  return {
    id: "vessel",
    label: "Vessel",
    description: "",
    category: "entity",
    primaryKey: "id",
    displayField: "name",
    dataSources: [],
    properties: [],
    tools: [],
    ...overrides
  };
}

describe("Ontology Cleanup candidate checks", () => {
  it("uses only evidence-backed flags and sorts by highest priority", () => {
    const candidates = cleanupCandidates({
      objectTypes: [
        objectType(),
        objectType({
          id: "deprecated-vessel",
          label: "Deprecated vessel",
          description: "Legacy",
          developmentStatus: "deprecated",
          deprecation: {
            reason: "Replaced by governed vessel",
            deadline: "2026-01-01T00:00:00.000Z",
            replacementObjectTypeId: "vessel"
          }
        })
      ],
      dataSources: [],
      healthIssues: [],
      settings: DEFAULT_CLEANUP_SETTINGS,
      now: new Date("2026-07-25T00:00:00.000Z")
    });

    expect(candidates.map((candidate) => candidate.objectType.id)).toEqual(["deprecated-vessel"]);
    expect(candidates[0]?.flags.map((flag) => flag.id)).toEqual(["past_deprecation"]);
  });

  it("does not treat deprecated status alone or a future deadline as past deprecation", () => {
    const candidates = cleanupCandidates({
      objectTypes: [
        objectType({ id: "missing-deadline", developmentStatus: "deprecated", description: "Legacy" }),
        objectType({
          id: "future-deadline",
          developmentStatus: "deprecated",
          description: "Legacy",
          deprecation: { reason: "Migration planned", deadline: "2027-01-01T00:00:00.000Z" }
        })
      ],
      dataSources: [],
      healthIssues: [],
      settings: DEFAULT_CLEANUP_SETTINGS,
      now: new Date("2026-07-25T00:00:00.000Z")
    });

    expect(candidates).toEqual([]);
  });

  it("does not infer usage from object counts", () => {
    const settings = {
      ...DEFAULT_CLEANUP_SETTINGS,
      flags: DEFAULT_CLEANUP_SETTINGS.flags.map((flag) => ({
        ...flag,
        enabled: flag.id === "unused"
      }))
    };
    const candidates = cleanupCandidates({
      objectTypes: [objectType({ objectCount: 0 })],
      dataSources: [],
      healthIssues: [],
      settings,
      now: new Date("2026-07-25T00:00:00.000Z")
    });

    expect(candidates).toEqual([]);
  });

  it("treats an invalid custom name pattern as a non-match", () => {
    const settings = {
      mode: "custom" as const,
      flags: DEFAULT_CLEANUP_SETTINGS.flags.map((flag) => ({
        ...flag,
        enabled: flag.id === "name_regex",
        ...(flag.id === "name_regex" ? { pattern: "[" } : {})
      }))
    };

    expect(cleanupCandidates({
      objectTypes: [objectType()],
      dataSources: [],
      healthIssues: [],
      settings
    })).toEqual([]);
  });

  it("rejects invalid custom thresholds and regular expressions before saving", () => {
    const invalid = {
      mode: "custom" as const,
      flags: DEFAULT_CLEANUP_SETTINGS.flags.map((flag) => {
        if (flag.id === "stale_datasource") return { ...flag, enabled: true, days: 0 };
        if (flag.id === "name_regex") return { ...flag, enabled: true, pattern: "[" };
        return flag;
      })
    };
    expect(validateCleanupSettings(invalid)).toEqual({
      valid: false,
      invalidNamePattern: true,
      invalidStaleDays: true
    });

    const valid = {
      ...invalid,
      flags: invalid.flags.map((flag) => {
        if (flag.id === "stale_datasource") return { ...flag, days: 14 };
        if (flag.id === "name_regex") return { ...flag, pattern: "^deprecated-" };
        return flag;
      })
    };
    expect(validateCleanupSettings(valid).valid).toBe(true);
  });
});
