import { AnchorButton, Button, Callout, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import type { I18nApi } from "../../../../i18n";
import { apiGet } from "../../../../shared/api";
import { aipLogicWorkingDraftPath, type AipLogicPublishedSourceTarget } from "../../../../shared/aip-logic-route";
import type { LogicBlockDefinition, LogicFunctionVersionRecord, LogicFunctionVersionsResponse, LogicParameterDefinition } from "../../../../shared/types";
import { logicDisplayText } from "../../shared/logic-format";
import "./AipLogicPublishedSource.css";

export function AipLogicPublishedSource({ target, projectId }: {
  target: AipLogicPublishedSourceTarget | null;
  projectId: string | null;
}) {
  const i18n = useI18n();
  const [record, setRecord] = useState<LogicFunctionVersionRecord | null>(null);
  const [failed, setFailed] = useState(false);
  const projectMatches = Boolean(target && target.projectId === projectId);

  useEffect(() => {
    if (!target || !projectMatches) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ projectId: target.projectId, resourceId: target.resourceId, version: target.version });
    if (target.branchName) query.set("branchName", target.branchName);
    void apiGet<LogicFunctionVersionsResponse>(`/api/logic/functions/${encodeURIComponent(target.functionId)}/versions?${query}`,
      { signal: controller.signal }).then(response => {
      if (controller.signal.aborted) return;
      const version = response.versions.find(candidate => candidate.functionId === target.functionId && candidate.version === target.version);
      const definition = version?.definition;
      const binding = definition?.projectBinding;
      const isAipLogic = definition?.source ? definition.source.kind === "aip_logic" : definition?.runtime?.kind === "aip_logic";
      if (response.functionId !== target.functionId || !version || definition?.id !== target.functionId || definition.version !== target.version
        || binding?.projectId !== target.projectId || binding.resourceId !== target.resourceId || version.branch?.branchName !== target.branchName
        || !isAipLogic) {
        setFailed(true);
        return;
      }
      setRecord(version);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [projectMatches, target]);

  const version = projectMatches ? record : null;
  const unavailable = !target || failed || Boolean(projectId && !projectMatches);
  return <section className="aip-logic-published-source" aria-labelledby="aip-logic-published-title">
    <header className="aip-logic-published-source__header">
      <div className="aip-logic-published-source__identity">
        <h1 id="aip-logic-published-title">{i18n.t("logic.publishedSource.title")}</h1>
        {version && <strong>{logicDisplayText(version.definition.title, i18n, version.functionId)}</strong>}
      </div>
      {version && target && <div className="aip-logic-published-source__actions">
        <Tag icon="lock">{i18n.t("status.readOnly")}</Tag>
        <Tag minimal>{i18n.t("ontology.functionVersionLabel")} {version.version}</Tag>
        {target.branchName && <Tag icon="git-branch" minimal>{target.branchName}</Tag>}
        <AnchorButton icon="edit" href={aipLogicWorkingDraftPath(target)}>
          {i18n.t("logic.publishedSource.openDraft")}
        </AnchorButton>
      </div>}
    </header>
    {version ? <PublishedLogicGraph record={version} i18n={i18n} /> : <div className="aip-logic-published-source__notice">
      {unavailable ? <Callout intent="warning">{i18n.t("logic.publishedSource.unavailable")}</Callout>
        : <div aria-label={i18n.t("status.loading")} role="status"><Spinner size={24} /></div>}
    </div>}
  </section>;
}

function PublishedLogicGraph({ record, i18n }: { record: LogicFunctionVersionRecord; i18n: I18nApi }) {
  const { blocks, inputs, outputs } = record.definition;
  const [selectedId, setSelectedId] = useState(blocks[0]?.id);
  const selected = blocks.find(block => block.id === selectedId);
  const nodes = useMemo(() => publishedGraphNodes(blocks), [blocks]);
  return <div className="aip-logic-published-source__body">
    <div className="aip-logic-published-source__flow">
      <PublishedParameterList title={i18n.t("logic.inputs")} parameters={inputs} i18n={i18n} />
      <PublishedBlockList nodes={nodes} selectedId={selectedId} onSelect={setSelectedId} i18n={i18n} />
      <PublishedParameterList title={i18n.t("logic.output")} parameters={outputs} i18n={i18n} />
    </div>
    {selected && <PublishedBlockConfiguration block={selected} i18n={i18n} />}
  </div>;
}

type PublishedNode = { block: LogicBlockDefinition; children: PublishedNode[] };

function publishedGraphNodes(blocks: LogicBlockDefinition[]): PublishedNode[] {
  const ids = new Set(blocks.map(block => block.id));
  const childrenById = new Map<string, LogicBlockDefinition[]>();
  const roots: LogicBlockDefinition[] = [];
  for (const block of blocks) {
    if (!block.parentBlockId || !ids.has(block.parentBlockId)) {
      roots.push(block);
      continue;
    }
    const siblings = childrenById.get(block.parentBlockId) ?? [];
    siblings.push(block);
    childrenById.set(block.parentBlockId, siblings);
  }
  const visited = new Set<string>();
  function visit(items: LogicBlockDefinition[]): PublishedNode[] {
    const nodes: PublishedNode[] = [];
    for (const block of items) {
      if (visited.has(block.id)) continue;
      visited.add(block.id);
      nodes.push({ block, children: visit(childrenById.get(block.id) ?? []) });
    }
    return nodes;
  }
  return [...visit(roots), ...visit(blocks)];
}

function PublishedBlockList({ nodes, selectedId, onSelect, i18n }: {
  nodes: PublishedNode[];
  selectedId?: string;
  onSelect: (id: string) => void;
  i18n: I18nApi;
}) {
  if (!nodes.length) return null;
  const branches = { then: i18n.t("logic.then"), else: i18n.t("logic.else"), body: i18n.t("logic.loopChildBlocks") };
  return <ol className="aip-logic-published-source__blocks">
    {nodes.map(({ block, children }) => <li key={block.id}>
      <Button active={selectedId === block.id} aria-pressed={selectedId === block.id} fill alignText="left"
        icon="code" onClick={() => onSelect(block.id)}>
        {logicDisplayText(block.label, i18n, block.id)}
        {block.parentPath && <Tag minimal>{branches[block.parentPath]}</Tag>}
      </Button>
      <PublishedBlockList nodes={children} selectedId={selectedId} onSelect={onSelect} i18n={i18n} />
    </li>)}
  </ol>;
}

function PublishedParameterList({ title, parameters, i18n }: {
  title: string;
  parameters: LogicParameterDefinition[];
  i18n: I18nApi;
}) {
  return <section className="aip-logic-published-source__ports">
    <h2>{title}</h2>
    {parameters.length ? <ul>{parameters.map(parameter => <li key={parameter.id}>
      {logicDisplayText(parameter.label, i18n, parameter.id)} <code>{parameter.type}</code>
    </li>)}</ul> : <span>{i18n.t("common.notAvailable")}</span>}
  </section>;
}

function PublishedBlockConfiguration({ block, i18n }: { block: LogicBlockDefinition; i18n: I18nApi }) {
  const { id, label, description, kind, calculationSource, ...configuration } = block;
  return <aside className="aip-logic-published-source__inspector">
    <h2>{i18n.t("logic.blockConfiguration")}</h2>
    <h3>{logicDisplayText(label, i18n, id)}</h3>
    <Tag minimal>{kind.replaceAll("_", " ")}</Tag>
    {description && <p>{logicDisplayText(description, i18n)}</p>}
    {calculationSource && <pre>{calculationSource}</pre>}
    {Object.keys(configuration).length > 0 && <pre>{JSON.stringify(configuration, null, 2)}</pre>}
  </aside>;
}
