type Flight<T> = {
  controller: AbortController;
  consumers: number;
  settled: boolean;
  abortTimer?: ReturnType<typeof setTimeout>;
  promise: Promise<T>;
};

/**
 * Coalesces concurrent work by key while preserving cancellation ownership.
 *
 * A consumer abort only detaches that consumer. The shared operation is
 * aborted after the current task when no consumers remain, which lets React
 * StrictMode cleanup/remount cycles rejoin the same request.
 */
export class AbortableSingleFlight<T> {
  private readonly flights = new Map<string, Flight<T>>();

  run(
    key: string,
    execute: (signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> {
    if (signal?.aborted) return Promise.reject(abortReason(signal));
    let flight = this.flights.get(key);
    if (!flight) {
      const controller = new AbortController();
      const created = {
        controller,
        consumers: 0,
        settled: false,
        promise: Promise.resolve().then(() => execute(controller.signal))
      } satisfies Flight<T>;
      flight = created;
      this.flights.set(key, created);
      created.promise.then(
        () => this.complete(key, created),
        () => this.complete(key, created)
      );
    }
    return this.join(flight, signal);
  }

  private join(flight: Flight<T>, signal?: AbortSignal): Promise<T> {
    if (flight.abortTimer) {
      clearTimeout(flight.abortTimer);
      flight.abortTimer = undefined;
    }
    flight.consumers += 1;
    return new Promise((resolve, reject) => {
      let active = true;
      const release = () => {
        if (!active) return false;
        active = false;
        signal?.removeEventListener("abort", onAbort);
        flight.consumers -= 1;
        if (!flight.settled && flight.consumers === 0) {
          flight.abortTimer = setTimeout(() => {
            flight.abortTimer = undefined;
            if (!flight.settled && flight.consumers === 0) {
              flight.controller.abort();
            }
          }, 0);
        }
        return true;
      };
      const onAbort = () => {
        if (!release()) return;
        reject(abortReason(signal!));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      if (signal?.aborted) {
        onAbort();
        return;
      }
      flight.promise.then(
        (value) => {
          if (release()) resolve(value);
        },
        (error) => {
          if (release()) reject(error);
        }
      );
    });
  }

  private complete(key: string, flight: Flight<T>): void {
    flight.settled = true;
    if (flight.abortTimer) clearTimeout(flight.abortTimer);
    if (this.flights.get(key) === flight) this.flights.delete(key);
  }
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason
    ?? new DOMException("Operation aborted", "AbortError");
}
