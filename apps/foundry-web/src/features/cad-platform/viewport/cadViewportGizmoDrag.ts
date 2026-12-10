import {useEffect,useRef,type PointerEvent as ReactPointerEvent} from 'react';
import type {CadViewportMouseNavigationMode} from './cadViewportMouseNavigation';

export type CadViewportGizmoDrag = (down: PointerEvent, move: PointerEvent, mode: CadViewportMouseNavigationMode) => boolean;

/** An axis remains a click until the same physical pointer moves past the drag threshold. */
export function useCadViewportGizmoDrag(begin: CadViewportGizmoDrag | undefined, disabled: boolean) {
  const pending = useRef<{down: PointerEvent; mode: CadViewportMouseNavigationMode} | null>(null);
  const moved = useRef<Element | null>(null);
  useEffect(() => {
    if (!begin || disabled) return;
    const clear = () => {pending.current = null;};
    const move = (event: PointerEvent) => {
      const armed = pending.current;
      if (!armed || event.pointerId !== armed.down.pointerId) return;
      if (!(event.buttons & 1)) {clear();return;}
      if (Math.hypot(event.clientX - armed.down.clientX, event.clientY - armed.down.clientY) < 4) return;
      clear();
      if (begin(armed.down, event, armed.mode) && armed.down.target instanceof Element) {
        moved.current = armed.down.target.closest('button');
      }
    };
    window.addEventListener('pointermove', move, {capture:true,passive:false});
    window.addEventListener('pointerup', clear, true);
    window.addEventListener('pointercancel', clear, true);
    window.addEventListener('blur', clear);
    return () => {
      clear();
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', clear, true);
      window.removeEventListener('pointercancel', clear, true);
      window.removeEventListener('blur', clear);
    };
  }, [begin, disabled]);
  return {
    arm(mode: CadViewportMouseNavigationMode, event: ReactPointerEvent) {
      if (!disabled && begin && event.button === 0 && event.isPrimary) {
        moved.current = null;
        pending.current = {down:event.nativeEvent,mode};
      }
    },
    consumeClick(target: HTMLElement, detail: number) {
      const dragged = moved.current === target;
      moved.current = null;
      return dragged && detail > 0;
    },
  };
}
