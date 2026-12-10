/** View-only transform basis; independent of pivot, projection and Local View. */
export const CAD_TRANSFORM_ORIENTATIONS = ['global', 'local', 'cursor'] as const;
export type CadTransformOrientation = typeof CAD_TRANSFORM_ORIENTATIONS[number];
