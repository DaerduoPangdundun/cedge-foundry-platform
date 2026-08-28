// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from "vitest";
import {
  defaultControlPanelFavoriteViews,
  readStoredControlPanelFavoriteViews,
  writeStoredControlPanelFavoriteViews
} from "./ControlPanelNavigationState";

describe("ControlPanelNavigationState favorites", () => {
  beforeEach(() => window.localStorage.clear());

  it("starts without pre-pinned duplicate settings", () => {
    expect(defaultControlPanelFavoriteViews).toEqual([]);
    expect(readStoredControlPanelFavoriteViews()).toEqual([]);
  });

  it("removes the legacy default favorite bundle", () => {
    window.localStorage.setItem(
      "foundry.controlPanel.favoriteViews",
      JSON.stringify(["aipSettings", "serviceAccounts", "auditLog"])
    );
    expect(readStoredControlPanelFavoriteViews()).toEqual([]);
  });

  it("preserves only explicit supported favorites, including an empty list", () => {
    writeStoredControlPanelFavoriteViews(["authentication", "serviceAccounts"]);
    expect(readStoredControlPanelFavoriteViews()).toEqual(["authentication", "serviceAccounts"]);
    writeStoredControlPanelFavoriteViews([]);
    expect(readStoredControlPanelFavoriteViews()).toEqual([]);
  });
});
