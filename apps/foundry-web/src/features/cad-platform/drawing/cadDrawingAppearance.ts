export type CadDrawingAppearance = 'light' | 'dark';

export const cadDrawingInk = {
  light: { entity: '#344454', selected: '#d97916', preview: '#137cbd' },
  dark: { entity: '#dce7ef', selected: '#ffbc73', preview: '#7cc9ef' },
} as const;

const layerInks = {
  light: ['#22658a', '#386b54', '#775493', '#95624b', '#426985', '#796c34', '#8c536d', '#246e71'],
  dark: ['#79c8ed', '#a1d5ad', '#c3a8e9', '#efac83', '#a8bde7', '#dbcd8c', '#dfa8bb', '#82d4cc'],
} as const;

/** A display color for a layer in an editable drawing. Its id is stable across renames and reordering. */
export function cadDrawingLayerInk(layerId: string, appearance: CadDrawingAppearance): string {
  if (layerId === '0') return cadDrawingInk[appearance].entity;
  let hash = 2166136261;
  for (let index = 0; index < layerId.length; index++) {
    hash = Math.imul(hash ^ layerId.charCodeAt(index), 16777619);
  }
  const inks = layerInks[appearance];
  return inks[(hash >>> 0) % inks.length]!;
}
