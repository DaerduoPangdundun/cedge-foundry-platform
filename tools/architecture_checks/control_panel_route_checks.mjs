const LEGACY_CONTROL_PANEL_ROUTE = "aipControl";

export function checkControlPanelRouteBoundary(file, text, errors) {
  if (!file.startsWith("apps/foundry-web/src/") || !/\.tsx?$/.test(file)) return;

  const legacyRoutePatterns = [
    /searchParams\.set\(\s*["']section["']\s*,\s*["']aipControl["']\s*\)/,
    /(?:onNavigate|onSectionChange|commitSectionNavigation)\(\s*["']aipControl["']\s*\)/,
    /(?:targetSection|activeSection|section)\s*===\s*["']aipControl["']/
  ];
  if (legacyRoutePatterns.some((pattern) => pattern.test(text))) {
    errors.push(`${file}: internal Control Panel navigation must emit section=controlPanel, not ${LEGACY_CONTROL_PANEL_ROUTE}`);
  }

  if (file === "apps/foundry-web/src/shared/types.ts") {
    const sectionType = text.match(/export type SectionId\s*=\s*([^;]+);/)?.[1] ?? "";
    if (!sectionType.includes('"controlPanel"')) {
      errors.push(`${file}: SectionId must expose controlPanel as the canonical Control Panel section`);
    }
    if (sectionType.includes('"aipControl"')) {
      errors.push(`${file}: legacy aipControl must not remain a canonical SectionId`);
    }
  }

  if (file === "apps/foundry-web/src/shared/section-registry.ts") {
    if (!text.includes('id: "controlPanel"')) {
      errors.push(`${file}: the Control Panel registry entry must use the canonical controlPanel id`);
    }
    if (/aliases\s*:\s*\[[^\]]*["'](?:aipControl|aip-control|aipcontrol|aip-settings|aipsettings)["']/.test(text)) {
      errors.push(`${file}: removed AIP Control route aliases must not remain in the Control Panel registry`);
    }
  }

  if (
    file === "apps/foundry-web/src/app/shell/section-renderers.tsx"
    && !text.includes("controlPanel: (context) => (")
  ) {
    errors.push(`${file}: section renderers must register the canonical controlPanel section`);
  }

  if (file === "apps/foundry-web/src/features/control-panel/shared/access.ts") {
    for (const token of [
      "DELEGATED_CONTROL_PANEL_VIEW_PERMISSION",
      "sessionCanOpenControlPanelView",
      "controlPanelViewForSession",
      'if (!session?.authenticated) return false',
      'if (view === "aipSettings") return true'
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: delegated Control Panel access must fail closed and map exact permissions to views (${token})`);
      }
    }
  }

  if (file === "apps/foundry-web/src/features/control-panel/ControlPanel.tsx") {
    const guardCount = text.match(/controlPanelViewForSession\(/g)?.length ?? 0;
    if (guardCount < 4) {
      errors.push(`${file}: initial, session-change, history, and programmatic Control Panel navigation must share the view authorization guard`);
    }
  }

  if (file === "apps/foundry-web/src/features/control-panel/home/ControlPanelNav.tsx") {
    for (const token of [
      "sessionCanOpenControlPanelView",
      "canOpen(item.view)",
      "visibleFavorites",
      'canOpen("allSettings")',
      'canOpen("search")'
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: Control Panel navigation must hide surfaces outside the principal's effective permissions (${token})`);
      }
    }
  }
}
