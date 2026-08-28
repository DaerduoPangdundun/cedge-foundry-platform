import { describe, expect, it } from "vitest";
import {
  cadRenderLocalLengthForPixels,
  cadRenderScreenScale,
  cadViewPresentationTransform,
  cadZoomViewAtPoint,
  createCadSegmentVisibilityPolicy
} from "./CadViewerRenderPolicy";

describe("CAD viewer interaction transforms", () => {
  it("reprojects a completed canvas onto the requested camera", () => {
    expect(cadViewPresentationTransform({ scale: 2, x: 30, y: 50 }, { scale: 3, x: 80, y: 20 })).toEqual({
      scale: 1.5,
      x: 35,
      y: -55
    });
  });

  it("keeps the pointer anchor stable and clamps zoom bounds", () => {
    const current = { scale: 2, x: 20, y: 40 };
    const zoomed = cadZoomViewAtPoint(current, 1.5, 100, 160, 0.5, 8);
    expect(zoomed).toEqual({ scale: 3, x: -20, y: -20 });
    expect((100 - zoomed.x) / zoomed.scale).toBeCloseTo((100 - current.x) / current.scale);
    expect((160 - zoomed.y) / zoomed.scale).toBeCloseTo((160 - current.y) / current.scale);

    expect(cadZoomViewAtPoint(current, 100, 100, 160, 0.5, 8).scale).toBe(8);
    expect(cadZoomViewAtPoint(current, 0.001, 100, 160, 0.5, 8).scale).toBe(0.5);
  });
});

describe("CAD viewer block transform rendering", () => {
  it("keeps strokes at a constant screen width through scaled blocks", () => {
    const cameraOnly = [0.002, 0, 0, -0.002, 0, 0] as const;
    const scaledBlock = [0.2, 0, 0, -0.2, 0, 0] as const;

    expect(cadRenderScreenScale([...cameraOnly])).toBeCloseTo(0.002);
    expect(cadRenderLocalLengthForPixels([...cameraOnly], 0.9) * cadRenderScreenScale([...cameraOnly])).toBeCloseTo(
      0.9
    );
    expect(cadRenderLocalLengthForPixels([...scaledBlock], 0.9) * cadRenderScreenScale([...scaledBlock])).toBeCloseTo(
      0.9
    );
  });

  it("uses the dominant axis for non-uniform block scales", () => {
    const matrix = [0.03, 0.04, -0.4, 0.3, 0, 0] as const;
    expect(cadRenderScreenScale([...matrix])).toBeCloseTo(0.5);
    expect(cadRenderLocalLengthForPixels([...matrix], 2.5)).toBeCloseTo(5);
  });
});

describe("CAD viewer overview render policy", () => {
  it("deduplicates the same screen-space segment in either direction", () => {
    const policy = createCadSegmentVisibilityPolicy({
      scale: 0.001,
      x: 100,
      y: 100
    });
    expect(policy.allow(0, 0, 1000, 0, 7)).toBe(true);
    expect(policy.allow(1000, 0, 0, 0, 7)).toBe(false);
    expect(policy.metrics().rejectedDuplicate).toBe(1);
  });

  it("bounds sub-pixel density without hiding distinct large geometry", () => {
    const policy = createCadSegmentVisibilityPolicy({
      scale: 0.001,
      x: 0,
      y: 0
    });
    expect(policy.allow(0, 0, 1000, 0, 7)).toBe(true);
    expect(policy.allow(0, 0, 0, 1000, 7)).toBe(true);
    expect(policy.allow(0, 0, 1000, 1000, 7)).toBe(true);
    expect(policy.allow(0, 1000, 1000, 0, 7)).toBe(false);
    expect(policy.allow(0, 0, 10000, 0, 7)).toBe(true);
    expect(policy.metrics().rejectedDensity).toBe(1);
  });

  it("keeps full-detail segments when zoomed in and rejects invalid coordinates", () => {
    const policy = createCadSegmentVisibilityPolicy({ scale: 0.1, x: 0, y: 0 });
    expect(policy.allow(0, 0, 10, 0, 7)).toBe(true);
    expect(policy.allow(0, 0, 10, 0, 7)).toBe(true);
    expect(policy.allow(Number.NaN, 0, 10, 0, 7)).toBe(false);
    expect(policy.metrics()).toEqual({
      accepted: 2,
      rejectedDuplicate: 0,
      rejectedDensity: 0,
      rejectedInvalid: 1
    });
  });
});
