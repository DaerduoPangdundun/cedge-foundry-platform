// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { createI18n } from "../../i18n";
import { createMarketingHomeCopy } from "./marketingCopy";
import { MarketingAipNowDetailPage } from "./MarketingAipNowDetailPage";

describe("MarketingAipNowDetailPage", () => {
  it("keeps the localized solution identity on the Marketplace handoff", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const copy = createMarketingHomeCopy(createI18n("zh-CN"));

    act(() => root.render(<MarketingAipNowDetailPage copy={copy} scenarioId="school" />));

    const solution = copy.aipNowSolutions.find((item) => item.scenarioId === "school")!;
    expect(container.querySelector(".marketing-aip-now-detail__preview-topline")?.textContent).toContain(solution.title);
    expect(container.textContent).not.toContain("School operations");
    expect(container.querySelector<HTMLAnchorElement>(`.marketing-aip-now-detail__actions a[href="${solution.installHref}"]`)).not.toBeNull();

    act(() => root.unmount());
  });
});
