import { Button, Callout, Checkbox, InputGroup, Spinner } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  DataConnectionSaveDiscoveredSourceResponse,
  DataConnectionSource
} from "#shared/data-connection";
import type { I18nApi } from "../../../i18n";
import {
  discoverDataConnectionSourceObjects,
  saveDiscoveredDataConnectionSource
} from "../../data-connection/shared/services/dataConnectionClient";

export function PipelineSourceExplorer({
  i18n,
  projectId,
  source,
  onBack,
  onSaved
}: {
  i18n: I18nApi;
  projectId: string;
  source: DataConnectionSource;
  onBack: () => void;
  onSaved: (responses: DataConnectionSaveDiscoveredSourceResponse[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [objects, setObjects] = useState<Awaited<ReturnType<typeof discoverDataConnectionSourceObjects>>["sources"]>([]);
  const [selectedRefs, setSelectedRefs] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    discoverDataConnectionSourceObjects({
      projectId,
      sourceId: source.id,
      sourceTypeId: source.kind,
      limit: 100
    }).then((response) => {
      if (!cancelled) setObjects(response.sources);
    }).catch((cause) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : i18n.t("pipeline.sourceExplore.failed"));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [i18n, projectId, source.id, source.kind]);

  const visibleObjects = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return objects;
    return objects.filter((object) =>
      [object.name, object.objectRef, object.path, object.description]
        .some((value) => value?.toLocaleLowerCase().includes(normalized))
    );
  }, [objects, query]);

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const selected = objects.filter((object) => selectedRefs.has(object.objectRef));
      const responses = await Promise.all(selected.map((object) =>
        saveDiscoveredDataConnectionSource({
          projectId,
          source: object,
          sourceId: source.id,
          sourceTypeId: source.kind
        })
      ));
      onSaved(responses);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : i18n.t("pipeline.sourceExplore.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pipeline-source-explorer">
      <p>{i18n.t("pipeline.sourceExplore.description", { source: source.name })}</p>
      {error ? <Callout intent="danger">{error}</Callout> : null}
      <InputGroup
        leftIcon="search"
        placeholder={i18n.t("pipeline.sourceExplore.search")}
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
      {loading ? <Spinner size={24} /> : (
        <div className="pipeline-source-explorer__list">
          {visibleObjects.map((object) => (
            <Checkbox
              checked={selectedRefs.has(object.objectRef)}
              key={object.objectRef}
              labelElement={<span><strong>{object.name}</strong><small>{object.objectRef}</small></span>}
              onChange={() => setSelectedRefs((current) => {
                const next = new Set(current);
                if (next.has(object.objectRef)) next.delete(object.objectRef);
                else next.add(object.objectRef);
                return next;
              })}
            />
          ))}
          {!visibleObjects.length ? <Callout>{i18n.t("pipeline.sourceExplore.empty")}</Callout> : null}
        </div>
      )}
      <div className="pipeline-simple-source-form__actions">
        <Button disabled={saving} onClick={onBack}>{i18n.t("common.back")}</Button>
        <Button
          disabled={!selectedRefs.size || saving}
          intent="primary"
          loading={saving}
          onClick={save}
        >
          {i18n.t("pipeline.sourceExplore.createSync", { count: i18n.number(selectedRefs.size) })}
        </Button>
      </div>
    </div>
  );
}
