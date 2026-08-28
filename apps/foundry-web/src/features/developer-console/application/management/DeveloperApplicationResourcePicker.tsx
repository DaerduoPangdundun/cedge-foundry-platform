import { Button, Dialog, DialogBody, DialogFooter, Icon, InputGroup, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import { stringArraysEqual } from "./model";
import {
  resourceCatalogGroup,
  resourcePickerMatchesQuery,
  type ResourceCategory
} from "./DeveloperApplicationResourcesModel";

export function DeveloperApplicationResourcePicker({ category, isOpen, selectedIds, onClose, onConfirm }: {
  category: ResourceCategory;
  isOpen: boolean;
  selectedIds: string[];
  onClose: () => void;
  onConfirm: (ids: string[]) => void;
}) {
  const i18n = useI18n();
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [selection, setSelection] = useState<string[]>(selectedIds);
  const [focusedId, setFocusedId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery("");
    setGroup("all");
    setSelection(selectedIds);
    setFocusedId(null);
    setLoading(true);
    const timeout = window.setTimeout(() => setLoading(false), 500);
    return () => window.clearTimeout(timeout);
  }, [category.id, isOpen]);

  const groups = useMemo(
    () => [...new Set(category.items.map((item) => resourceCatalogGroup(item.id)))].sort(),
    [category.items]
  );
  const items = useMemo(() => category.items.filter((item) => (
    (group === "all" || resourceCatalogGroup(item.id) === group) && resourcePickerMatchesQuery(item, query)
  )), [category.items, group, query]);
  const focusedItem = items.find((item) => item.id === focusedId) ?? null;

  function toggle(resourceId: string) {
    setFocusedId(resourceId);
    setSelection((current) => current.includes(resourceId)
      ? current.filter((id) => id !== resourceId)
      : [...current, resourceId]);
  }

  return (
    <Dialog className="developer-console-resource-picker" isOpen={isOpen} onClose={onClose} title={i18n.t("developerConsole.resource.pickerTitle", { category: category.label })}>
      <DialogBody>
        <InputGroup aria-label={i18n.t("developerConsole.resource.pickerSearch")} autoFocus fill leftIcon="search" placeholder={i18n.t("developerConsole.resource.pickerSearch")} value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
        <div className="developer-console-resource-picker__workspace">
          <aside aria-label={i18n.t("developerConsole.resource.pickerFilters")}>
            <strong>{i18n.t("developerConsole.resource.pickerFilters")}</strong>
            <Button active={group === "all"} alignText="left" fill minimal onClick={() => setGroup("all")} text={i18n.t("developerConsole.resource.pickerAll")} />
            <Button alignText="left" disabled fill minimal text={i18n.t("developerConsole.resource.pickerFavorites")} />
            <span>{i18n.t("developerConsole.resource.pickerGroups", { count: groups.length })}</span>
            {loading ? <Spinner size={22} /> : groups.map((candidate) => (
              <Button active={group === candidate} alignText="left" fill key={candidate} minimal onClick={() => setGroup(candidate)} rightIcon={<Tag minimal>{category.items.filter((item) => resourceCatalogGroup(item.id) === candidate).length}</Tag>} text={candidate} />
            ))}
          </aside>
          <section aria-label={i18n.t("developerConsole.resource.pickerResults")}>
            <strong>{query.trim() ? i18n.t("developerConsole.resource.pickerResultsFor", { query: query.trim() }) : group === "all" ? i18n.t("developerConsole.resource.pickerAll") : group}</strong>
            {query.trim() && items.length ? <span className="developer-console-resource-picker__result-kind">{category.label}</span> : null}
            {loading ? <div className="developer-console-resource-picker__skeleton" aria-label={i18n.t("developerConsole.resource.pickerLoading")}><i /><i /><i /><i /></div> : items.length ? items.map((item) => (
              <Button active={selection.includes(item.id)} alignText="left" aria-pressed={selection.includes(item.id)} className="developer-console-resource-picker__result" fill icon={category.icon} key={item.id} minimal onClick={() => toggle(item.id)} rightIcon={selection.includes(item.id) ? "tick" : <span>{i18n.t("developerConsole.resource.pickerSelect")}</span>} text={<span><strong>{item.label}</strong><small>{item.metadata}</small></span>} />
            )) : <NonIdealState icon="search" title={i18n.t("developerConsole.resource.noMatches")} />}
          </section>
          <aside className="developer-console-resource-picker__details" aria-label={i18n.t("developerConsole.resource.pickerSelectionOverview")}>
            <strong>{i18n.t("developerConsole.resource.pickerSelectionOverview")}</strong>
            {focusedItem ? <div><Icon icon={category.icon} size={34} /><h3>{focusedItem.label}</h3><code>{focusedItem.id}</code><p>{focusedItem.description || focusedItem.metadata}</p></div> : <NonIdealState icon="cube-add" title={i18n.t("developerConsole.resource.pickerSelectDetails")} />}
          </aside>
        </div>
      </DialogBody>
      <DialogFooter actions={<>
        <Button onClick={onClose} text={i18n.t("common.cancel")} />
        <Button disabled={stringArraysEqual(selection, selectedIds)} intent="primary" onClick={() => onConfirm(selection)} text={i18n.t("developerConsole.resource.pickerConfirm")} />
      </>} />
    </Dialog>
  );
}
