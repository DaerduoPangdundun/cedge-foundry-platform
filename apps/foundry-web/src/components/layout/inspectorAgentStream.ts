export type InspectorAgentStreamIntent = {
  kind: "start" | "stop";
  subscriptionPath: string;
  connectionPath?: string;
  cursor?: string;
};

export type InspectorAgentStreamRetry = {
  canRetry: boolean;
  delayMs: number;
  nextRetryCount: number;
};

export const INSPECTOR_AGENT_STREAM_MAX_RETRY_COUNT = 3;

export function inspectorAgentStreamIntent({
  activeSubscriptionPath,
  latestEventId,
  subscriptionPath
}: {
  activeSubscriptionPath: string | null;
  latestEventId?: string;
  subscriptionPath: string;
}): InspectorAgentStreamIntent {
  if (activeSubscriptionPath === subscriptionPath) {
    return { kind: "stop", subscriptionPath };
  }
  return {
    kind: "start",
    connectionPath: inspectorAgentStreamPathWithCursor(subscriptionPath, latestEventId),
    cursor: latestEventId,
    subscriptionPath
  };
}

export function inspectorAgentStreamPathWithCursor(path: string, latestEventId?: string): string {
  if (!latestEventId) return path;
  const [baseWithQuery, hash = ""] = path.split("#", 2);
  const [basePath, query = ""] = baseWithQuery.split("?", 2);
  const params = new URLSearchParams(query);
  if (!params.has("afterEventId")) params.set("afterEventId", latestEventId);
  const nextPath = `${basePath}?${params}`;
  return hash ? `${nextPath}#${hash}` : nextPath;
}

export function inspectorAgentStreamRetryPlan(
  retryCount: number,
  maxRetryCount = INSPECTOR_AGENT_STREAM_MAX_RETRY_COUNT
): InspectorAgentStreamRetry {
  if (retryCount >= maxRetryCount) {
    return {
      canRetry: false,
      delayMs: 0,
      nextRetryCount: retryCount
    };
  }
  const nextRetryCount = retryCount + 1;
  return {
    canRetry: true,
    delayMs: nextRetryCount * 750,
    nextRetryCount
  };
}
