import { Button, InputGroup } from "@blueprintjs/core";
import type { Ref } from "react";
import { useI18n } from "../../../i18n/context";
import {
  newResourceCategories,
  type NewResourceCategory,
  type NewResourceItem
} from "../model/filesProjectModel";
import { ProjectResourceIcon } from "./ProjectWorkspaceFileTableShared";

type ProjectCreateMenuProps = {
  activeCategory: NewResourceCategory;
  descriptionForItem: (item: NewResourceItem) => string;
  items: NewResourceItem[];
  menuRef: Ref<HTMLDivElement>;
  onCategoryChange: (category: NewResourceCategory) => void;
  onQueryChange: (query: string) => void;
  onSelectItem: (item: NewResourceItem) => void;
  query: string;
  titleForItem: (item: NewResourceItem) => string;
};

export function ProjectCreateMenu({
  activeCategory,
  descriptionForItem,
  items,
  menuRef,
  onCategoryChange,
  onQueryChange,
  onSelectItem,
  query,
  titleForItem
}: ProjectCreateMenuProps) {
  const i18n = useI18n();

  return (
    <div ref={menuRef} className="project-create-menu" role="dialog" aria-label={i18n.t("files.newResource.menuTitle")}>
      <div className="project-create-menu__search">
        <InputGroup
          autoFocus
          leftIcon="search"
          placeholder={i18n.t("files.newResource.searchPlaceholder")}
          rightElement={query ? (
            <Button
              aria-label={i18n.t("common.clearSearch")}
              className="project-create-menu__clear"
              icon="cross"
              minimal
              onClick={() => onQueryChange("")}
              onMouseDown={(event) => event.preventDefault()}
              small
              type="button"
            />
          ) : undefined}
          value={query}
          onChange={(event) => onQueryChange(event.currentTarget.value)}
        />
      </div>
      <div className="project-create-menu__body">
        <nav className="project-create-menu__categories" aria-label={i18n.t("files.newResource.categories")}>
          {newResourceCategories.map((category) => (
            <button
              aria-pressed={activeCategory === category.id}
              className={activeCategory === category.id ? "active" : ""}
              key={category.id}
              onClick={() => onCategoryChange(category.id)}
              type="button"
            >
              {i18n.t(category.labelKey)}
            </button>
          ))}
        </nav>
        <div className="project-create-menu__items">
          {items.map((item) => (
            <button
              className="project-create-option"
              key={item.id}
              onClick={() => onSelectItem(item)}
              type="button"
            >
              <ProjectResourceIcon
                resourceType={item.id}
                section={item.section}
                icon={item.icon}
                className="project-create-option__carbon-icon"
              />
              <span>
                <strong>{titleForItem(item)}</strong>
                <small>{descriptionForItem(item)}</small>
              </span>
            </button>
          ))}
          {items.length === 0 ? (
            <div className="project-create-empty">{i18n.t("files.newResource.noMatches")}</div>
          ) : null}
        </div>
      </div>
      <div className="project-create-menu__footer">
        <span>{i18n.t("files.newResource.hotkeys")}</span>
        <kbd>Shift</kbd>
        <kbd>N</kbd>
        <span>{i18n.t("files.newResource.openMenu")}</span>
      </div>
    </div>
  );
}
