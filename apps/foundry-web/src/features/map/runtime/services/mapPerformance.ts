export type MapPerformanceStage =
  | "catalog"
  | "resource"
  | "resource_restore"
  | "overlay_catalog"
  | "overlay_content"
  | "object_records"
  | "function"
  | "interactive";

export type MapPerformanceStatus = "completed" | "failed" | "aborted";

export type MapPerformanceDetails = Readonly<
  Record<string, string | number | boolean | undefined>
>;

export type MapPerformanceObservation = {
  name: `foundry.map.${MapPerformanceStage}`;
  stage: MapPerformanceStage;
  status: MapPerformanceStatus;
  startedAt: number;
  durationMs: number;
  observedAt: string;
  details: MapPerformanceDetails;
};

declare global {
  interface Window {
    __FOUNDRY_MAP_PERFORMANCE__?: readonly MapPerformanceObservation[];
  }
}

const MAP_PERFORMANCE_OBSERVATION_LIMIT = 200;
const observations: MapPerformanceObservation[] = [];

export function mapPerformanceNow(): number {
  return typeof globalThis.performance?.now === "function"
    ? globalThis.performance.now()
    : Date.now();
}

export async function measureMapPerformance<T>(
  stage: MapPerformanceStage,
  details: MapPerformanceDetails,
  operation: () => Promise<T>,
  resultDetails?: (result: T) => MapPerformanceDetails
): Promise<T> {
  const startedAt = mapPerformanceNow();
  try {
    const result = await operation();
    recordMapPerformance(
      stage,
      startedAt,
      "completed",
      { ...details, ...(resultDetails?.(result) ?? {}) }
    );
    return result;
  } catch (error) {
    recordMapPerformance(
      stage,
      startedAt,
      isAbortError(error) ? "aborted" : "failed",
      details
    );
    throw error;
  }
}

export function recordMapPerformance(
  stage: MapPerformanceStage,
  startedAt: number,
  status: MapPerformanceStatus,
  details: MapPerformanceDetails = {}
): MapPerformanceObservation {
  const durationMs = roundedDuration(mapPerformanceNow() - startedAt);
  const observation: MapPerformanceObservation = {
    name: `foundry.map.${stage}`,
    stage,
    status,
    startedAt,
    durationMs,
    observedAt: new Date().toISOString(),
    details: cleanDetails(details)
  };
  observations.push(observation);
  if (observations.length > MAP_PERFORMANCE_OBSERVATION_LIMIT) {
    observations.splice(
      0,
      observations.length - MAP_PERFORMANCE_OBSERVATION_LIMIT
    );
  }
  publishMapPerformanceObservation(observation);
  return observation;
}

export function mapPerformanceSnapshot(): readonly MapPerformanceObservation[] {
  return [...observations];
}

export function resetMapPerformanceForTests(): void {
  observations.splice(0, observations.length);
  if (typeof window !== "undefined") {
    window.__FOUNDRY_MAP_PERFORMANCE__ = [];
  }
}

function publishMapPerformanceObservation(
  observation: MapPerformanceObservation
): void {
  if (typeof globalThis.performance?.measure === "function") {
    try {
      globalThis.performance.measure(observation.name, {
        start: observation.startedAt,
        duration: observation.durationMs,
        detail: {
          status: observation.status,
          ...observation.details
        }
      });
    } catch {
      // The bounded diagnostic snapshot remains available on older browsers.
    }
  }
  if (typeof window === "undefined") return;
  window.__FOUNDRY_MAP_PERFORMANCE__ = [...observations];
  if (typeof CustomEvent === "function") {
    window.dispatchEvent(new CustomEvent(
      "foundry:map-performance",
      { detail: observation }
    ));
  }
}

function cleanDetails(details: MapPerformanceDetails): MapPerformanceDetails {
  return Object.fromEntries(
    Object.entries(details).filter(([, value]) => value !== undefined)
  ) as MapPerformanceDetails;
}

function roundedDuration(value: number): number {
  return Math.max(0, Math.round(value * 100) / 100);
}

function isAbortError(error: unknown): boolean {
  return typeof DOMException !== "undefined" && error instanceof DOMException
    ? error.name === "AbortError"
    : Boolean(
        error
        && typeof error === "object"
        && "name" in error
        && (error as { name?: unknown }).name === "AbortError"
      );
}
