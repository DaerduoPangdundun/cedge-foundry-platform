import {
  Button,
  Callout,
  Checkbox,
  HTMLSelect,
  InputGroup,
  Spinner,
  Tag
} from "@blueprintjs/core";
import { useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import { mapLayerEditorUrl } from "../../model/overlays/mapLayerEditorModel";
import {
  filterMapOverlayDefinitions,
  mapOverlayCreatorFacets,
  mapOverlayTagFacets
} from "../../model/overlays/mapOverlayDiscovery";
import type { MapOverlayDefinition } from "../../model/overlays/mapOverlays";
import { createMapResource } from "../../runtime/services/mapResourceService";

export function MapOverlayPicker({
  activeResourceIds,
  available,
  error,
  loading,
  onAdd,
  onClose,
  projectId
}: {
  activeResourceIds: ReadonlySet<string>;
  available: MapOverlayDefinition[];
  error: string | null;
  loading: boolean;
  onAdd: (resourceIds: string[]) => void;
  onClose: () => void;
  projectId?: string;
}) {
  const i18n = useI18n();
  const [query, setQuery] = useState("");
  const [path, setPath] = useState("");
  const [createdBy, setCreatedBy] = useState("");
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const tagFacets = useMemo(
    () => mapOverlayTagFacets(available, i18n.locale),
    [available, i18n.locale]
  );
  const creatorFacets = useMemo(
    () => mapOverlayCreatorFacets(available, i18n.locale),
    [available, i18n.locale]
  );
  const visible = useMemo(() => filterMapOverlayDefinitions(available, {
    createdBy,
    path,
    query,
    tags: selectedTags
  }, i18n.locale), [available, createdBy, i18n.locale, path, query, selectedTags]);
  const filtersActive = Boolean(query.trim() || path.trim() || createdBy || selectedTags.size);
  return (
    <div className="map-application__dialog-body map-application__overlay-picker">
      <InputGroup
        autoFocus
        leftIcon="search"
        onChange={(event) => setQuery(event.currentTarget.value)}
        placeholder={i18n.t("map.searchOverlays")}
        value={query}
      />
      {loading ? (
        <div className="map-application__dialog-loading">
          <Spinner size={22} />
          <span>{i18n.t("map.loadingOverlays")}</span>
        </div>
      ) : error ? (
        <Callout intent="danger">{error}</Callout>
      ) : available.length ? (
        <div className="map-application__overlay-discovery">
          <aside className="map-application__overlay-filters">
            <label>
              <span>{i18n.t("map.overlayInPath")}</span>
              <InputGroup
                aria-label={i18n.t("map.overlayInPath")}
                leftIcon="folder-open"
                onChange={(event) => setPath(event.currentTarget.value)}
                placeholder={i18n.t("map.overlayPathPlaceholder")}
                value={path}
              />
            </label>
            <label>
              <span>{i18n.t("map.overlayCreatedBy")}</span>
              <HTMLSelect
                aria-label={i18n.t("map.overlayCreatedBy")}
                fill
                onChange={(event) => setCreatedBy(event.currentTarget.value)}
                options={[
                  { label: i18n.t("map.overlayAllCreators"), value: "" },
                  ...creatorFacets.map((facet) => ({
                    label: `${facet.value} (${facet.count})`,
                    value: facet.value
                  }))
                ]}
                value={createdBy}
              />
            </label>
            <fieldset>
              <legend>{i18n.t("map.overlayTags")}</legend>
              {tagFacets.length ? tagFacets.map((facet) => (
                <Checkbox
                  checked={selectedTags.has(facet.value)}
                  key={facet.value}
                  label={`${facet.value} (${facet.count})`}
                  onChange={() => setSelectedTags((current) => {
                    const next = new Set(current);
                    if (next.has(facet.value)) next.delete(facet.value);
                    else next.add(facet.value);
                    return next;
                  })}
                />
              )) : <small>{i18n.t("map.overlayNoTags")}</small>}
            </fieldset>
            <Button
              disabled={!filtersActive}
              minimal
              onClick={() => {
                setQuery("");
                setPath("");
                setCreatedBy("");
                setSelectedTags(new Set());
              }}
              text={i18n.t("map.overlayClearFilters")}
            />
          </aside>
          {visible.length ? (
            <div className="map-application__picker-records">
              {visible.map((overlay) => {
                const active = activeResourceIds.has(overlay.resourceId);
                return (
                  <label key={overlay.resourceId}>
                    <Checkbox
                      checked={active || selected.has(overlay.resourceId)}
                      disabled={active}
                      onChange={() => setSelected((current) => {
                        const next = new Set(current);
                        if (next.has(overlay.resourceId)) next.delete(overlay.resourceId);
                        else next.add(overlay.resourceId);
                        return next;
                      })}
                    />
                    <span>
                      <strong>{overlay.name}</strong>
                      <small>{overlay.discovery?.path ?? overlay.resourceId}</small>
                      <em>
                        <Tag minimal>{overlay.source.type}</Tag>
                        {overlay.discovery?.createdBy
                          ? <Tag icon="user" minimal>{overlay.discovery.createdBy}</Tag>
                          : null}
                        {overlay.tags.slice(0, 3).map((tag) => <Tag key={tag} minimal>{tag}</Tag>)}
                        {active ? <Tag intent="success" minimal>{i18n.t("map.overlayAdded")}</Tag> : null}
                      </em>
                    </span>
                  </label>
                );
              })}
            </div>
          ) : (
            <Callout icon="filter" title={i18n.t("map.overlayNoMatches")}>
              {i18n.t("map.overlayNoMatchesDescription")}
            </Callout>
          )}
        </div>
      ) : (
        <Callout icon="layers" title={i18n.t("map.noOverlays")}>
          {i18n.t("map.noOverlaysDescription")}
        </Callout>
      )}
      {createError ? <Callout intent="danger">{createError}</Callout> : null}
      <div className="map-application__dialog-actions">
        <Button
          disabled={!projectId}
          icon="add"
          loading={creating}
          onClick={() => {
            if (!projectId) return;
            setCreating(true);
            setCreateError(null);
            void createMapResource(projectId, {
              name: i18n.t("map.layerEditor.newLayerName"),
              kind: "workspace",
              resourceType: "runtime-map-layer",
              icon: "layers",
              status: "draft",
              section: "map",
              tags: ["map-layer"],
              metadata: { source: "map-layer-editor" }
            })
              .then(({ resource }) => {
                window.location.assign(mapLayerEditorUrl(
                  window.location.href,
                  {
                    projectId: resource.projectId,
                    resourceId: resource.resourceId
                  },
                  window.location.href
                ));
              })
              .catch((reason: unknown) => {
                setCreateError(reason instanceof Error ? reason.message : String(reason));
                setCreating(false);
              });
          }}
          text={i18n.t("map.layerEditor.create")}
        />
        <Button onClick={onClose} text={i18n.t("common.cancel")} />
        <Button
          disabled={!selected.size}
          intent="primary"
          onClick={() => {
            onAdd([...selected]);
            onClose();
          }}
          text={i18n.t("map.addOverlaysCount", { count: selected.size })}
        />
      </div>
    </div>
  );
}
