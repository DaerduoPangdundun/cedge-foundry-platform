export type CadPaintScheduler = { schedule: () => void; dispose: () => void };

/** Yield between offscreen paint batches without waiting for a display frame. */
export function createCadPaintScheduler(batch: () => void): CadPaintScheduler {
  let disposed = false, queued = false, frame = 0;
  const channel = typeof MessageChannel === "undefined" ? null : new MessageChannel();
  const run = () => {
    queued = false;
    if (!disposed) batch();
  };
  if (channel) channel.port1.onmessage = run;
  return {
    schedule() {
      if (disposed || queued) return;
      queued = true;
      if (channel) channel.port2.postMessage(null);
      else frame = requestAnimationFrame(run);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      queued = false;
      if (channel) {
        channel.port1.onmessage = null;
        channel.port1.close();
        channel.port2.close();
      } else cancelAnimationFrame(frame);
    }
  };
}
