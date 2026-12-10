export interface CadViewportNavigationPreferences {
  readonly orbitStyle: 'turntable' | 'trackball';
  readonly initialAxisMode: 'relative' | 'absolute';
  readonly autoPerspective: boolean;
  readonly orbitAroundSelection?: boolean;
  readonly zoomToMousePosition?: boolean;
}

export const DEFAULT_CAD_VIEWPORT_NAVIGATION_PREFERENCES: CadViewportNavigationPreferences = Object.freeze({
  orbitStyle: 'turntable',
  initialAxisMode: 'relative',
  autoPerspective: true,
  orbitAroundSelection: false,
  zoomToMousePosition: false,
});

/** Each invalid field falls back independently to its factory setting. */
export function normalizeCadViewportNavigationPreferences(value: unknown): CadViewportNavigationPreferences {
  const fields = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Partial<CadViewportNavigationPreferences> : {};
  const orbitStyle = fields.orbitStyle === 'trackball' ? 'trackball' : 'turntable';
  const initialAxisMode = fields.initialAxisMode === 'absolute' ? 'absolute' : 'relative';
  const autoPerspective = typeof fields.autoPerspective === 'boolean' ? fields.autoPerspective : true;
  const orbitAroundSelection = fields.orbitAroundSelection === true;
  const zoomToMousePosition = fields.zoomToMousePosition === true;
  if (orbitStyle === 'turntable' && initialAxisMode === 'relative' && autoPerspective && !orbitAroundSelection && !zoomToMousePosition) {
    return DEFAULT_CAD_VIEWPORT_NAVIGATION_PREFERENCES;
  }
  return Object.freeze({orbitStyle, initialAxisMode, autoPerspective, orbitAroundSelection, zoomToMousePosition});
}
