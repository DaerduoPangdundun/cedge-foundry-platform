import type {
  PlatformApplicationSummary,
  PlatformOperationalApplicationSituationResponse
} from "#shared/applications";
import { apiGet } from "../../../shared/api";
import { withProjectResourceQuery } from "../../../shared/project-query";
import {
  operationalApplicationBinding,
  type OperationalObjectFocus
} from "../../operational-app/model/operationalApplication";

export const OPERATIONAL_SITUATION_MAX_SOURCE_ITEMS = 100;

export function gothamSituationPath(
  application: PlatformApplicationSummary,
  limitPerSource = 25,
  at?: string,
  focus?: OperationalObjectFocus | null
): string | null {
  const binding = operationalApplicationBinding(application);
  if (!binding) return null;
  const path = withProjectResourceQuery(
    `/api/operational-apps/${encodeURIComponent(application.applicationId)}/situation`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
  const url = new URL(path, "http://localhost");
  url.searchParams.set("limitPerSource", String(Math.max(1, Math.min(Math.floor(limitPerSource), 100))));
  if (at) url.searchParams.set("at", normalizedReplayAt(at));
  if (!at && focus?.objectTypeId && focus.objectId) {
    if (focus.objectSetId) {
      url.searchParams.set("focusObjectSetId", focus.objectSetId);
    }
    url.searchParams.set("focusObjectTypeId", focus.objectTypeId);
    url.searchParams.set("focusObjectId", focus.objectId);
  }
  return `${url.pathname}${url.search}`;
}

export function gothamSituationMatchesApplication(
  situation: PlatformOperationalApplicationSituationResponse,
  application: PlatformApplicationSummary,
  at?: string
): boolean {
  const binding = operationalApplicationBinding(application);
  const projectionMatches = at
    ? situation.projection.mode === "historical"
      && situation.projection.requestedAt === normalizedReplayAt(at)
    : situation.projection.mode === "current";
  const versionMatches = at ? true : situation.applicationVersion === application.version;
  return Boolean(
    binding
    && situation.applicationId === application.applicationId
    && versionMatches
    && situation.scope.projectId === binding.projectId
    && situation.scope.resourceId === binding.resourceId
    && situation.scope.resourceType === binding.resourceType
    && projectionMatches
  );
}

export async function loadGothamSituation(
  application: PlatformApplicationSummary,
  signal?: AbortSignal,
  focus?: OperationalObjectFocus | null,
  limitPerSource = 25
): Promise<PlatformOperationalApplicationSituationResponse> {
  const path = gothamSituationPath(application, limitPerSource, undefined, focus);
  if (!path) throw new Error("The selected application does not have a supported situation binding.");
  return apiGet<PlatformOperationalApplicationSituationResponse>(path, { signal });
}

export async function loadGothamHistoricalSituation(
  application: PlatformApplicationSummary,
  at: string,
  signal?: AbortSignal
): Promise<PlatformOperationalApplicationSituationResponse> {
  const path = gothamSituationPath(application, 25, at);
  if (!path) throw new Error("The selected application does not have a supported historical situation binding.");
  return apiGet<PlatformOperationalApplicationSituationResponse>(path, { signal });
}

function normalizedReplayAt(value: string): string {
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) throw new Error("Replay time must be an ISO-8601 timestamp.");
  return timestamp.toISOString();
}
