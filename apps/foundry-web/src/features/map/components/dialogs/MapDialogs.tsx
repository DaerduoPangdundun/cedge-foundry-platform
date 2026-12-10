import { Button, Callout, Dialog, Icon, InputGroup, Spinner, Tag } from "@blueprintjs/core";
import type { FormEvent } from "react";
import { useI18n } from "../../../../i18n/context";
import { linkDisplayName, objectTypeDisplayName } from "../../../../shared/foundry-model";
import type { MapFindResult } from "../../model/data/mapData";
import {
  mapSearchAroundRelationshipKey,
  type MapSearchAroundRelationship
} from "../../model/data/mapLinkMerge";
import type { MapSelection } from "../../model/shared/mapTypes";
import type {
  MapSearchAroundFunctionCandidate,
  MapSearchAroundScalarValues
} from "../../model/templates/mapSearchAroundFunction";
import { MapSearchAroundFunctionOptions } from "./MapSearchAroundFunctionOptions";

export type MapSearchAroundDialogProps = {
  error: string | null;
  isOpen: boolean;
  loading: boolean;
  functionCandidates: MapSearchAroundFunctionCandidate[];
  functionsLoading: boolean;
  relatedLinks: MapSearchAroundRelationship[];
  results: MapFindResult[];
  selection: MapSelection | null;
  selections: MapSelection[];
  onClose: () => void;
  onFocusResult: (result: MapFindResult) => void;
  onRunFunction: (
    candidate: MapSearchAroundFunctionCandidate,
    values: MapSearchAroundScalarValues
  ) => void;
  onRun: (related: MapSearchAroundRelationship) => void;
};

export function MapSearchAroundDialog({
  error,
  functionCandidates,
  functionsLoading,
  isOpen,
  loading,
  relatedLinks,
  results,
  selection,
  selections,
  onClose,
  onFocusResult,
  onRunFunction,
  onRun
}: MapSearchAroundDialogProps) {
  const i18n = useI18n();
  return (
    <Dialog
      className="map-application__add-dialog"
      isOpen={isOpen}
      onClose={() => !loading && onClose()}
      title={i18n.t("map.searchAround")}
    >
      <div className="map-application__dialog-body">
        {selection ? (
          <Callout
            icon="selection"
            title={selections.length > 1
              ? i18n.t("map.selectedObjectCount", { count: selections.length })
              : selection.displayName}
          >
            {selections.length > 1
              ? i18n.t("map.chooseSearchAroundFunction")
              : i18n.t("map.chooseRelationship")}
          </Callout>
        ) : null}
        <div className="map-application__relationship-list">
          {relatedLinks.map((related) => (
            <button
              disabled={loading}
              key={mapSearchAroundRelationshipKey(related)}
              onClick={() => onRun(related)}
              type="button"
            >
              <Icon icon="graph" />
              <span>
                <strong>{related.kind === "direct"
                  ? linkDisplayName(related.link, i18n)
                  : i18n.t("map.searchAroundVia", {
                      target: objectTypeDisplayName(related.targetObjectType, i18n),
                      intermediary: objectTypeDisplayName(related.intermediaryObjectType, i18n)
                    })}</strong>
                <small>{related.kind === "direct"
                  ? objectTypeDisplayName(related.targetObjectType, i18n)
                  : `${linkDisplayName(related.incoming.link, i18n)} · ${linkDisplayName(related.outgoing.link, i18n)}`}</small>
              </span>
              <Icon icon={related.kind === "merged"
                ? "exchange"
                : related.direction === "outgoing" ? "arrow-right" : "arrow-left"} />
            </button>
          ))}
        </div>
        {functionCandidates.length ? (
          <MapSearchAroundFunctionOptions
            candidates={functionCandidates}
            disabled={loading}
            onRun={onRunFunction}
          />
        ) : null}
        {!relatedLinks.length && !functionCandidates.length && !functionsLoading ? (
          <Callout>{i18n.t("map.noSearchAroundOptions")}</Callout>
        ) : null}
        {functionsLoading ? (
          <div className="map-application__dialog-loading">
            <Spinner size={18} />
            <span>{i18n.t("map.loadingSearchAroundFunctions")}</span>
          </div>
        ) : null}
        {loading ? (
          <div className="map-application__dialog-loading">
            <Spinner size={22} />
            <span>{i18n.t("map.loadingRelatedObjects")}</span>
          </div>
        ) : null}
        {error ? <Callout intent="warning">{error}</Callout> : null}
        {results.length ? (
          <div className="map-application__object-types">
            {results.map((result) => (
              <button
                key={result.point.id}
                onClick={() => onFocusResult(result)}
                type="button"
              >
                <Icon icon="map-marker" />
                <span>
                  <strong>{result.point.displayName}</strong>
                  <small>{objectTypeDisplayName(result.objectType, i18n)}</small>
                </span>
                <Tag minimal>{i18n.t("map.spatialObject")}</Tag>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

export type MapSaveDialogProps = {
  description?: string;
  error: string | null;
  isOpen: boolean;
  name: string;
  saving: boolean;
  title?: string;
  onClose: () => void;
  onNameChange: (name: string) => void;
  onSave: () => void;
};

export function MapSaveDialog({
  description,
  error,
  isOpen,
  name,
  saving,
  title,
  onClose,
  onNameChange,
  onSave
}: MapSaveDialogProps) {
  const i18n = useI18n();
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSave();
  };
  return (
    <Dialog
      className="map-application__save-dialog"
      isOpen={isOpen}
      onClose={() => !saving && onClose()}
      title={title ?? i18n.t("map.saveAs")}
    >
      <form className="map-application__dialog-body" onSubmit={handleSubmit}>
        {description ? <p>{description}</p> : null}
        <InputGroup
          autoFocus
          disabled={saving}
          onChange={(event) => onNameChange(event.currentTarget.value)}
          placeholder={i18n.t("map.mapName")}
          value={name}
        />
        {error ? <Callout intent="danger">{error}</Callout> : null}
        <div className="map-application__dialog-actions">
          <Button disabled={saving} onClick={onClose} text={i18n.t("common.cancel")} />
          <Button
            disabled={!name.trim()}
            intent="primary"
            loading={saving}
            type="submit"
            text={i18n.t("map.save")}
          />
        </div>
      </form>
    </Dialog>
  );
}
