import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CapabilityCard } from "./ObjectDetailPrimitives";

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Icon: ({ icon }: { icon: string }) => React.createElement("span", { "data-icon": icon })
  };
});

describe("CapabilityCard", () => {
  it("renders Learn more as a real external documentation link", () => {
    const markup = renderToStaticMarkup(
      <CapabilityCard
        aside="Learn more"
        description="Configure media references"
        icon="media"
        learnMoreHref="https://www.palantir.com/docs/foundry/object-link-types/base-types#media-references"
        title="Media references"
      />
    );

    expect(markup).toContain("href=\"https://www.palantir.com/docs/foundry/object-link-types/base-types#media-references\"");
    expect(markup).toContain("target=\"_blank\"");
    expect(markup).toContain("rel=\"noreferrer\"");
    expect(markup).not.toContain("disabled");
  });
});
