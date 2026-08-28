import type {
  PlatformObjectRecord,
  PlatformObjectTotalMode,
  PlatformSavedObjectSetResponse
} from "#shared/objects";

export type WorkshopSavedObjectSetHydrationVariable = {
  id: string;
  objectTypeId: string;
  savedObjectSetId: string;
};

export type WorkshopSavedObjectSetHydrationResult =
  | {
      state: "ready";
      variableId: string;
      objectSetId: string;
      records: PlatformObjectRecord[];
      metadata: {
        returned: number;
        total: number;
        totalMode: PlatformObjectTotalMode;
        membershipVersion: string;
        savedAt: string;
      };
    }
  | {
      state: "error";
      variableId: string;
      objectSetId: string;
      error: string;
    };

type SavedObjectSetLoadOutcome =
  | { state: "ready"; response: PlatformSavedObjectSetResponse }
  | { state: "error"; error: string };

/**
 * Hydrates Saved ObjectSet variables without allowing one failed request to
 * poison the whole Workshop. Requests are deduplicated by Saved ObjectSet id
 * and bounded so large applications do not create a rate-limit burst.
 */
export async function hydrateWorkshopSavedObjectSets({
  variables,
  concurrency = 4,
  signal,
  loadObjectSet
}: {
  variables: readonly WorkshopSavedObjectSetHydrationVariable[];
  concurrency?: number;
  signal?: AbortSignal;
  loadObjectSet: (
    objectSetId: string,
    signal?: AbortSignal
  ) => Promise<PlatformSavedObjectSetResponse>;
}): Promise<WorkshopSavedObjectSetHydrationResult[]> {
  throwIfAborted(signal);
  const objectSetIds = Array.from(new Set(variables.map((variable) => variable.savedObjectSetId)));
  const outcomes = new Map<string, SavedObjectSetLoadOutcome>();
  const workerCount = Math.min(
    objectSetIds.length,
    Math.max(1, Math.min(8, Math.floor(concurrency) || 1))
  );
  let nextIndex = 0;

  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (true) {
      throwIfAborted(signal);
      const index = nextIndex;
      nextIndex += 1;
      const objectSetId = objectSetIds[index];
      if (!objectSetId) return;
      try {
        const response = await loadObjectSet(objectSetId, signal);
        throwIfAborted(signal);
        outcomes.set(objectSetId, { state: "ready", response });
      } catch (error) {
        if (signal?.aborted || isAbortError(error)) throw error;
        outcomes.set(objectSetId, {
          state: "error",
          error: errorMessage(error)
        });
      }
    }
  }));

  throwIfAborted(signal);
  return variables.map((variable) => resultForVariable(variable, outcomes));
}

function resultForVariable(
  variable: WorkshopSavedObjectSetHydrationVariable,
  outcomes: ReadonlyMap<string, SavedObjectSetLoadOutcome>
): WorkshopSavedObjectSetHydrationResult {
  const outcome = outcomes.get(variable.savedObjectSetId);
  if (!outcome || outcome.state === "error") {
    return {
      state: "error",
      variableId: variable.id,
      objectSetId: variable.savedObjectSetId,
      error: outcome?.error ?? "Saved ObjectSet did not return a result."
    };
  }

  const response = outcome.response;
  const returnedObjectTypeId = response.objectSet.objectTypeId
    ?? response.objectSet.query.objectTypeId;
  if (returnedObjectTypeId !== variable.objectTypeId) {
    return {
      state: "error",
      variableId: variable.id,
      objectSetId: variable.savedObjectSetId,
      error: returnedObjectTypeId
        ? `Saved ObjectSet type ${returnedObjectTypeId} does not match ${variable.objectTypeId}.`
        : `Saved ObjectSet does not declare the required type ${variable.objectTypeId}.`
    };
  }
  const mismatchedRecord = response.records.find(
    (record) => record.objectTypeId !== variable.objectTypeId
  );
  if (mismatchedRecord) {
    return {
      state: "error",
      variableId: variable.id,
      objectSetId: variable.savedObjectSetId,
      error: `Record ${mismatchedRecord.objectId} has type ${mismatchedRecord.objectTypeId}; expected ${variable.objectTypeId}.`
    };
  }

  return {
    state: "ready",
    variableId: variable.id,
    objectSetId: variable.savedObjectSetId,
    records: response.records,
    metadata: {
      returned: response.records.length,
      total: response.objectSet.objectIdsTotal ?? response.objectSet.total,
      totalMode: response.objectSet.objectIdsTotalMode ?? "exact",
      membershipVersion: response.objectSet.membershipVersion,
      savedAt: response.objectSet.updatedAt ?? response.objectSet.savedAt
    }
  };
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  throw signal.reason ?? new DOMException("Operation aborted", "AbortError");
}

function isAbortError(error: unknown): boolean {
  return Boolean(
    error
    && typeof error === "object"
    && "name" in error
    && error.name === "AbortError"
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return "Saved ObjectSet request failed.";
}
