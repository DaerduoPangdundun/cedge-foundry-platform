export type WorkspaceDepartureGuard = () => Promise<boolean>;

/** Keep the latest shell navigation intent while a product saves. */
export function createWorkspaceDeparture() {
  let guard: WorkspaceDepartureGuard | undefined;
  let latestIntent = 0;
  function whenAllowed(commit: () => void, signal?: AbortSignal): boolean | Promise<boolean> {
    if (signal?.aborted) return false;
    const intent = ++latestIntent;
    const activeGuard = guard;
    if (!activeGuard) {
      commit();
      return true;
    }
    return activeGuard().then((allowed) => {
      if (!allowed || signal?.aborted || intent !== latestIntent || guard !== activeGuard) return false;
      commit();
      return true;
    }, () => false);
  }

  return {
    register(next: WorkspaceDepartureGuard) {
      guard = next;
      return () => {
        if (guard === next) guard = undefined;
      };
    },
    hasGuard: () => guard !== undefined,
    approve: (signal: AbortSignal) => whenAllowed(() => undefined, signal),
    run(commit: () => void) {
      void whenAllowed(commit);
    }
  };
}
