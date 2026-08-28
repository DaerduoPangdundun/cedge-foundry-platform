import { Button, Callout, Icon, Intent, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { LogicBlockDefinition, LogicFunctionDefinition, LogicFunctionRunRecord, LogicRunProblem, OntologyRegistryResponse } from "../../../../shared/types";
import { logicDisplayText } from "../../shared/logic-format";
import { blockIcon, formatRunDuration, valueTypeLabel } from "../logic-run-utils";
import { LogicRunInputField, usePreviewObjectRecords } from "./LogicRunInputField";
import { LogicRunResultCard } from "./LogicRunResultCard";

export function InitialPreviewRunPanel({
  definition,
  inputDrafts,
  inputError,
  ontology,
  outputLabel,
  problems,
  ran,
  run,
  runCount,
  running,
  onClearInputDrafts,
  onInputDraftChange,
  onResetInputDrafts,
  onRun
}: {
  definition: LogicFunctionDefinition;
  inputDrafts: Record<string, string>;
  inputError: string | null;
  ontology: OntologyRegistryResponse | null;
  outputLabel: string | null;
  problems?: LogicRunProblem[];
  ran: boolean;
  run: LogicFunctionRunRecord | null;
  runCount?: number;
  running: boolean;
  onClearInputDrafts: () => void;
  onInputDraftChange: (inputId: string, value: string) => void;
  onResetInputDrafts: () => void;
  onRun: () => void;
}) {
  const i18n = useI18n();
  const objectRecordsByType = usePreviewObjectRecords(definition, ontology);
  return (
    <>
      <header className="logic-builder-panel-heading">
        <div>
          <h2>{i18n.t("logic.runPreview")}</h2>
          <p>{i18n.t("logic.previewRunDescription")}</p>
          <p>{i18n.t("logic.previewRunOntologyNotice")}</p>
        </div>
      </header>

      <BlockConfigurationSummary definition={definition} problems={problems ?? []} />

      <section className="logic-run-section">
        <div className="logic-run-section-heading">
          <h3>{i18n.t("logic.functionInputs")}</h3>
          {definition.inputs.length ? (
            <div className="logic-run-heading-actions">
              <Button aria-label={i18n.t("logic.useSampleInput")} icon="reset" minimal small onClick={onResetInputDrafts} />
              <Button minimal onClick={onClearInputDrafts} small>
                {i18n.t("logic.clearAll")}
              </Button>
            </div>
          ) : null}
        </div>
        {definition.inputs.length ? (
          definition.inputs.map((item) => (
            <LogicRunInputField
              input={item}
              key={item.id}
              objectRecords={objectRecordsByType[item.id] ?? []}
              objectTypes={ontology?.objectTypes ?? []}
              value={inputDrafts[item.id] ?? ""}
              onInputDraftChange={onInputDraftChange}
            />
          ))
        ) : (
          <p className="logic-run-empty-copy">{i18n.t("logic.noConfigurationNeeded")}</p>
        )}
        {inputError ? <Callout className="logic-run-input-error" intent={Intent.DANGER}>{inputError}</Callout> : null}
      </section>

      <section className={`logic-run-section logic-run-output-section${ran ? "" : " is-empty"}`}>
        <div className="logic-run-section-heading">
          <h3>{i18n.t("logic.functionOutput")}</h3>
          <Tag minimal>(x){outputLabel ? ` ${outputLabel}` : ""}</Tag>
        </div>
        {ran ? (
          <>
            <div className="logic-run-success-row">
              <Icon icon="tick-circle" intent={Intent.SUCCESS} />
              <strong>{i18n.t("logic.successfullyRan")}</strong>
            </div>
            {run ? <LogicRunResultCard compact definition={definition} proposalPreview run={run} title={outputLabel} /> : null}
            <div className="logic-run-token-row">
              <Button icon="panel-table" outlined small>{i18n.t("logic.tokenUsageByModel")}</Button>
              <small>{i18n.t("logic.inDuration", { duration: run ? formatRunDuration(run) : "0s" })}</small>
            </div>
          </>
        ) : null}
      </section>

      <section className="logic-run-recent">
        <header>
          <Icon icon="history" />
          <div>
            <strong>{i18n.t("logic.recentPreviewRuns")}</strong>
            <small>{i18n.t("logic.completedRuns", { count: i18n.number(runCount ?? (run ? 1 : 0)) })}</small>
          </div>
          <Icon icon="chevron-up" />
        </header>
        {ran ? null : <p className="logic-run-empty-copy">{i18n.t("logic.recentPreviewRunsEmpty")}</p>}
      </section>

      <div className="logic-run-footer">
        <Button icon="play" intent={Intent.PRIMARY} loading={running} onClick={onRun}>
          {i18n.t("logic.runPreviewWithShortcut", { shortcut: "Ctrl + Enter" })}
        </Button>
      </div>
    </>
  );
}

function BlockConfigurationSummary({
  definition,
  problems
}: {
  definition: LogicFunctionDefinition;
  problems: LogicRunProblem[];
}) {
  const i18n = useI18n();
  if (!definition.blocks.length) return null;
  const problemsByBlockId = new Map<string, LogicRunProblem[]>();
  for (const problem of problems) {
    if (!problem.blockId) continue;
    const blockProblems = problemsByBlockId.get(problem.blockId) ?? [];
    blockProblems.push(problem);
    problemsByBlockId.set(problem.blockId, blockProblems);
  }

  return (
    <section className="logic-run-section logic-run-block-config-section">
      <div className="logic-run-section-heading">
        <h3>{i18n.t("logic.blockConfiguration")}</h3>
        <Tag minimal>{i18n.t("logic.metricBlocks")} {i18n.number(definition.blocks.length)}</Tag>
      </div>
      <p>{i18n.t("logic.blockConfigurationDescription")}</p>
      <div className="logic-run-block-config-list">
        {definition.blocks.map((block) => (
          <BlockConfigurationCard
            block={block}
            inputLabelById={new Map(definition.inputs.map((input) => [input.id, logicDisplayText(input.label, i18n, input.id)]))}
            key={block.id}
            outputLabelById={new Map(definition.outputs.map((output) => [output.id, logicDisplayText(output.label, i18n, output.id)]))}
            problems={problemsByBlockId.get(block.id) ?? []}
          />
        ))}
      </div>
    </section>
  );
}

function BlockConfigurationCard({
  block,
  inputLabelById,
  outputLabelById,
  problems
}: {
  block: LogicBlockDefinition;
  inputLabelById: Map<string, string>;
  outputLabelById: Map<string, string>;
  problems: LogicRunProblem[];
}) {
  const i18n = useI18n();
  const title = logicDisplayText(block.label, i18n, block.id);
  const inputRefs = blockConfigurationInputs(block);
  const outputLabel = block.outputKey
    ? outputLabelById.get(block.outputKey) ?? block.outputKey
    : i18n.t("logic.noValueSet");
  return (
    <article className="logic-run-block-config-card">
      <header>
        <Icon icon={blockIcon(block.kind) as never} />
        <div>
          <strong>{title}</strong>
          <small>{blockKindLabel(block, i18n)}</small>
        </div>
        <Tag minimal intent={problems.length ? Intent.WARNING : Intent.SUCCESS}>
          {problems.length ? i18n.t("logic.draftProblemCount", { count: i18n.number(problems.length) }) : i18n.t("logic.blockValidationReady")}
        </Tag>
      </header>
      <dl>
        <div>
          <dt>{i18n.t("logic.blockInputRefs")}</dt>
          <dd>{inputRefs.length ? inputRefs.map((ref) => inputLabelById.get(ref) ?? ref).join(", ") : i18n.t("logic.blockNoInputRefs")}</dd>
        </div>
        {block.kind === "loop" ? (
          <div>
            <dt>{i18n.t("logic.blockLoopVariables")}</dt>
            <dd>{block.loop?.elementVariable || "element"} / {block.loop?.indexVariable || "index"}</dd>
          </div>
        ) : null}
        {block.kind === "array_to_list" ? (
          <div>
            <dt>{i18n.t("logic.blockArraySource")}</dt>
            <dd>{block.condition || block.inputRefs?.[0] || i18n.t("logic.noValueSet")}</dd>
          </div>
        ) : null}
        <div>
          <dt>{i18n.t("logic.blockOutputRef")}</dt>
          <dd>{outputLabel}</dd>
        </div>
      </dl>
    </article>
  );
}

function blockConfigurationInputs(block: LogicBlockDefinition): string[] {
  const refs = new Set<string>();
  for (const ref of block.inputRefs ?? []) {
    if (ref.trim()) refs.add(ref.trim());
  }
  if (block.kind === "loop") {
    const collectionRef = block.loop?.collectionRef || block.condition;
    if (collectionRef?.trim()) refs.add(collectionRef.trim());
  } else if (block.kind === "array_to_list") {
    const sourceRef = block.condition || block.inputRefs?.[0];
    if (sourceRef?.trim()) refs.add(sourceRef.trim());
  } else if (block.kind === "condition" && block.condition?.trim()) {
    refs.add(block.condition.trim());
  }
  for (const ref of Object.values(block.inputBindings ?? {})) {
    if (ref.trim()) refs.add(ref.trim());
  }
  return [...refs];
}

function blockKindLabel(block: LogicBlockDefinition, i18n: ReturnType<typeof useI18n>): string {
  if (block.kind === "loop") return `${i18n.t("logic.loop")} · ${valueTypeLabel("list", i18n)}`;
  if (block.kind === "array_to_list") return i18n.t("logic.arrayToList");
  if (block.kind === "condition") return i18n.t("logic.condition");
  if (block.kind === "apply_action") return i18n.t("logic.action");
  if (block.kind === "use_llm") return i18n.t("logic.useLlm");
  if (block.kind === "execute_function") return i18n.t("logic.function");
  return i18n.t("logic.variable");
}
