const CHUNK_RECOVERY_BUILD_KEY = "foundry.chunk-recovery.build.v1";

type ChunkRecoveryWindow = Pick<Window, "addEventListener" | "location" | "sessionStorage">;

/**
 * A tab can keep an old Vite entry module open after a new deployment removes
 * its content-hashed chunks. Reload once into the current build, while letting
 * repeated failures from the same build reach the normal error boundary.
 */
export function installChunkLoadRecovery(buildId: string, target: ChunkRecoveryWindow = window): void {
  try {
    const recoveredBuild = target.sessionStorage.getItem(CHUNK_RECOVERY_BUILD_KEY);
    if (recoveredBuild && recoveredBuild !== buildId) {
      target.sessionStorage.removeItem(CHUNK_RECOVERY_BUILD_KEY);
    }
  } catch {
    return;
  }

  target.addEventListener("vite:preloadError", (event) => {
    try {
      if (target.sessionStorage.getItem(CHUNK_RECOVERY_BUILD_KEY) === buildId) return;
      target.sessionStorage.setItem(CHUNK_RECOVERY_BUILD_KEY, buildId);
    } catch {
      return;
    }

    event.preventDefault();
    target.location.reload();
  });
}
