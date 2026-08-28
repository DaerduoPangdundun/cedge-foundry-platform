import { Button, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { RuntimeObjectTypeOption } from "../model/types";

type RuntimeObjectTypeProperty = NonNullable<RuntimeObjectTypeOption["properties"]>[number];

export function SqlObjectTypePickerModal({
  activeSqlObjectType,
  activeSqlObjectTypeId,
  activeSqlObjectTypePreviewProperties,
  activeSqlObjectTypeProperties,
  activeSqlObjectTypeSelected,
  filteredObjectTypes,
  objectTypeGroups,
  selectedSqlObjectTypeIds,
  selectedSqlObjectTypeIdSet,
  sqlObjectTypeListTitle,
  sqlObjectTypeSearch,
  closeSqlObjectTypePicker,
  confirmSqlObjectType,
  setActiveSqlObjectTypeId,
  setSqlObjectTypeSearch,
  toggleSqlObjectTypeSelection
}: {
  activeSqlObjectType: RuntimeObjectTypeOption | null;
  activeSqlObjectTypeId: string | null;
  activeSqlObjectTypePreviewProperties: RuntimeObjectTypeProperty[];
  activeSqlObjectTypeProperties: RuntimeObjectTypeProperty[];
  activeSqlObjectTypeSelected: boolean;
  filteredObjectTypes: RuntimeObjectTypeOption[];
  objectTypeGroups: Array<{ name: string; count: number }>;
  selectedSqlObjectTypeIds: string[];
  selectedSqlObjectTypeIdSet: Set<string>;
  sqlObjectTypeListTitle: string;
  sqlObjectTypeSearch: string;
  closeSqlObjectTypePicker: () => void;
  confirmSqlObjectType: () => void;
  setActiveSqlObjectTypeId: (objectTypeId: string) => void;
  setSqlObjectTypeSearch: (search: string) => void;
  toggleSqlObjectTypeSelection: (objectTypeId: string) => void;
}) {
  const i18n = useI18n();

  return (
    <div className="agent-studio-editor__object-modal-backdrop" role="presentation">
      <section className="agent-studio-editor__object-modal" role="dialog" aria-modal="true" aria-label={i18n.t("agentStudio.sqlObjectTypePickerTitle")}>
        <header className="agent-studio-editor__object-modal-searchbar">
          <button className="agent-studio-editor__object-modal-ontology" type="button">
            <span>{i18n.t("agentStudio.allOntologies")}</span>
            <Icon icon="caret-down" size={10} />
          </button>
          <label>
            <Icon icon="search" />
            <input
              autoFocus
              aria-label={i18n.t("agentStudio.searchObjectTypes")}
              onChange={(event) => setSqlObjectTypeSearch(event.currentTarget.value)}
              placeholder={i18n.t("agentStudio.searchShort")}
              type="text"
              value={sqlObjectTypeSearch}
            />
            <button
              className="agent-studio-editor__object-modal-clear"
              disabled={!sqlObjectTypeSearch}
              onClick={() => {
                setSqlObjectTypeSearch("");
              }}
              type="button"
            >
              {i18n.t("agentStudio.clear")}
            </button>
          </label>
          <button aria-label={i18n.t("agentStudio.statusFilter")} type="button"><Icon icon="filter" /></button>
          <button aria-label={i18n.t("common.cancel")} onClick={closeSqlObjectTypePicker} type="button"><Icon icon="cross" /></button>
        </header>
        <div className="agent-studio-editor__object-modal-body">
          <aside className="agent-studio-editor__object-modal-filters">
            <strong>{i18n.t("agentStudio.filters")}</strong>
            <button className="active" type="button">{i18n.t("agentStudio.all")}</button>
            <button type="button">{i18n.t("agentStudio.favorites")}</button>
            <span>{i18n.t("agentStudio.groupsCount", { count: i18n.number(objectTypeGroups.length) })}</span>
            {objectTypeGroups.map((group) => (
              <button key={group.name} type="button">
                <span>{group.name}</span>
                <small>{i18n.number(group.count)}</small>
              </button>
            ))}
          </aside>
          <main className="agent-studio-editor__object-modal-list">
            <strong className="agent-studio-editor__object-modal-results-title">{sqlObjectTypeListTitle}</strong>
            <div className="agent-studio-editor__object-modal-callout">
              <Icon icon="info-sign" />
              <span>{i18n.t("agentStudio.osv1Excluded")}</span>
            </div>
            <strong>{i18n.t("agentStudio.objectTypes")}</strong>
            {filteredObjectTypes.length ? filteredObjectTypes.map((objectType) => {
              const isActive = activeSqlObjectTypeId === objectType.id;
              const isSelected = selectedSqlObjectTypeIdSet.has(objectType.id);
              return (
                <button
                  className={[isActive ? "active" : "", isSelected ? "selected" : ""].filter(Boolean).join(" ")}
                  key={objectType.id}
                  onClick={() => setActiveSqlObjectTypeId(objectType.id)}
                  type="button"
                >
                  <Icon icon={objectType.icon as never} />
                  <span>
                    <strong>{objectType.label}</strong>
                    <small>{objectType.id}</small>
                  </span>
                  {isSelected ? (
                    <Icon className="agent-studio-editor__object-modal-list-check" icon="tick" size={14} />
                  ) : (
                    <span aria-hidden="true" className="agent-studio-editor__object-modal-list-spacer" />
                  )}
                </button>
              );
            }) : (
              <div className="agent-studio-editor__object-modal-empty-list">
                <span />
                <span />
                <span />
                <p>{i18n.t("agentStudio.objectPickerHint")}</p>
              </div>
            )}
          </main>
          <aside className="agent-studio-editor__object-modal-details">
            {activeSqlObjectType ? (
              <div className="agent-studio-editor__object-modal-detail-panel">
                <header>
                  <span className="agent-studio-editor__object-modal-detail-icon">
                    <Icon icon={activeSqlObjectType.icon as never} />
                  </span>
                  <span>
                    <strong>{activeSqlObjectType.label}</strong>
                    <small>{activeSqlObjectType.objectCountStatus === "ready" && activeSqlObjectType.objectCount !== undefined
                      ? i18n.t("agentStudio.objectCount", { count: i18n.number(activeSqlObjectType.objectCount) })
                      : i18n.t(`ontology.objectIndex.${activeSqlObjectType.objectCountStatus ?? "unavailable"}`)}</small>
                  </span>
                  <Button
                    small
                    text={activeSqlObjectTypeSelected ? i18n.t("agentStudio.unselect") : i18n.t("agentStudio.select")}
                    onClick={() => toggleSqlObjectTypeSelection(activeSqlObjectType.id)}
                  />
                </header>
                <a href="#">{i18n.t("agentStudio.dependents", { count: i18n.number(activeSqlObjectType.linkedObjectTypeCount ?? 0) })}</a>
                <p>{activeSqlObjectType.description || i18n.t("agentStudio.noDescription")}</p>
                <div className="agent-studio-editor__object-modal-detail-row">
                  <span>{i18n.t("agentStudio.ontology")}</span>
                  <strong>{activeSqlObjectType.ontologyName ?? i18n.t("agentStudio.runtimeOntology")}</strong>
                </div>
                <div className="agent-studio-editor__object-modal-api-row">
                  <span>{i18n.t("agentStudio.apiName")}</span>
                  <code>{activeSqlObjectType.apiName ?? activeSqlObjectType.id}</code>
                </div>
                <section className="agent-studio-editor__object-modal-properties">
                  <header>
                    <strong>{i18n.t("agentStudio.propertiesWithCount", { count: i18n.number(activeSqlObjectTypeProperties.length) })}</strong>
                    {activeSqlObjectTypeProperties.length > activeSqlObjectTypePreviewProperties.length ? (
                      <button type="button">{i18n.t("agentStudio.seeAll")}</button>
                    ) : null}
                  </header>
                  {activeSqlObjectTypePreviewProperties.length ? activeSqlObjectTypePreviewProperties.map((property) => (
                    <div key={property.id}>
                      <Icon icon={property.required ? "key" : "properties"} size={12} />
                      <span>{property.label}</span>
                      <Tag minimal>{property.type}</Tag>
                    </div>
                  )) : (
                    <small>{i18n.t("agentStudio.noProperties")}</small>
                  )}
                </section>
                <section className="agent-studio-editor__object-modal-linked">
                  <strong>{i18n.t("agentStudio.linkedObjectTypes", { count: i18n.number(activeSqlObjectType.linkedObjectTypeCount ?? 0) })}</strong>
                  <small>{activeSqlObjectType.linkedObjectTypeCount ? i18n.t("agentStudio.selectionOverview") : i18n.t("agentStudio.noLinkedObjectType")}</small>
                </section>
              </div>
            ) : (
              <div className="agent-studio-editor__object-modal-empty">
                <Icon icon="cube-add" size={44} />
                <span>{i18n.t("agentStudio.selectObjectTypeDetails")}</span>
              </div>
            )}
          </aside>
          <aside className={["agent-studio-editor__object-modal-selection", selectedSqlObjectTypeIds.length ? "has-selection" : ""].filter(Boolean).join(" ")}>
            <Icon icon="expand-all" />
            <span>{i18n.t("agentStudio.selectionOverview")}</span>
          </aside>
        </div>
        <footer className="agent-studio-editor__object-modal-footer">
          <Button text={i18n.t("common.cancel")} onClick={closeSqlObjectTypePicker} />
          <Button
            disabled={!selectedSqlObjectTypeIds.length}
            intent="primary"
            text={i18n.t("agentStudio.confirmSelection")}
            onClick={confirmSqlObjectType}
          />
        </footer>
      </section>
    </div>
  );
}
