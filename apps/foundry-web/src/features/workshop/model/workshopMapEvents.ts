import type {
  WorkshopMapEventBinding,
  WorkshopMapEventTrigger
} from "#shared/workshop";
import type { ActionType } from "../../../shared/types";
import type {
  Page,
  PlacedWidget,
  WorkshopMapRuntimeEvent
} from "../workshopTypes";

export function workshopMapEventNavigationPageId(
  bindings: readonly WorkshopMapEventBinding[],
  trigger: WorkshopMapEventTrigger,
  availablePageIds: ReadonlySet<string>
): string | undefined {
  const pageId = bindings.find((binding) => (
    binding.trigger === trigger && binding.effect.type === "navigate_page"
  ))?.effect.pageId;
  return pageId && availablePageIds.has(pageId) ? pageId : undefined;
}

export function runWorkshopMapRuntimeEvent({
  actions,
  event,
  pages,
  selectPage,
  submitAction,
  widget
}: {
  actions: ActionType[];
  event: WorkshopMapRuntimeEvent;
  pages: Page[];
  selectPage: (pageId: string) => void;
  submitAction: (
    widget: PlacedWidget,
    action: ActionType,
    values: Record<string, string>
  ) => void;
  widget?: PlacedWidget;
}) {
  const pageId = workshopMapEventNavigationPageId(
    widget?.mapEventBindings ?? [],
    event.trigger,
    new Set(pages.map((page) => page.id))
  );
  if (pageId) selectPage(pageId);
  if (
    event.trigger !== "create_new_map"
    || !event.savedMapRid
    || !widget?.mapCreatedActionId
  ) return;
  const action = actions.find((candidate) => candidate.id === widget.mapCreatedActionId);
  if (!action) return;
  const parameterId = widget.mapCreatedActionSavedMapRidParameterId;
  submitAction(widget, action, parameterId ? { [parameterId]: event.savedMapRid } : {});
}
