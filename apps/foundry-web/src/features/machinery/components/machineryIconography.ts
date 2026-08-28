/**
 * One icon contract for every place that represents a Machinery element.
 * Keep the toolbox, graph nodes, menus, and inspectors visually consistent.
 */
export const MACHINERY_ELEMENT_ICONS = {
  action: "play",
  automation: "lightning",
  rootProcess: "cube",
  state: "new-object",
  subprocess: "inheritance",
} as const;

export type MachineryElementIconKind = keyof typeof MACHINERY_ELEMENT_ICONS;

/**
 * Shared identity icons for the persistent Machinery side panels and their
 * corresponding toolbar toggles.
 */
export const MACHINERY_PANEL_ICONS = {
  analysis: "panel-stats",
  inspector: "properties",
  monitor: "pulse",
  navigation: "diagram-tree",
} as const;

export type MachineryPanelIconKind = keyof typeof MACHINERY_PANEL_ICONS;
