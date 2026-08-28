import { Button, Callout, FormGroup, HTMLSelect, Icon, InputGroup } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type {
  PipelineLocalOutputRecord,
  PipelineOntologyLinkOutputDefinition
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import {
  newPipelineLinkTypeOutput,
  pipelineLinkBackingOutputs,
  pipelineLinkTypeOutputIssues,
  pipelineObjectTypeOutputs
} from "../outputs/pipelineLinkTypeOutputModel";

export function PipelineLinkTypeOutputsPanel({
  i18n,
  links,
  outputs,
  onBack,
  onChange,
  onCollapsedChange
}: {
  i18n: I18nApi;
  links: PipelineOntologyLinkOutputDefinition[];
  outputs: PipelineLocalOutputRecord[];
  onBack: () => void;
  onChange: (links: PipelineOntologyLinkOutputDefinition[]) => void;
  onCollapsedChange: (collapsed: boolean) => void;
}) {
  const objectOutputs = pipelineObjectTypeOutputs(outputs);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const selected = links[selectedIndex] ?? null;
  useEffect(() => {
    if (selectedIndex >= links.length) setSelectedIndex(Math.max(0, links.length - 1));
  }, [links.length, selectedIndex]);

  function update(next: PipelineOntologyLinkOutputDefinition) {
    onChange(links.map((link, index) => index === selectedIndex ? next : link));
  }

  function addLink() {
    const created = newPipelineLinkTypeOutput(outputs);
    if (!created) return;
    onChange([...links, created]);
    setSelectedIndex(links.length);
  }

  function switchJoinMethod(joinMethod: "foreign_key" | "dataset") {
    if (!selected || selected.joinMethod === joinMethod) return;
    if (joinMethod === "foreign_key") {
      const toOutput = objectOutputs.find((output) => output.id === selected.toOutputId);
      update({
        ...selected,
        joinMethod,
        cardinality: "many_to_one",
        sourcePropertyColumnKey: "",
        targetPropertyColumnKey: toOutput?.ontologyOutput?.primaryKeyColumnKey ?? "",
        unresolvedTargetPolicy: "reject"
      });
      return;
    }
    const fromOutput = objectOutputs.find((output) => output.id === selected.fromOutputId);
    const toOutput = objectOutputs.find((output) => output.id === selected.toOutputId);
    const backing = pipelineLinkBackingOutputs(outputs, selected)[0];
    update({
      ...selected,
      joinMethod,
      cardinality: "many_to_many",
      backingOutputId: backing?.id ?? "",
      fromColumnKey: "",
      toColumnKey: "",
      fromPropertyColumnKey: fromOutput?.ontologyOutput?.primaryKeyColumnKey ?? "",
      toPropertyColumnKey: toOutput?.ontologyOutput?.primaryKeyColumnKey ?? ""
    });
  }

  return (
    <aside className="pipeline-outputs-panel pipeline-output-config-panel">
      <header>
        <Button icon="arrow-left" minimal onClick={onBack} small />
        <Icon icon="link" />
        <strong>{i18n.t("pipeline.linkOutput.title")}</strong>
        <Button aria-label={i18n.t("pipeline.output.collapse")} icon="chevron-right" minimal onClick={() => onCollapsedChange(true)} small />
      </header>
      <div className="pipeline-output-config-body">
        <Callout icon="info-sign">{i18n.t("pipeline.linkOutput.help")}</Callout>
        <div className="pipeline-output-list">
          {links.map((link, index) => (
            <button className={index === selectedIndex ? "active" : ""} key={`${link.id}:${index}`} onClick={() => setSelectedIndex(index)} type="button">
              <Icon icon="link" />
              <span><strong>{link.label || i18n.t("pipeline.linkOutput.untitled")}</strong><small>{link.id || i18n.t("pipeline.linkOutput.incomplete")}</small></span>
            </button>
          ))}
        </div>
        <Button disabled={objectOutputs.length < 2} icon="add" onClick={addLink} small>{i18n.t("pipeline.linkOutput.add")}</Button>
        {objectOutputs.length < 2 ? <Callout intent="warning">{i18n.t("pipeline.linkOutput.requiresTwoObjects")}</Callout> : null}
        {selected ? (
          <section className="pipeline-output-settings-section">
            <FormGroup label={i18n.t("pipeline.linkOutput.id")}>
              <InputGroup value={selected.id} onChange={(event) => update({ ...selected, id: event.currentTarget.value })} />
            </FormGroup>
            <FormGroup label={i18n.t("pipeline.linkOutput.label")}>
              <InputGroup value={selected.label} onChange={(event) => update({ ...selected, label: event.currentTarget.value })} />
            </FormGroup>
            <FormGroup label={i18n.t("pipeline.linkOutput.fromObject")}>
              <HTMLSelect fill value={selected.fromOutputId} onChange={(event) => {
                const output = objectOutputs.find((candidate) => candidate.id === event.currentTarget.value);
                update(selected.joinMethod === "foreign_key"
                  ? { ...selected, fromOutputId: event.currentTarget.value, sourcePropertyColumnKey: "" }
                  : { ...selected, fromOutputId: event.currentTarget.value, fromPropertyColumnKey: output?.ontologyOutput?.primaryKeyColumnKey ?? "" });
              }}>
                {objectOutputs.map((output) => <option key={output.id} value={output.id}>{output.ontologyOutput?.objectTypeName}</option>)}
              </HTMLSelect>
            </FormGroup>
            <FormGroup label={i18n.t("pipeline.linkOutput.toObject")}>
              <HTMLSelect fill value={selected.toOutputId} onChange={(event) => {
                const output = objectOutputs.find((candidate) => candidate.id === event.currentTarget.value);
                update(selected.joinMethod === "foreign_key"
                  ? { ...selected, toOutputId: event.currentTarget.value, targetPropertyColumnKey: output?.ontologyOutput?.primaryKeyColumnKey ?? "" }
                  : { ...selected, toOutputId: event.currentTarget.value, toPropertyColumnKey: output?.ontologyOutput?.primaryKeyColumnKey ?? "" });
              }}>
                {objectOutputs.map((output) => <option key={output.id} value={output.id}>{output.ontologyOutput?.objectTypeName}</option>)}
              </HTMLSelect>
            </FormGroup>
            <FormGroup label={i18n.t("pipeline.linkOutput.joinMethod")}>
              <HTMLSelect fill value={selected.joinMethod} onChange={(event) => switchJoinMethod(event.currentTarget.value as "foreign_key" | "dataset")}>
                <option value="foreign_key">{i18n.t("pipeline.linkOutput.foreignKey")}</option>
                <option value="dataset">{i18n.t("pipeline.linkOutput.datasetJoin")}</option>
              </HTMLSelect>
            </FormGroup>
            {selected.joinMethod === "foreign_key" ? (<>
              <FormGroup label={i18n.t("pipeline.linkOutput.cardinality")}>
                <HTMLSelect fill value={selected.cardinality} onChange={(event) => update({ ...selected, cardinality: event.currentTarget.value as "one_to_one" | "many_to_one" })}>
                  <option value="many_to_one">{i18n.t("pipeline.linkOutput.manyToOne")}</option>
                  <option value="one_to_one">{i18n.t("pipeline.linkOutput.oneToOne")}</option>
                </HTMLSelect>
              </FormGroup>
              <FormGroup label={i18n.t("pipeline.linkOutput.sourceProperty")}>
                <HTMLSelect fill value={selected.sourcePropertyColumnKey} onChange={(event) => update({ ...selected, sourcePropertyColumnKey: event.currentTarget.value })}>
                  <option value="">{i18n.t("pipeline.linkOutput.selectProperty")}</option>
                  {(objectOutputs.find((output) => output.id === selected.fromOutputId)?.preview.columns ?? []).map((column) => <option key={column.key} value={column.key}>{column.label || column.key}</option>)}
                </HTMLSelect>
              </FormGroup>
              <FormGroup label={i18n.t("pipeline.linkOutput.targetProperty")}>
                <InputGroup disabled value={selected.targetPropertyColumnKey} />
              </FormGroup>
            </>) : (<>
              <Callout icon="many-to-many">{i18n.t("pipeline.linkOutput.datasetJoinHelp")}</Callout>
              <FormGroup label={i18n.t("pipeline.linkOutput.backingOutput")}>
                <HTMLSelect fill value={selected.backingOutputId} onChange={(event) => update({ ...selected, backingOutputId: event.currentTarget.value, fromColumnKey: "", toColumnKey: "" })}>
                  <option value="">{i18n.t("pipeline.linkOutput.selectOutput")}</option>
                  {pipelineLinkBackingOutputs(outputs, selected).map((output) => <option key={output.id} value={output.id}>{output.targetName}</option>)}
                </HTMLSelect>
              </FormGroup>
              <FormGroup label={i18n.t("pipeline.linkOutput.fromColumn")}>
                <HTMLSelect fill value={selected.fromColumnKey} onChange={(event) => update({ ...selected, fromColumnKey: event.currentTarget.value })}>
                  <option value="">{i18n.t("pipeline.linkOutput.selectProperty")}</option>
                  {(outputs.find((output) => output.id === selected.backingOutputId)?.preview.columns ?? []).map((column) => <option key={column.key} value={column.key}>{column.label || column.key}</option>)}
                </HTMLSelect>
              </FormGroup>
              <FormGroup label={i18n.t("pipeline.linkOutput.toColumn")}>
                <HTMLSelect fill value={selected.toColumnKey} onChange={(event) => update({ ...selected, toColumnKey: event.currentTarget.value })}>
                  <option value="">{i18n.t("pipeline.linkOutput.selectProperty")}</option>
                  {(outputs.find((output) => output.id === selected.backingOutputId)?.preview.columns ?? []).map((column) => <option key={column.key} value={column.key}>{column.label || column.key}</option>)}
                </HTMLSelect>
              </FormGroup>
              <FormGroup label={i18n.t("pipeline.linkOutput.fromPrimaryKey")}><InputGroup disabled value={selected.fromPropertyColumnKey} /></FormGroup>
              <FormGroup label={i18n.t("pipeline.linkOutput.toPrimaryKey")}><InputGroup disabled value={selected.toPropertyColumnKey} /></FormGroup>
            </>)}
            <FormGroup label={i18n.t("pipeline.linkOutput.fromDisplayName")}>
              <InputGroup value={selected.fromSide.displayName} onChange={(event) => update({ ...selected, fromSide: { ...selected.fromSide, displayName: event.currentTarget.value } })} />
            </FormGroup>
            <FormGroup label={i18n.t("pipeline.linkOutput.fromApiName")}>
              <InputGroup value={selected.fromSide.apiName} onChange={(event) => update({ ...selected, fromSide: { ...selected.fromSide, apiName: event.currentTarget.value } })} />
            </FormGroup>
            <FormGroup label={i18n.t("pipeline.linkOutput.toDisplayName")}>
              <InputGroup value={selected.toSide.displayName} onChange={(event) => update({ ...selected, toSide: { ...selected.toSide, displayName: event.currentTarget.value } })} />
            </FormGroup>
            <FormGroup label={i18n.t("pipeline.linkOutput.toApiName")}>
              <InputGroup value={selected.toSide.apiName} onChange={(event) => update({ ...selected, toSide: { ...selected.toSide, apiName: event.currentTarget.value } })} />
            </FormGroup>
            {pipelineLinkTypeOutputIssues(selected, outputs).length ? <Callout intent="danger">{i18n.t("pipeline.linkOutput.incomplete")}</Callout> : <Callout intent="success">{i18n.t("pipeline.linkOutput.ready")}</Callout>}
            <Button icon="trash" intent="danger" minimal onClick={() => onChange(links.filter((_, index) => index !== selectedIndex))}>{i18n.t("pipeline.linkOutput.delete")}</Button>
          </section>
        ) : null}
      </div>
    </aside>
  );
}
