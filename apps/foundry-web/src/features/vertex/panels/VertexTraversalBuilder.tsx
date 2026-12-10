import type { VertexGraphLayer } from "#shared/vertex";
import { PLATFORM_SAVED_OBJECT_SET_MAX_LINK_DEPTH } from "#shared/objects";
import { Button, FormGroup, HTMLSelect, InputGroup, Tag } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import type { LinkType } from "../../../shared/types";
import { localizedText } from "../../../shared/localized-text";
import { useI18n } from "../../../i18n/context";

export function VertexTraversalBuilder({
  sourceLayer,
  links,
  canWrite,
  onRun
}: {
  sourceLayer: VertexGraphLayer;
  links: LinkType[];
  canWrite: boolean;
  onRun: (name: string, sourceLayerId: string, linkTypeIds: string[]) => void;
}) {
  const i18n = useI18n();
  const [name, setName] = useState(() => i18n.t("vertex.relationshipPath"));
  const [steps, setSteps] = useState<string[]>([]);
  const currentTypeId = steps.reduce((objectTypeId, linkTypeId) => {
    const link = links.find((candidate) => candidate.id === linkTypeId);
    return link?.from === objectTypeId ? link.to : objectTypeId;
  }, sourceLayer.objectTypeId);
  const eligible = useMemo(
    () => links.filter((link) => link.from === currentTypeId),
    [currentTypeId, links]
  );
  const [nextLinkId, setNextLinkId] = useState("");
  const selectedNext = eligible.some((link) => link.id === nextLinkId) ? nextLinkId : eligible[0]?.id ?? "";

  return (
    <div className="vertex-traversal-builder">
      <FormGroup label={i18n.t("vertex.reusablePathName")}>
        <InputGroup disabled={!canWrite} value={name} onChange={(event) => setName(event.currentTarget.value)} />
      </FormGroup>
      <div className="vertex-traversal-steps">
        <Tag minimal>{sourceLayer.name}</Tag>
        {steps.map((linkTypeId, index) => {
          const link = links.find((candidate) => candidate.id === linkTypeId);
          return <Tag key={`${linkTypeId}-${index}`} icon="arrow-right" onRemove={canWrite && index === steps.length - 1 ? () => setSteps((current) => current.slice(0, -1)) : undefined}>{localizedText(link?.label, i18n.locale) ?? linkTypeId}</Tag>;
        })}
      </div>
      <div className="vertex-traversal-add-step">
        <HTMLSelect fill disabled={!canWrite || !eligible.length || steps.length >= PLATFORM_SAVED_OBJECT_SET_MAX_LINK_DEPTH} value={selectedNext} onChange={(event) => setNextLinkId(event.currentTarget.value)}>
          {eligible.map((link) => <option key={link.id} value={link.id}>{localizedText(link.label, i18n.locale) ?? link.id}</option>)}
        </HTMLSelect>
        <Button disabled={!canWrite || !selectedNext || steps.length >= PLATFORM_SAVED_OBJECT_SET_MAX_LINK_DEPTH} icon="add" onClick={() => { setSteps((current) => [...current, selectedNext]); setNextLinkId(""); }}>{i18n.t("vertex.addStep")}</Button>
      </div>
      {!eligible.length ? <p className="vertex-muted">{i18n.t("vertex.noFurtherLinks", { type: currentTypeId })}</p> : null}
      <Button
        fill
        icon="flows"
        intent="primary"
        disabled={!canWrite || !steps.length || !name.trim()}
        onClick={() => onRun(name.trim(), sourceLayer.id, steps)}
      >{i18n.t("vertex.saveAndRunPath")}</Button>
    </div>
  );
}
