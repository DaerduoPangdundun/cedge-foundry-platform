import { useEffect, useMemo, useRef, useState } from "react";
import type { I18nApi } from "../../../i18n";
import { ProjectCreateMenu } from "../project/ProjectCreateMenu";
import {
  filterNewResourceItems,
  type NewResourceCategory,
  type NewResourceItem
} from "../model/filesProjectModel";
import { type NewResourceAnchor } from "../catalog/filesExplorerCatalog";

type UseProjectCreateMenuControllerOptions = {
  i18n: I18nApi;
  keyboardShortcutEnabled: boolean;
  onNewResource: (item: NewResourceItem) => void;
  onRefreshResourceTypes: () => void;
  resourceTypeItems: NewResourceItem[];
};

export function useProjectCreateMenuController({
  i18n,
  keyboardShortcutEnabled,
  onNewResource,
  onRefreshResourceTypes,
  resourceTypeItems
}: UseProjectCreateMenuControllerOptions) {
  const [newResourceOpen, setNewResourceOpen] = useState(false);
  const [newResourceAnchor, setNewResourceAnchor] = useState<NewResourceAnchor>("toolbar");
  const [newResourceQuery, setNewResourceQuery] = useState("");
  const [newResourceCategory, setNewResourceCategory] = useState<NewResourceCategory>("all");
  const newResourceMenuRef = useRef<HTMLDivElement | null>(null);
  const refreshResourceTypesRef = useRef(onRefreshResourceTypes);
  refreshResourceTypesRef.current = onRefreshResourceTypes;

  useEffect(() => {
    if (!keyboardShortcutEnabled) return;
    function openNewResourceMenuFromKeyboard(event: KeyboardEvent) {
      if (!event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.key.toLowerCase() !== "n") return;
      const target = event.target;
      if (
        target instanceof HTMLInputElement
        || target instanceof HTMLTextAreaElement
        || target instanceof HTMLSelectElement
        || (target instanceof HTMLElement && target.isContentEditable)
      ) return;
      event.preventDefault();
      setNewResourceAnchor("toolbar");
      setNewResourceOpen(true);
      refreshResourceTypesRef.current();
    }
    window.addEventListener("keydown", openNewResourceMenuFromKeyboard);
    return () => window.removeEventListener("keydown", openNewResourceMenuFromKeyboard);
  }, [keyboardShortcutEnabled]);

  useEffect(() => {
    if (!newResourceOpen) return;
    function closeMenu(event: Event) {
      const target = event.target as Node | null;
      if (!target) return;
      if (newResourceMenuRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest(".project-create-anchor")) return;
      closeNewResourceMenu();
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") closeNewResourceMenu();
    }
    window.addEventListener("mousedown", closeMenu);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("mousedown", closeMenu);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [newResourceOpen]);

  const visibleNewResourceItems = useMemo(
    () => filterNewResourceItems(resourceTypeItems.filter((item) => item.canCreate !== false), {
      category: newResourceCategory,
      query: newResourceQuery,
      translate: i18n.t
    }),
    [i18n, newResourceCategory, newResourceQuery, resourceTypeItems]
  );

  function closeNewResourceMenu() {
    setNewResourceOpen(false);
    setNewResourceQuery("");
  }

  function handleNewResource(item: NewResourceItem) {
    closeNewResourceMenu();
    onNewResource(item);
  }

  function toggleNewResourceMenu(anchor: NewResourceAnchor) {
    if (newResourceOpen && newResourceAnchor === anchor) {
      closeNewResourceMenu();
      return;
    }
    setNewResourceAnchor(anchor);
    setNewResourceOpen(true);
    onRefreshResourceTypes();
  }

  function renderNewResourceMenu() {
    return (
      <ProjectCreateMenu
        activeCategory={newResourceCategory}
        descriptionForItem={(item) => i18n.t(item.descriptionKey)}
        items={visibleNewResourceItems}
        menuRef={newResourceMenuRef}
        query={newResourceQuery}
        titleForItem={(item) => i18n.t(item.titleKey)}
        onCategoryChange={setNewResourceCategory}
        onQueryChange={setNewResourceQuery}
        onSelectItem={handleNewResource}
      />
    );
  }

  return {
    newResourceAnchor,
    newResourceOpen,
    renderNewResourceMenu,
    toggleNewResourceMenu
  };
}
