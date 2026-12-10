import { Button, Callout, Checkbox } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { PlatformAgentKnowledgeSourceBinding } from "#shared/agents";
import { useI18n } from "../../../i18n/context";
import { loadProjectKnowledgeSources, type DocumentationKnowledgeSource } from "../model/documentationKnowledgeSources";
import { documentationKnowledgeSourceBinding, mergeKnowledgeSourceBindings, sameKnowledgeSource } from "../model/agentKnowledgeSources";

export function ProjectReferencePicker({ projectId, bindings, onChange }: {
  projectId: string;
  bindings: PlatformAgentKnowledgeSourceBinding[];
  onChange: (bindings: PlatformAgentKnowledgeSourceBinding[]) => void;
}) {
  const i18n = useI18n();
  const [sources, setSources] = useState<DocumentationKnowledgeSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setSources([]);
    setLoading(true);
    setError(null);
    loadProjectKnowledgeSources(projectId, controller.signal)
      .then(value => { if (!controller.signal.aborted) setSources(value.filter(source => source.body.trim())); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [projectId, revision]);
  return <div>
    <Button small minimal icon="refresh" loading={loading} text={i18n.t("agentStudio.refresh")} onClick={() => setRevision(value => value + 1)} />
    {error && <Callout intent="danger">{error}</Callout>}
    {!loading && !error && !sources.length && <p>{i18n.t("agentStudio.noDocumentationSources")}</p>}
    {sources.map(source => {
      const binding = documentationKnowledgeSourceBinding(source);
      return <Checkbox key={source.id} label={source.title}
        checked={bindings.some(existing => sameKnowledgeSource(existing, binding))}
        onChange={event => onChange(event.currentTarget.checked
          ? mergeKnowledgeSourceBindings(bindings, [binding])
          : bindings.filter(existing => !sameKnowledgeSource(existing, binding)))} />;
    })}
  </div>;
}
