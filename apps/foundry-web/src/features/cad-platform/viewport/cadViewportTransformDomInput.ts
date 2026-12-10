export interface CadViewportTransformDomHandlers {
  up(event: PointerEvent): void;
  lostCapture(event: PointerEvent): void;
  keydown(event: KeyboardEvent): void;
  keyup(event: KeyboardEvent): void;
  move(event: PointerEvent): void;
  down(event: PointerEvent): void;
  blur(event: Event): void;
  context(event: Event): void;
  pointerCancel(event: PointerEvent): void;
}

/** Preserve the existing listener order relative to the other viewport drivers. */
export function bindCadViewportTransformDomInput(canvas: HTMLCanvasElement, input: CadViewportTransformDomHandlers) {
  window.addEventListener('pointerup', input.up, true);
  canvas.addEventListener('lostpointercapture', input.lostCapture);
  canvas.addEventListener('keydown', input.keydown, true);
  canvas.addEventListener('keyup', input.keyup, true);
  window.addEventListener('pointermove', input.move, true);
  window.addEventListener('pointerdown', input.down, true);
  window.addEventListener('blur', input.blur);
  canvas.addEventListener('contextmenu', input.context, true);
  canvas.addEventListener('blur', input.blur);
  window.addEventListener('pointercancel', input.pointerCancel, true);
  let detached = false;
  return () => {
    if (detached) return;
    detached = true;
    window.removeEventListener('pointerup', input.up, true);
    canvas.removeEventListener('lostpointercapture', input.lostCapture);
    canvas.removeEventListener('keydown', input.keydown, true);
    canvas.removeEventListener('keyup', input.keyup, true);
    window.removeEventListener('pointermove', input.move, true);
    window.removeEventListener('pointerdown', input.down, true);
    window.removeEventListener('blur', input.blur);
    canvas.removeEventListener('contextmenu', input.context, true);
    canvas.removeEventListener('blur', input.blur);
    window.removeEventListener('pointercancel', input.pointerCancel, true);
  };
}
