import type {
  DeveloperApplicationRecord,
  DeveloperApplicationResourceSelection,
  DeveloperApplicationValidationResult
} from "#shared/developer-applications";
import { DEVELOPER_APPLICATION_RESOURCE_LIMIT } from "#shared/developer-applications";
import { Button, Callout, Card, Checkbox, Icon, InputGroup, NonIdealState, Spinner, Tag, Toast } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import "../../../../styles/vendor/blueprint-toast.scss";
import {
  loadDeveloperApplicationResourceCatalog,
  replaceDeveloperApplicationResources,
  validateDeveloperApplication,
  type DeveloperApplicationResourceCatalog
} from "../../developerConsoleClient";
import { DeveloperApplicationResourcePicker } from "./DeveloperApplicationResourcePicker";
import {
  cloneSelection,
  osdkObjectDependencyCounts,
  resourceCategories,
  resourceSelectionChangeCount,
  resourceSelectionCount,
  resourceSelectionsEqual,
  selectedResourceIds,
  selectionWithResourceIds,
  type ResourceCategoryId
} from "./DeveloperApplicationResourcesModel";
import { ResourceValidationCallout } from "./ResourceValidationCallout";

export function DeveloperApplicationResourcesPanel({ application, onApplicationChanged }: {
  application: DeveloperApplicationRecord;
  onApplicationChanged: (application: DeveloperApplicationRecord) => void;
}) {
  const i18n = useI18n();
  const [catalog, setCatalog] = useState<DeveloperApplicationResourceCatalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [categoryId, setCategoryId] = useState<ResourceCategoryId>("objectTypeIds");
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState<DeveloperApplicationResourceSelection>(() => cloneSelection(application.resourceSelection));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState(false);
  const [validation, setValidation] = useState<DeveloperApplicationValidationResult | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    setSelection(cloneSelection(application.resourceSelection));
  }, [application.applicationId, application.revision, application.resourceSelection]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setCatalogError(null);
    loadDeveloperApplicationResourceCatalog(application, controller.signal)
      .then(setCatalog)
      .catch((reason) => {
        if (!controller.signal.aborted) setCatalogError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [application.applicationId, application.projectId]);

  const categories = useMemo(
    () => catalog ? resourceCategories(catalog, i18n.locale, i18n.t) : [],
    [catalog, i18n.locale, i18n.t]
  );
  const activeCategory = categories.find((category) => category.id === categoryId) ?? categories[0];
  const filteredItems = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return activeCategory?.items.filter((item) => !needle || `${item.label} ${item.id} ${item.description} ${item.metadata}`.toLocaleLowerCase().includes(needle)) ?? [];
  }, [activeCategory, query]);
  const selectedCategoryItems = activeCategory
    ? activeCategory.items.filter((item) => selectedResourceIds(selection, activeCategory.id).includes(item.id))
    : [];
  const changed = !resourceSelectionsEqual(selection, application.resourceSelection);
  const changeCount = resourceSelectionChangeCount(application.resourceSelection, selection);
  const selectedCount = resourceSelectionCount(selection);
  const selectionLimitReached = selectedCount >= DEVELOPER_APPLICATION_RESOURCE_LIMIT;
  const selectionLimitExceeded = selectedCount > DEVELOPER_APPLICATION_RESOURCE_LIMIT;
  const readOnly = application.status === "archived";

  function toggleResource(resourceId: string) {
    if (!activeCategory || readOnly) return;
    setSelection((current) => {
      const currentIds = selectedResourceIds(current, activeCategory.id);
      if (!currentIds.includes(resourceId) && resourceSelectionCount(current) >= DEVELOPER_APPLICATION_RESOURCE_LIMIT) return current;
      return selectionWithResourceIds(
        current,
        activeCategory.id,
        currentIds.includes(resourceId) ? currentIds.filter((id) => id !== resourceId) : [...currentIds, resourceId]
      );
    });
    setValidation(null);
  }

  function toggleVisibleResources() {
    if (!activeCategory || readOnly) return;
    const visibleIds = filteredItems.map((item) => item.id);
    const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedResourceIds(selection, activeCategory.id).includes(id));
    setSelection((current) => {
      const currentIds = selectedResourceIds(current, activeCategory.id);
      const remaining = Math.max(0, DEVELOPER_APPLICATION_RESOURCE_LIMIT - resourceSelectionCount(current));
      const additions = visibleIds.filter((id) => !currentIds.includes(id)).slice(0, remaining);
      return selectionWithResourceIds(
        current,
        activeCategory.id,
        allVisibleSelected ? currentIds.filter((id) => !visibleIds.includes(id)) : [...new Set([...currentIds, ...additions])]
      );
    });
    setValidation(null);
  }

  async function saveAndValidate() {
    const saveStartedAt = Date.now();
    setSaving(true);
    setSaveError(null);
    setValidation(null);
    try {
      const updated = await replaceDeveloperApplicationResources(application, selection);
      const result = await validateDeveloperApplication(updated);
      setSelection(cloneSelection(updated.resourceSelection));
      setValidation(result);
      onApplicationChanged(updated);
      setSaveNotice(true);
    } catch (reason) {
      setSaveError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      const remainingDelay = 650 - (Date.now() - saveStartedAt);
      if (remainingDelay > 0) await new Promise((resolve) => window.setTimeout(resolve, remainingDelay));
      setSaving(false);
    }
  }

  function discardResourceChanges() {
    setSelection(cloneSelection(application.resourceSelection));
    setValidation(null);
    setSaveError(null);
  }

  if (loading) {
    return <div className="developer-console-detail__loading"><Spinner size={30} /><span>{i18n.t("developerConsole.resource.loadingCatalog")}</span></div>;
  }
  if (catalogError || !catalog || !activeCategory) {
    return <Callout icon="error" intent="danger" title={i18n.t("developerConsole.resource.catalogFailed")}>{catalogError ?? i18n.t("developerConsole.resource.catalogUnavailable")}</Callout>;
  }

  return (
    <section className="developer-console-resource-editor" aria-label={i18n.t("developerConsole.detail.resources")}>
      {readOnly ? <Callout icon="lock" intent="warning" title={i18n.t("developerConsole.readOnlyArchived")}>{i18n.t("developerConsole.readOnlyArchivedDescription")}</Callout> : null}
      {saveError ? <Callout icon="error" intent="danger" title={i18n.t("developerConsole.resource.saveFailed")}>{saveError}</Callout> : null}
      {selectionLimitReached ? <Callout icon="warning-sign" intent={selectionLimitExceeded ? "danger" : "warning"}>{i18n.t("developerConsole.resource.limit", { count: selectedCount, limit: DEVELOPER_APPLICATION_RESOURCE_LIMIT })}</Callout> : null}
      {validation ? <ResourceValidationCallout validation={validation} /> : null}

      <Card className="developer-console-resource-editor__toolbar">
        <div><span className="developer-console__eyebrow">{i18n.t("developerConsole.eyebrow.ontologySdkSurface")}</span><h2>{i18n.t("developerConsole.resource.configure")}</h2><p>{i18n.t("developerConsole.resource.configureDescription")}</p></div>
        <span><Tag icon="cube" minimal>{i18n.t("developerConsole.resource.selectedCount", { count: selectedCount })}</Tag></span>
      </Card>

      <nav className="developer-console-resource-editor__categories" aria-label={i18n.t("developerConsole.resource.categories")}>
        {categories.map((category) => (
          <Button active={category.id === activeCategory.id} icon={category.icon} key={category.id} minimal onClick={() => { setCategoryId(category.id); setQuery(""); }} text={<>{category.label}<Tag minimal round>{selection[category.id].length}</Tag></>} />
        ))}
      </nav>

      <Card className="developer-console-resource-editor__catalog">
        <header>
          <div><Icon icon={activeCategory.icon} /><span><h3>{activeCategory.label}</h3><small>{i18n.t("developerConsole.resource.availableCount", { count: activeCategory.items.length })}</small></span></div>
          <span>
            <InputGroup aria-label={i18n.t("developerConsole.resource.search")} leftIcon="search" placeholder={i18n.t("developerConsole.resource.search")} value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
            <Button disabled={readOnly} icon="plus" onClick={() => setPickerOpen(true)} text={i18n.t("developerConsole.resource.addCategory", { category: activeCategory.label })} />
            <Button disabled={!filteredItems.length || readOnly} minimal onClick={toggleVisibleResources} text={i18n.t("developerConsole.resource.selectVisible")} />
          </span>
        </header>
        <div className="developer-console-resource-editor__items">
          {categoryId === "objectTypeIds" && !query.trim() && selectedCategoryItems.length ? selectedCategoryItems.map((item) => {
            const dependencies = osdkObjectDependencyCounts(item.id);
            return (
              <article className="developer-console-resource-editor__selected-object" key={item.id}>
                <header>
                  <Icon icon="cube" /><strong>{item.label}</strong><code>[{item.id}]</code><Tag icon="lab-test" minimal>{item.metadata}</Tag>
                  <Button aria-label={i18n.t("developerConsole.resource.remove", { resource: item.label })} icon="cross" intent="danger" minimal onClick={() => toggleResource(item.id)} />
                </header>
                <div>
                  <span><Icon icon="caret-right" />{i18n.t("developerConsole.resource.linkTypeCount", { count: dependencies.links })}</span>
                  <span><Icon icon="caret-right" />{i18n.t("developerConsole.resource.actionTypeCount", { count: dependencies.actions })}</span>
                  <span><Icon icon="caret-right" />{i18n.t("developerConsole.resource.interfaceCount", { count: dependencies.interfaces })}</span>
                  <span><Icon icon="caret-right" />{i18n.t("developerConsole.resource.functionCount", { count: dependencies.functions })}</span>
                </div>
              </article>
            );
          }) : filteredItems.length ? filteredItems.map((item) => (
            <Checkbox
              checked={selectedResourceIds(selection, activeCategory.id).includes(item.id)}
              className="developer-console-resource-editor__item"
              disabled={readOnly}
              key={item.id}
              labelElement={<span><strong>{item.label}</strong><code>{item.id}</code><small>{item.description || item.metadata}</small>{item.metadata ? <em>{item.metadata}</em> : null}</span>}
              onChange={() => toggleResource(item.id)}
            />
          )) : <NonIdealState icon="search" title={i18n.t("developerConsole.resource.noMatches")} description={i18n.t("developerConsole.resource.noMatchesDescription")} />}
        </div>
        <footer className="developer-console-resource-editor__changes">
          <span><Icon icon="plus" />{changeCount}</span>
          <Button disabled={!changed || readOnly || saving} onClick={discardResourceChanges} text={i18n.t("developerConsole.resource.discardChanges")} />
          <Button disabled={!changed || readOnly || selectionLimitExceeded} intent="primary" loading={saving} onClick={() => void saveAndValidate()} text={i18n.t("developerConsole.resource.saveChanges")} />
        </footer>
      </Card>

      <DeveloperApplicationResourcePicker
        category={activeCategory}
        isOpen={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onConfirm={(ids) => {
          setSelection((current) => {
            const otherCount = resourceSelectionCount(current) - current[activeCategory.id].length;
            return selectionWithResourceIds(current, activeCategory.id, ids.slice(0, Math.max(0, DEVELOPER_APPLICATION_RESOURCE_LIMIT - otherCount)));
          });
          setValidation(null);
          setPickerOpen(false);
        }}
        selectedIds={selectedResourceIds(selection, activeCategory.id)}
      />
      {saveNotice ? (
        <div className="developer-console-resource-save-toast" role="status">
          <Toast icon="tick-circle" intent="success" message={i18n.t("developerConsole.resource.saveSucceeded")} onDismiss={() => setSaveNotice(false)} timeout={2600} />
        </div>
      ) : null}
    </section>
  );
}

export { osdkObjectDependencyCounts, resourceCatalogGroup, resourcePickerMatchesQuery } from "./DeveloperApplicationResourcesModel";
