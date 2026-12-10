interface StartupPersistence {
  ready(): Promise<void>;
  close?(): Promise<void>;
}

/** Settle the initial database handshake before synchronous owner construction
 * can occupy the event loop. Ownership transfers only after initialization. */
export async function initializeCoreRuntimeWithReadyPersistence<P extends StartupPersistence, S>(
  createPersistence: () => P,
  createServices: (persistence: P) => S,
  initializeServices: (services: S) => Promise<S>
): Promise<S> {
  const persistence = createPersistence();
  try {
    await persistence.ready();
    return await initializeServices(createServices(persistence));
  } catch (error) {
    try {
      await persistence.close?.();
    } catch {
      // Preserve the startup failure rather than replacing it with cleanup.
    }
    throw error;
  }
}
