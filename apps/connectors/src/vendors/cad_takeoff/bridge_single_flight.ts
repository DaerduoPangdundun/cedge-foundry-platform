export interface KeyedFlightFollower {
  leader: false;
  completion: Promise<void>;
}

export interface KeyedFlightLeader {
  leader: true;
  completion: Promise<void>;
  succeed: () => void;
  fail: (error: unknown) => void;
  release: () => void;
}

export type KeyedFlightLease = KeyedFlightFollower | KeyedFlightLeader;

/**
 * Coalesces same-key work inside one Connector process. Acquisition is
 * synchronous, so no second leader can appear between lookup and insertion.
 */
export class KeyedSingleFlight {
  private readonly flights = new Map<string, Promise<void>>();

  acquire(key: string): KeyedFlightLease {
    const active = this.flights.get(key);
    if (active) return { leader: false, completion: active };

    let resolveCompletion!: () => void;
    let rejectCompletion!: (error: unknown) => void;
    let settled = false;
    const completion = new Promise<void>((resolve, reject) => {
      resolveCompletion = resolve;
      rejectCompletion = reject;
    });
    // A leader is allowed to have no followers. Observe rejection so that a
    // failed leader never creates an unhandled rejection.
    void completion.catch(() => undefined);
    this.flights.set(key, completion);

    return {
      leader: true,
      completion,
      succeed: () => {
        if (settled) return;
        settled = true;
        resolveCompletion();
      },
      fail: (error: unknown) => {
        if (settled) return;
        settled = true;
        rejectCompletion(error);
      },
      release: () => {
        if (this.flights.get(key) === completion) this.flights.delete(key);
      }
    };
  }
}
