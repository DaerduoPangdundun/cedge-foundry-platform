import { useMemo, useState } from "react";
import type { I18nApi } from "../../../../i18n";
import {
  filterSourceProjectPickerItems,
  sourceProjectPickerCategoryLabelKey,
  sourceProjectPickerDraftProject,
  type SourceProjectPickerCategory,
  type SourceProjectPickerItem
} from "../domain/sourceCreationModel";

export function useSourceProjectPickerDialogController({
  i18n,
  items,
  selectedProject
}: {
  i18n: I18nApi;
  items: SourceProjectPickerItem[];
  selectedProject: SourceProjectPickerItem;
}) {
  const [activeCategory, setActiveCategory] = useState<SourceProjectPickerCategory>("recent");
  const [draftProjectId, setDraftProjectId] = useState(selectedProject.id);
  const [query, setQuery] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const activeCategoryLabel = i18n.t(sourceProjectPickerCategoryLabelKey(activeCategory));
  const visibleProjects = useMemo(() => {
    return filterSourceProjectPickerItems({ activeCategory, query, showHidden, items });
  }, [activeCategory, items, query, showHidden]);
  const draftProject = sourceProjectPickerDraftProject(draftProjectId, visibleProjects, items);

  return {
    activeCategory,
    activeCategoryLabel,
    draftProject,
    draftProjectId,
    query,
    showHidden,
    visibleProjects,
    setActiveCategory,
    setDraftProjectId,
    setQuery,
    setShowHidden
  };
}
