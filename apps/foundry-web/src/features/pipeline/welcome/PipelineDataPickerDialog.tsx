import { Button, Checkbox, Dialog, DialogBody, DialogFooter, InputGroup, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type { DataConnectionSourceType } from "#shared/data-connection";
import type { PipelineDataConnectionInputBinding } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type { Source, Sync } from "../core/pipelineTypes";
import { PipelineSimpleSourceForm } from "./PipelineSimpleSourceForm";
import { PipelineSourceExplorer } from "./PipelineSourceExplorer";
import "./PipelineDataPickerDialog.css";

export function PipelineDataPickerDialog({
  bindings,
  i18n,
  isOpen,
  locationPath,
  projectId,
  sourceTypes,
  sources,
  syncs,
  onApply,
  onClose
}: {
  bindings: PipelineDataConnectionInputBinding[];
  i18n: I18nApi;
  isOpen: boolean;
  locationPath: string;
  projectId: string;
  sourceTypes: DataConnectionSourceType[];
  sources: Source[];
  syncs: Sync[];
  onApply: (bindings: PipelineDataConnectionInputBinding[]) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [creatingSource, setCreatingSource] = useState(false);
  const [exploringSource, setExploringSource] = useState<Source | null>(null);
  const [selectedSyncIds, setSelectedSyncIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isOpen) return;
    setQuery("");
    setCreatingSource(false);
    setExploringSource(null);
    setSelectedSyncIds(new Set(bindings.flatMap((binding) => binding.syncIds)));
  }, [bindings, isOpen]);

  const sourceRows = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return sources
      .map((source) => ({
        source,
        syncs: syncs.filter((sync) => sync.sourceId === source.id)
      }))
      .filter(({ source, syncs: sourceSyncs }) => {
        if (!sourceSyncs.length && !pipelineSourceCanExplore(source, projectId)) return false;
        if (!normalizedQuery) return true;
        return [source.name, ...sourceSyncs.flatMap((sync) => [sync.name, sync.target])]
          .some((value) => value.toLocaleLowerCase().includes(normalizedQuery));
      });
  }, [projectId, query, sources, syncs]);

  const applySelection = () => {
    const nextBindings = sourceRowsForBindings(sources, syncs, selectedSyncIds);
    onApply(nextBindings);
  };

  return (
    <Dialog
      className="pipeline-data-picker"
      isOpen={isOpen}
      onClose={onClose}
      title={i18n.t("pipeline.dataPicker.title")}
    >
      <DialogBody>
        {exploringSource ? (
          <PipelineSourceExplorer
            i18n={i18n}
            projectId={projectId}
            source={exploringSource}
            onBack={() => setExploringSource(null)}
            onSaved={(responses) => {
              const createdBindings = responses.flatMap((response) =>
                response.projectedSource.syncIds.length
                  ? [{
                      sourceId: response.projectedSource.id,
                      syncIds: response.projectedSource.syncIds
                    }]
                  : []
              );
              if (createdBindings.length) {
                onApply(mergePipelineDataConnectionBindings(bindings, createdBindings));
              }
            }}
          />
        ) : creatingSource ? (
          <PipelineSimpleSourceForm
            i18n={i18n}
            locationPath={locationPath}
            projectId={projectId}
            sourceTypes={sourceTypes}
            onCancel={() => setCreatingSource(false)}
            onCreated={(response) => {
              const syncIds = response.projectedSource.syncIds;
              if (syncIds.length) {
                onApply(mergePipelineDataConnectionBinding(bindings, {
                  sourceId: response.projectedSource.id,
                  syncIds
                }));
              } else {
                setCreatingSource(false);
                setExploringSource(response.projectedSource);
              }
            }}
          />
        ) : (
          <>
        <p className="pipeline-data-picker__description">{i18n.t("pipeline.dataPicker.description")}</p>
        <InputGroup
          leftIcon="search"
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder={i18n.t("pipeline.dataPicker.search")}
          value={query}
        />
        <div className="pipeline-data-picker__summary">
          <Tag minimal icon="database">{i18n.t("common.sources", { count: i18n.number(sourceRows.length) })}</Tag>
          <Tag minimal icon="flow-linear">{i18n.t("pipeline.syncsCount", { count: i18n.number(selectedSyncIds.size) })}</Tag>
        </div>
        <div className="pipeline-data-picker__list">
          {sourceRows.map(({ source, syncs: sourceSyncs }) => (
            <section key={source.id}>
              <header>
                <strong>{source.name}</strong>
                <span>
                  {pipelineSourceCanExplore(source, projectId) ? (
                    <Button minimal small icon="search" onClick={() => setExploringSource(source)}>
                      {i18n.t("pipeline.sourceExplore.open")}
                    </Button>
                  ) : null}
                  <Tag minimal>{i18n.number(sourceSyncs.length)}</Tag>
                </span>
              </header>
              {sourceSyncs.map((sync) => (
                <Checkbox
                  checked={selectedSyncIds.has(sync.id)}
                  key={sync.id}
                  labelElement={(
                    <span className="pipeline-data-picker__sync">
                      <strong>{sync.name}</strong>
                      <small>{sync.target}</small>
                    </span>
                  )}
                  onChange={() => {
                    setSelectedSyncIds((current) => {
                      const next = new Set(current);
                      if (next.has(sync.id)) next.delete(sync.id);
                      else next.add(sync.id);
                      return next;
                    });
                  }}
                />
              ))}
            </section>
          ))}
          {!sourceRows.length ? (
            <div className="pipeline-data-picker__empty">{i18n.t("pipeline.dataPicker.empty")}</div>
          ) : null}
        </div>
          </>
        )}
      </DialogBody>
      <DialogFooter
        actions={(
          creatingSource || exploringSource ? null : <>
            <Button icon="add" onClick={() => setCreatingSource(true)}>
              {i18n.t("pipeline.sourceConfig.open")}
            </Button>
            <Button onClick={onClose}>{i18n.t("common.cancel")}</Button>
            <Button
              disabled={!selectedSyncIds.size}
              intent="primary"
              onClick={applySelection}
            >
              {i18n.t("pipeline.dataPicker.add")}
            </Button>
          </>
        )}
      />
    </Dialog>
  );
}

export function sourceRowsForBindings(
  sources: Source[],
  syncs: Sync[],
  selectedSyncIds: ReadonlySet<string>
): PipelineDataConnectionInputBinding[] {
  return sources.flatMap((source) => {
    const syncIds = syncs
      .filter((sync) => sync.sourceId === source.id && selectedSyncIds.has(sync.id))
      .map((sync) => sync.id);
    return syncIds.length ? [{ sourceId: source.id, syncIds }] : [];
  });
}

export function mergePipelineDataConnectionBinding(
  bindings: PipelineDataConnectionInputBinding[],
  created: PipelineDataConnectionInputBinding
): PipelineDataConnectionInputBinding[] {
  return [
    ...bindings.filter((binding) => binding.sourceId !== created.sourceId),
    created
  ];
}

export function mergePipelineDataConnectionBindings(
  bindings: PipelineDataConnectionInputBinding[],
  created: PipelineDataConnectionInputBinding[]
): PipelineDataConnectionInputBinding[] {
  return created.reduce(mergePipelineDataConnectionBinding, bindings);
}

function pipelineSourceCanExplore(source: Source, projectId: string): boolean {
  return source.projectBindings?.some((binding) =>
    binding.projectId === projectId
    && binding.origin === "configured_source"
    && binding.configurationOwner === "project"
  ) ?? false;
}
