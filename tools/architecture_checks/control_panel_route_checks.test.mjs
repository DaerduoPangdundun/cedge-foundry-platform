import assert from "node:assert/strict";
import test from "node:test";
import { checkControlPanelRouteBoundary } from "./control_panel_route_checks.mjs";

test("rejects legacy Control Panel URLs emitted by frontend code", () => {
  const errors = [];
  checkControlPanelRouteBoundary(
    "apps/foundry-web/src/features/control-panel/navigation/ControlPanelNavigationState.ts",
    'url.searchParams.set("section", "aipControl");',
    errors
  );
  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/control-panel/navigation/ControlPanelNavigationState.ts: internal Control Panel navigation must emit section=controlPanel, not aipControl"
  ]);
});

test("rejects legacy Control Panel section navigation", () => {
  const errors = [];
  checkControlPanelRouteBoundary(
    "apps/foundry-web/src/features/resource-management/ResourceManagement.tsx",
    'onNavigate("aipControl")',
    errors
  );
  assert.equal(errors.length, 1);
});

test("accepts canonical Control Panel navigation", () => {
  const errors = [];
  checkControlPanelRouteBoundary(
    "apps/foundry-web/src/features/control-panel/navigation/ControlPanelNavigationState.ts",
    'url.searchParams.set("section", "controlPanel");',
    errors
  );
  assert.deepEqual(errors, []);
});

test("rejects removed AIP Control aliases in the section registry", () => {
  const errors = [];
  checkControlPanelRouteBoundary(
    "apps/foundry-web/src/shared/section-registry.ts",
    'id: "controlPanel", aliases: ["aipControl", "control-panel"]',
    errors
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0], /must not remain/);
});

test("rejects Control Panel navigation without delegated view authorization", () => {
  const errors = [];
  checkControlPanelRouteBoundary(
    "apps/foundry-web/src/features/control-panel/ControlPanel.tsx",
    "controlPanelViewForSession(authSession, controlPanelViewFromUrl())",
    errors
  );
  checkControlPanelRouteBoundary(
    "apps/foundry-web/src/features/control-panel/home/ControlPanelNav.tsx",
    "export function ControlPanelNav() {}",
    errors
  );

  assert(errors.some((error) => error.includes("initial, session-change, history, and programmatic")));
  assert(errors.some((error) => error.includes("effective permissions")));
});

test("rejects a delegated access model without a fail-closed session boundary", () => {
  const errors = [];
  checkControlPanelRouteBoundary(
    "apps/foundry-web/src/features/control-panel/shared/access.ts",
    [
      "DELEGATED_CONTROL_PANEL_VIEW_PERMISSION",
      "sessionCanOpenControlPanelView",
      "controlPanelViewForSession"
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("if (!session?.authenticated) return false")));
  assert(errors.some((error) => error.includes('if (view === "aipSettings") return true')));
});
