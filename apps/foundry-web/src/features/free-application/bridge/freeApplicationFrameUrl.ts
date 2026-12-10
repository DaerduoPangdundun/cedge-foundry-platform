import type { PlatformApplicationLaunchResponse } from "#shared/applications";

/** Navigate to a sealed document so the parent SPA's strict CSP is not inherited by srcDoc. */
export function freeApplicationFrameUrl(launch: PlatformApplicationLaunchResponse): string {
  const url = new URL(launch.artifact.loadPath, window.location.origin);
  if (url.origin !== window.location.origin
    || url.pathname !== `/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/artifact`
    || !/^[a-f0-9]{64}$/u.test(launch.artifact.sha256)) {
    throw new Error("Application frame is outside its published artifact binding.");
  }
  url.searchParams.set("projectId", launch.binding.projectId);
  url.searchParams.set("version", String(launch.binding.applicationVersion));
  url.searchParams.set("format", "html");
  url.searchParams.set("sha256", launch.artifact.sha256);
  return `${url.pathname}${url.search}`;
}
