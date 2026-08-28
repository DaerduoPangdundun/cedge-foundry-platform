import { describe, expect, it } from "vitest";
import { getErrorBoundaryCopy } from "./AppErrorBoundary";

describe("AppErrorBoundary copy", () => {
  it("uses the bundled dictionary for German instead of a local English fallback", () => {
    const copy = getErrorBoundaryCopy("de-DE");

    expect(copy.eyebrow).toBe("Frontend-Renderfehler");
    expect(copy.title).toBe("Anwendungsansicht konnte nicht gerendert werden");
    expect(copy.tryAgain).toBe("Erneut versuchen");
    expect(copy.reload).toBe("Neu laden");
    expect(copy.title).not.toBe("Application view failed to render");
  });
});
