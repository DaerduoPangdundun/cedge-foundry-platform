import type { createWorkspaceDeparture } from "./workspaceDeparture";

type HistoryNavigateEvent = Event & {
  navigationType: "push" | "replace" | "reload" | "traverse";
  destination: { sameDocument: boolean };
  canIntercept: boolean;
  signal: AbortSignal;
  intercept(options: { precommitHandler: () => Promise<void> }): void;
};

type HistoryNavigationHost = Window & {
  navigation?: EventTarget;
  NavigationPrecommitController?: unknown;
};

type DepartureApproval = Pick<ReturnType<typeof createWorkspaceDeparture>, "approve" | "hasGuard">;

/** Run the same save guard before a browser traversal can deliver popstate to the workspace. */
export function installWorkspaceHistoryDeparture(host: HistoryNavigationHost, departure: DepartureApproval) {
  const navigation = host.navigation;
  if (!navigation || typeof host.NavigationPrecommitController !== "function") return undefined;

  const handleNavigate = (rawEvent: Event) => {
    const event = rawEvent as HistoryNavigateEvent;
    if (
      event.navigationType !== "traverse"
      || !event.destination.sameDocument
      || !event.cancelable
      || !event.canIntercept
      || !departure.hasGuard()
    ) return;

    event.intercept({
      async precommitHandler() {
        if (!await departure.approve(event.signal)) {
          throw new DOMException("Workspace navigation canceled", "AbortError");
        }
      }
    });
  };
  navigation.addEventListener("navigate", handleNavigate);
  return () => navigation.removeEventListener("navigate", handleNavigate);
}
