import type {
  DataConnectionSyncRunRecord,
  DataConnectionSyncScheduleOperationalPolicy
} from "#shared/data-connection";

type SourceEventTimePolicy = Extract<
  DataConnectionSyncScheduleOperationalPolicy["eventTime"],
  { mode: "source_event_time" }
>;

export interface DataConnectionOperationalPolicyValidationOptions {
  /** The evaluation instant is injectable so a run can be validated deterministically. */
  now?: string;
}

/**
 * Validates the portions of an operational schedule policy that can be proven
 * from the connector run artifact. A non-empty result is a materialization
 * blocker; callers must not commit a mirror when these diagnostics exist.
 */
export function dataConnectionOperationalPolicyBlockers(
  policy: DataConnectionSyncScheduleOperationalPolicy,
  run: DataConnectionSyncRunRecord,
  options: DataConnectionOperationalPolicyValidationOptions = {}
): string[] {
  if (run.status !== "completed") return [];
  const nowMs = Date.parse(options.now ?? new Date().toISOString());
  if (!Number.isFinite(nowMs)) {
    return ["Data Connection operational policy could not be evaluated because the evaluation timestamp is invalid."];
  }

  const blockers: string[] = [];
  const eventTimeValues = policy.eventTime.mode === "source_event_time"
    ? sourceEventTimeValues(policy.eventTime, run, blockers, nowMs)
    : [];

  const freshestObservedAt = policy.eventTime.mode === "source_event_time"
    ? eventTimeValues.length ? Math.max(...eventTimeValues) : undefined
    : Date.parse(run.finishedAt);

  if (freshestObservedAt === undefined) {
    // An empty snapshot has no source records whose age could violate an SLO.
    // A non-empty run without a usable processing timestamp is not safe to commit.
    if ((run.rows ?? 0) > 0) {
      blockers.push(
        "Data Connection freshness objective could not be proven because the run has rows but no valid observed timestamp."
      );
    }
  } else if (!Number.isFinite(freshestObservedAt)) {
    blockers.push("Data Connection freshness objective could not be proven because the run finishedAt timestamp is invalid.");
  } else if (nowMs - freshestObservedAt > policy.freshnessObjective.maxDataAgeSeconds * 1000) {
    blockers.push(
      `Data Connection freshness objective exceeded: observed data is older than ${policy.freshnessObjective.maxDataAgeSeconds} seconds.`
    );
  }

  return uniqueStrings(blockers);
}

function sourceEventTimeValues(
  eventTime: SourceEventTimePolicy,
  run: DataConnectionSyncRunRecord,
  blockers: string[],
  nowMs: number
): number[] {
  const field = eventTime.field;
  const tabularArtifacts = (run.artifacts ?? []).filter((artifact) =>
    artifact.kind === "snapshot_table" || artifact.kind === "change_events"
  );
  const fieldArtifacts = tabularArtifacts
    .map((artifact) => ({
      artifact,
      fieldIndex: artifact.fields?.findIndex((candidate) =>
        candidate.name === field || candidate.sourceField === field
      ) ?? -1
    }))
    .filter(({ fieldIndex }) => fieldIndex >= 0);
  const nonEmptyTabularArtifacts = tabularArtifacts.filter((artifact) =>
    (artifact.rowCount ?? artifact.rows?.length ?? 0) > 0
  );

  if (!fieldArtifacts.length && (run.rows ?? 0) > 0) {
    blockers.push(
      `Data Connection source event-time field "${field}" was not present in any materialized tabular artifact.`
    );
    return [];
  }
  for (const artifact of nonEmptyTabularArtifacts) {
    const hasField = fieldArtifacts.some((candidate) => candidate.artifact.artifactId === artifact.artifactId);
    if (!hasField) {
      blockers.push(
        `Data Connection source event-time field "${field}" was not present in artifact ${artifact.artifactId}.`
      );
    }
  }

  const values: number[] = [];
  for (const { artifact, fieldIndex } of fieldArtifacts) {
    for (const row of artifact.rows ?? []) {
      const raw = row[fieldIndex]?.trim() ?? "";
      if (!raw) {
        blockers.push(
          `Data Connection source event-time field "${field}" contains an empty value in artifact ${artifact.artifactId}.`
        );
        continue;
      }
      const parsed = Date.parse(raw);
      if (!Number.isFinite(parsed)) {
        blockers.push(
          `Data Connection source event-time field "${field}" contains an invalid timestamp in artifact ${artifact.artifactId}.`
        );
        continue;
      }
      values.push(parsed);
    }
  }

  if ((run.rows ?? 0) > 0 && !values.length) {
    blockers.push(
      `Data Connection source event-time field "${field}" could not be proven for the non-empty run.`
    );
  }

  // A source clock that is ahead of the evaluation clock is unsafe for a
  // freshness watermark. maxLatenessSeconds is used as the explicit clock
  // skew allowance; no implicit tolerance is invented.
  const futureCutoff = nowMs + eventTime.maxLatenessSeconds * 1000;
  if (values.some((value) => value > futureCutoff)) {
    blockers.push(
      `Data Connection source event-time field "${field}" contains a timestamp beyond the configured ${eventTime.maxLatenessSeconds}-second clock-skew allowance.`
    );
  }
  return values;
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}
