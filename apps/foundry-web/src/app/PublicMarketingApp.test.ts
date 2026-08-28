// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import type { PlatformAuthSessionResponse } from "../shared/types";
import { isVerifiedMarketingAuthSession, isMarketingHomeRoute, marketingPublicPage } from "./PublicMarketingApp";

describe("PublicMarketingApp route helpers", () => {
  it("recognizes marketing home and pricing routes", () => {
    withLocation("/", () => {
      expect(isMarketingHomeRoute()).toBe(true);
      expect(marketingPublicPage()).toBe("home");
    });

    withLocation("/pricing", () => {
      expect(isMarketingHomeRoute()).toBe(true);
      expect(marketingPublicPage()).toBe("pricing");
    });

    withLocation("/aip-now", () => {
      expect(isMarketingHomeRoute()).toBe(true);
      expect(marketingPublicPage()).toBe("aip-now");
    });

    withLocation("/aip-now/school", () => {
      expect(isMarketingHomeRoute()).toBe(true);
      expect(marketingPublicPage()).toBe("aip-now:school");
    });

    withLocation("/products/agent-studio", () => {
      expect(isMarketingHomeRoute()).toBe(true);
      expect(marketingPublicPage()).toBe("product:agents");
    });

    withLocation("/?product=ontology", () => {
      expect(isMarketingHomeRoute()).toBe(true);
      expect(marketingPublicPage()).toBe("product:ontology");
    });
  });

  it("only treats verified sessions as signed in", () => {
    expect(isVerifiedMarketingAuthSession(null)).toBe(false);
    expect(isVerifiedMarketingAuthSession({ authenticated: false, principal: { id: "anonymous", source: "anonymous" } } as unknown as PlatformAuthSessionResponse)).toBe(false);
    expect(isVerifiedMarketingAuthSession({ authenticated: true } as PlatformAuthSessionResponse)).toBe(false);
    expect(isVerifiedMarketingAuthSession({
      authenticated: true,
      principal: { id: "user-1", source: "verified_session" }
    } as PlatformAuthSessionResponse)).toBe(true);
  });
});

function withLocation(url: string, callback: () => void): void {
  const previous = window.location.href;
  window.history.replaceState(null, "", url);
  try {
    callback();
  } finally {
    window.history.replaceState(null, "", previous);
  }
}
