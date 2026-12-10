export type CadViewportSelection = { ids: string[]; activeId: string };
export type CadViewportBoxMode = 'replace' | 'add' | 'subtract';

/** Hit availability and globally known Base identities are distinct domains. */
export function cadViewportBoxSelection(current: readonly string[], hits: readonly string[], mode: CadViewportBoxMode, available: readonly string[], activeId: string, knownIds: readonly string[] = available): CadViewportSelection {
  const known = new Set(knownIds), visible = new Set(available.filter(id => known.has(id)));
  const base = [...new Set(current)].filter(id => known.has(id));
  const found = [...new Set(hits)].filter(id => visible.has(id));
  const hitsSet = new Set(found), baseSet = new Set(base);
  const ids = mode === 'replace' ? [...base.filter(id => !visible.has(id)), ...found]
    : mode === 'subtract' ? base.filter(id => !hitsSet.has(id)) : [...base, ...found.filter(id => !baseSet.has(id))];
  return {ids, activeId};
}

/** Explicit active identity belongs to the caller's full object domain. Four arguments retain legacy tree toggling. */
export function cadViewportClickSelection(current: readonly string[], clicked: string, extend: boolean, available: readonly string[], activeId?: string, knownIds: readonly string[] = available): CadViewportSelection {
  const known = new Set(knownIds), allowed = new Set(available.filter(id => known.has(id)));
  const valid = [...new Set(current)].filter(id => known.has(id));
  const id = allowed.has(clicked) ? clicked : '';
  const currentActive = activeId ?? valid.at(-1) ?? '';
  // Replace clicks and ordinary blank deselection clear global selected flags.
  if (!extend) return {ids: id ? [id] : [], activeId: id || (activeId === undefined ? '' : currentActive)};
  if (!id) return {ids: valid, activeId: currentActive};
  if (!valid.includes(id)) return {ids: [...valid, id], activeId: id};
  if (activeId !== undefined && id !== currentActive) return {ids: valid, activeId: id};
  const ids = valid.filter(value => value !== id);
  return {ids, activeId: activeId === undefined ? ids.at(-1) ?? '' : currentActive};
}

export function cadViewportAllSelection(available: readonly string[], activeId: string, clear = false, current: readonly string[] = [], knownIds: readonly string[] = available): CadViewportSelection {
  const known = new Set(knownIds), visible = [...new Set(available)].filter(id => id !== '' && known.has(id));
  const visibleSet = new Set(visible), outside = [...new Set(current)].filter(id => known.has(id) && !visibleSet.has(id));
  return {ids: clear ? outside : [...outside, ...visible], activeId};
}

/** Invert only current-context flags, retaining known flags outside that context. */
export function cadViewportInvertSelection(current: readonly string[], available: readonly string[], activeId: string, knownIds: readonly string[] = available): CadViewportSelection {
  const known = new Set(knownIds), visible = [...new Set(available)].filter(id => id !== '' && known.has(id));
  const visibleSet = new Set(visible), base = [...new Set(current)].filter(id => known.has(id)), selected = new Set(base);
  return {ids: [...base.filter(id => !visibleSet.has(id)), ...visible.filter(id => !selected.has(id))], activeId};
}
