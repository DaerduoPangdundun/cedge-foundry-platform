/** Opt-in development diagnostics. Measures browser main-thread frames, not GPU FPS. */
export function createCadViewerInteractionMetrics(canvas: HTMLCanvasElement) {
  let active = false, started = 0, ended = 0, previousFrame = 0, pendingInput: number | null = null;
  let frame: number | null = null, frames = 0, moves = 0, trustedMoves = 0, renders = 0;
  let maxRenderMs = 0, longTasks = 0, longTaskMs = 0, maxLongTaskMs = 0;
  let visibilityAtStart: DocumentVisibilityState | null = null;
  const gaps: number[] = [], latencies: number[] = [];
  const append = (values: number[], value: number) => { if (values.length === 512) values.shift(); values.push(value); };
  const percentile = (values: number[], fraction: number) => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    return Number(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)]!.toFixed(3));
  };
  const publish = () => {
    canvas.dataset.interactionMetrics = JSON.stringify({ kind: "cad_browser_interaction_metrics", sampleLimit: 512,
      active, visibilityAtStart, visibilityAtEnd: document.visibilityState,
      durationMs: Number(((ended || performance.now()) - started).toFixed(3)), pointerMoves: moves,
      trustedPointerMoves: trustedMoves, animationFrames: frames, frameSamples: gaps.length,
      frameGapP50Ms: percentile(gaps, .5), frameGapP95Ms: percentile(gaps, .95), maxFrameGapMs: gaps.length ? Math.max(...gaps) : null,
      inputToFrameP95Ms: percentile(latencies, .95), paintsWhileHeld: renders, maxPaintWhileHeldMs: maxRenderMs,
      longTasks, longTaskMs, maxLongTaskMs });
  };
  const tick = (now: number) => {
    if (!active) return;
    if (previousFrame) append(gaps, now - previousFrame);
    previousFrame = now; frames += 1;
    if (pendingInput !== null) { append(latencies, Math.max(0, now - pendingInput)); pendingInput = null; }
    frame = requestAnimationFrame(tick);
  };
  const observer = typeof PerformanceObserver !== "undefined" && PerformanceObserver.supportedEntryTypes?.includes("longtask")
    ? new PerformanceObserver(list => {
      for (const entry of list.getEntries()) if (started && entry.startTime >= started && (!ended || entry.startTime <= ended)) {
        longTasks += 1; longTaskMs += entry.duration; maxLongTaskMs = Math.max(maxLongTaskMs, entry.duration);
      }
      if (started) publish();
    }) : null;
  observer?.observe({ entryTypes: ["longtask"] });
  return {
    begin() {
      if (frame !== null) cancelAnimationFrame(frame);
      active = true; started = performance.now(); ended = previousFrame = 0; pendingInput = null;
      visibilityAtStart = document.visibilityState;
      frames = moves = trustedMoves = renders = maxRenderMs = longTasks = longTaskMs = maxLongTaskMs = 0;
      gaps.length = latencies.length = 0;
      frame = requestAnimationFrame(tick); publish();
    },
    input(timeStamp: number, trusted: boolean) {
      if (!active) return;
      moves += 1; if (trusted) trustedMoves += 1;
      const relativeTime = timeStamp > performance.timeOrigin ? timeStamp - performance.timeOrigin : timeStamp;
      pendingInput = relativeTime;
    },
    painted(durationMs: number) { if (active) { renders += 1; maxRenderMs = Math.max(maxRenderMs, durationMs); } },
    end() {
      if (!active) return;
      active = false; ended = performance.now();
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null; publish();
    },
    dispose() { if (frame !== null) cancelAnimationFrame(frame); observer?.disconnect(); }
  };
}
