/** Concurrent readers share the same request. A write can supersede an older
 * snapshot without letting its completion reset the newer loading state. */
export function dataConnectionRefresh() {
  let pending: Promise<void> | undefined;
  return {
    invalidate() { pending = undefined; },
    load<T>(
      read: () => Promise<T>,
      commit: (value: T) => void,
      setLoading: (loading: boolean) => void,
      reportError: (reason: unknown) => void,
      isCurrent: () => boolean
    ): Promise<void> {
      setLoading(true);
      if (pending) return pending;
      const current = () => isCurrent() && pending === request;
      const request: Promise<void> = read()
        .then(value => { if (current()) commit(value); })
        .catch(reason => { if (current()) reportError(reason); })
        .finally(() => {
          if (current()) setLoading(false);
          if (pending === request) pending = undefined;
        });
      pending = request;
      return request;
    }
  };
}
