import { describe, expect, it } from "vitest";
import { machineryDataClassPresentation } from "./MachineryProvenance";

describe("machineryDataClassPresentation", () => {
  it("keeps governed licensed and public data distinct from synthetic data", () => {
    expect(machineryDataClassPresentation("licensed")).toEqual({
      labelKey: "machinery.data.licensed",
      intent: "primary",
    });
    expect(machineryDataClassPresentation("public")).toEqual({
      labelKey: "machinery.data.public",
      intent: "primary",
    });
    expect(machineryDataClassPresentation("synthetic")).toEqual({
      labelKey: "machinery.data.synthetic",
      intent: "warning",
    });
  });

  it("does not overstate mixed or unknown provenance as governed", () => {
    expect(machineryDataClassPresentation("mixed")).toEqual({
      labelKey: "machinery.data.mixed",
      intent: "warning",
    });
    expect(machineryDataClassPresentation("unknown")).toEqual({
      labelKey: "machinery.data.unknown",
      intent: "none",
    });
  });
});
