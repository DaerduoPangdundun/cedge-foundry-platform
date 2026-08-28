import { describe, expect, it } from "vitest";
import { isMapBasemap } from "./mapSettings";

describe("isMapBasemap", () => {
  it("accepts governed identifiers without hard-coding provider names", () => {
    expect(isMapBasemap("platform")).toBe(true);
    expect(isMapBasemap("satellite.sg_2026")).toBe(true);
    expect(isMapBasemap("none")).toBe(true);
    expect(isMapBasemap("https://tiles.example/{z}/{x}/{y}")).toBe(false);
    expect(isMapBasemap("UPPER_CASE")).toBe(false);
  });
});
