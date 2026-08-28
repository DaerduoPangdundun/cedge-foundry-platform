// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { describe, expect, it } from "vitest";
import { WORKSHOP_RESOURCE_TYPE } from "#shared/workshop";
import {
  sameWorkshopResourceBinding,
  type WorkshopResourceBinding
} from "./resourceBinding";

function binding(overrides: Partial<WorkshopResourceBinding> = {}): WorkshopResourceBinding {
  return {
    projectId: "project-1",
    resourceId: "workshop-1",
    resourceType: WORKSHOP_RESOURCE_TYPE,
    resourceName: "Readiness",
    ...overrides
  };
}

describe("sameWorkshopResourceBinding", () => {
  it("treats separately allocated bindings with the same governed identity as equal", () => {
    expect(sameWorkshopResourceBinding(binding(), binding())).toBe(true);
  });

  it("detects changes in project, resource, type, or displayed resource name", () => {
    expect(sameWorkshopResourceBinding(binding(), binding({ projectId: "project-2" }))).toBe(false);
    expect(sameWorkshopResourceBinding(binding(), binding({ resourceId: "workshop-2" }))).toBe(false);
    expect(sameWorkshopResourceBinding(
      binding(),
      { ...binding(), resourceType: "workshop-template" } as unknown as WorkshopResourceBinding
    )).toBe(false);
    expect(sameWorkshopResourceBinding(binding(), binding({ resourceName: "Other" }))).toBe(false);
  });

  it("handles absent bindings without manufacturing an identity", () => {
    expect(sameWorkshopResourceBinding(null, undefined)).toBe(true);
    expect(sameWorkshopResourceBinding(binding(), null)).toBe(false);
  });
});
