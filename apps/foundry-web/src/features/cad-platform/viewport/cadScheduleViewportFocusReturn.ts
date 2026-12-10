import type {CadViewportFocusLease} from './useCadViewportFocusTarget';

/** Only an explicit, still-mounted close may arm this one-frame return ticket.
 * Unmount/revocation alone must not call it. It conveys no model authority. */
export function cadScheduleViewportFocusReturn(
  lease: CadViewportFocusLease | null | undefined,
  closingBoundary?: HTMLElement | null,
): () => void {
  if (!lease || !lease.target.isConnected) return () => {};
  try { if (!lease.isCurrent()) return () => {}; } catch { return () => {}; }
  const target = lease.target, ownerDocument = target.ownerDocument;
  const closingArea = closingBoundary?.closest<HTMLElement>('.bp6-overlay') ?? closingBoundary ?? null;
  const closingFocus = ownerDocument.activeElement;
  let active = true, frame: number | undefined;
  const cancel = () => {
    if (!active) return;
    active = false;
    window.removeEventListener('pointerdown', cancel, true);
    window.removeEventListener('keydown', cancel, true);
    window.removeEventListener('blur', cancel);
    window.removeEventListener('focusin', focus, true);
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  };
  const focus = (event: FocusEvent) => {
    const next = event.target;
    if (next === ownerDocument.body || next === target) return;
    if (next === closingFocus && next instanceof Node && closingArea?.contains(next)) return;
    if (next instanceof HTMLElement && next.closest('input,textarea,select,[contenteditable="true"]')) { cancel(); return; }
    if (next instanceof Node && closingArea?.contains(next)) return;
    cancel();
  };
  window.addEventListener('pointerdown', cancel, true);
  window.addEventListener('keydown', cancel, true);
  window.addEventListener('blur', cancel);
  window.addEventListener('focusin', focus, true);
  frame = requestAnimationFrame(() => {
    frame = undefined;
    if (!active) return;
    // Retire the ticket before reading external lease state or producing focus.
    cancel();
    try {
      if (!lease.isCurrent() || !target.isConnected) return;
      const focused = ownerDocument.activeElement;
      if (focused === target) return;
      if (focused == null || focused === ownerDocument.body || closingArea?.contains(focused))
        target.focus({preventScroll: true});
    } catch { /* A revoked/broken DOM lease must not steal another focus. */ }
  });
  return cancel;
}
