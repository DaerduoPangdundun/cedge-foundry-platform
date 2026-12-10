import {useCallback, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {useCadDraftActivation} from '../modeling/useCadDraftActivation';
import {
  cadValid3dCursorPosition,
  cadValid3dCursorRotation,
  type Cad3dCursorPosition,
  type Cad3dCursorRotation,
} from '../modeling/cad3dCursor';

const origin: Cad3dCursorPosition = Object.freeze([0, 0, 0]);
const zeroRotation: Cad3dCursorRotation = Object.freeze([0, 0, 0]);
type CursorValues = {position: Cad3dCursorPosition; rotation: Cad3dCursorRotation};
type CursorState = CursorValues & {owner: object};
type LiveCursor = CursorState & {token: object; active: boolean};

/** Document cursor state survives view changes. Setters require a committed active lifetime. */
export function useCad3dCursorState(ownerKey: string, active: boolean) {
  const owner = useMemo(() => ({}), [ownerKey]);
  const activationOwner = useMemo(() => ({}), [owner, active]);
  const {token, isCurrent} = useCadDraftActivation(activationOwner);
  const [state, setState] = useState<CursorState>(() => ({owner, position: origin, rotation: zeroRotation}));
  const position = state.owner === owner ? state.position : origin;
  const rotation = state.owner === owner ? state.rotation : zeroRotation;
  const live = useRef<LiveCursor>();
  useLayoutEffect(() => {
    const next = {owner, token, active, position, rotation};
    live.current = next;
    return () => {if (live.current === next) live.current = undefined;};
  }, [owner, token, active, position, rotation]);
  const isCursorCurrent = useCallback((): boolean => {
    const current = live.current;
    return Boolean(current && current.owner === owner && current.token === token && current.active && isCurrent(token));
  }, [owner, token, isCurrent]);
  const setCursorValue = useCallback((field: keyof CursorValues, value: Cad3dCursorPosition | Cad3dCursorRotation): void => {
    const current = live.current;
    if (!current || current.owner !== owner || current.token !== token || !current.active || !isCurrent(token)) return;
    const valid = field === 'position' ? cadValid3dCursorPosition(value) : cadValid3dCursorRotation(value);
    if (!valid || value.every((component, index) => component === current[field][index])) return;
    const copy = Object.freeze([value[0], value[1], value[2]]) as Cad3dCursorPosition;
    const next = {...current, [field]: copy};
    live.current = next;
    setState({owner, position: next.position, rotation: next.rotation});
  }, [owner, token, isCurrent]);
  const setCursorPosition = useCallback((value: Cad3dCursorPosition) => setCursorValue('position', value), [setCursorValue]);
  const setCursorRotation = useCallback((value: Cad3dCursorRotation) => setCursorValue('rotation', value), [setCursorValue]);
  return {cursorPosition: position, cursorRotation: rotation, setCursorPosition, setCursorRotation, isCursorCurrent};
}
