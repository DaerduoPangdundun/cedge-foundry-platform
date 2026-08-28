// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { createI18n } from "../../i18n";
import { createMarketingHomeCopy } from "./marketingCopy";
import { MarketingAipNowPage } from "./MarketingAipNowPage";

describe("MarketingAipNowPage", () => {
  it("shows the governed journey and only exposes filters backed by real workflows", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const copy = createMarketingHomeCopy(createI18n("en-US"));

    act(() => root.render(<MarketingAipNowPage copy={copy} />));

    expect(container.querySelectorAll(".marketing-aip-now-reference-flow li")).toHaveLength(4);
    expect(container.querySelectorAll(".marketing-aip-now-reference-functions input")).toHaveLength(0);
    expect(container.querySelectorAll(".marketing-aip-now-reference-card")).toHaveLength(2);
    expect(container.querySelector(".media-school")).not.toBeNull();
    expect(container.querySelector(".media-maritime")).not.toBeNull();

    const schoolFilter = [...container.querySelectorAll<HTMLButtonElement>(".marketing-aip-now-reference-industries button")]
      .find((button) => button.textContent?.includes("Education & Schools"));
    act(() => schoolFilter?.click());
    expect(container.querySelectorAll(".marketing-aip-now-reference-card")).toHaveLength(1);
    expect(container.querySelector(".media-school")).not.toBeNull();

    act(() => root.unmount());
  });
});
