import {
  Button,
  Callout,
  Drawer,
  HTMLSelect,
  Icon,
  Radio,
  RadioGroup,
  Spinner,
  Tag,
} from "@blueprintjs/core";
import type {
  MachineryChangelogDatasetColumn,
  MachineryProcessDefinition,
  MachineryProcessLogSetupOptionsResponse,
  MachineryProcessLogSetupPreflightResponse,
  MachineryProcessLogSetupInstallRequest,
  MachineryProcessLogSetupInstallResponse,
  MachineryProcessLogSetupInitializationResponse,
} from "#shared/machinery";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  applyMachineryProcessLogBinding,
  machineryObjectEditHistoryEnabled,
  machineryPreferredProcessLogCandidate,
  machineryProcessLogCandidates,
} from "../domain/MachineryProcessLogSetup";
import {
  loadMachineryProcessLogSetupOptions,
  preflightMachineryProcessLogSetup,
  installMachineryProcessLogSetup,
  initializeMachineryProcessLogSetup,
} from "../services/machineryProcessLogSetupClient";
import type { MachineryProjectMetadata } from "../services/machineryProjectClient";
import { useI18n } from "../../../i18n/context";
import { MachineryDrawerHeader } from "./MachineryDrawerHeader";
import { MACHINERY_ELEMENT_ICONS } from "./machineryIconography";
import { MachineryRetainedHistory } from "./MachineryRetainedHistory";

type LogSource = "external_changelog" | "object_edit_history";
type SetupMode = "managed" | "custom";
type ChangelogFields = NonNullable<Parameters<typeof preflightMachineryProcessLogSetup>[1]["changelogFields"]>;

export function MachineryDataSetupDialog({
  containerId,
  definition,
  isOpen,
  projectId,
  projectMetadata,
  onApply,
  onClose,
}: {
  containerId: string | null;
  definition: MachineryProcessDefinition;
  isOpen: boolean;
  projectId: string | null;
  projectMetadata: MachineryProjectMetadata | null;
  onApply: (definition: MachineryProcessDefinition) => void;
  onClose: () => void;
}) {
  const i18n = useI18n();
  const container = definition.containers.find((item) => item.id === containerId);
  const processObject = definition.processObjects.find(
    (item) => item.id === container?.processObjectId,
  );
  const catalog = projectMetadata?.catalog;
  const candidates = useMemo(
    () => catalog && processObject?.objectTypeId
      ? machineryProcessLogCandidates(catalog, processObject.objectTypeId)
      : [],
    [catalog, processObject?.objectTypeId],
  );
  const preferredCandidate = useMemo(
    () => catalog && processObject?.objectTypeId
      ? machineryPreferredProcessLogCandidate(catalog, processObject.objectTypeId)
      : null,
    [catalog, processObject?.objectTypeId],
  );
  const existingBinding = definition.logBindings.find(
    (binding) => binding.processObjectId === processObject?.id,
  );
  const [source, setSource] = useState<LogSource>("external_changelog");
  const [setupMode, setSetupMode] = useState<SetupMode>("managed");
  const [candidateId, setCandidateId] = useState("");
  const [preflight, setPreflight] = useState<MachineryProcessLogSetupPreflightResponse | null>(null);
  const [preflightError, setPreflightError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [setupOptions, setSetupOptions] = useState<MachineryProcessLogSetupOptionsResponse | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [datasetId, setDatasetId] = useState("");
  const [changelogFields, setChangelogFields] = useState<Partial<ChangelogFields>>({});
  const [installing, setInstalling] = useState(false);
  const [installation, setInstallation] = useState<MachineryProcessLogSetupInstallResponse | null>(null);
  const [initialization, setInitialization] = useState<MachineryProcessLogSetupInitializationResponse | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSetupMode("managed");
    setSource("external_changelog");
    setCandidateId(
      existingBinding?.logObjectTypeId
      || preferredCandidate?.objectTypeId
      || "",
    );
    setPreflight(null);
    setPreflightError(null);
    setChecking(false);
    setDatasetId("");
    setChangelogFields({});
    setInstalling(false);
    setInstallation(null);
    setInitialization(null);
  }, [existingBinding?.logObjectTypeId, isOpen, preferredCandidate?.objectTypeId]);

  useEffect(() => {
    if (!isOpen || !projectId) return;
    const controller = new AbortController();
    setSetupOptions(null);
    setOptionsError(null);
    void loadMachineryProcessLogSetupOptions(projectId, controller.signal)
      .then(setSetupOptions)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setOptionsError(error instanceof Error ? error.message : i18n.t("machinery.dataSetup.inspectDatasetsFailed"));
        }
      });
    return () => controller.abort();
  }, [isOpen, projectId]);

  const candidate = candidates.find((item) => item.objectTypeId === candidateId) ?? null;
  const editHistoryEnabled = Boolean(
    catalog
    && processObject?.objectTypeId
    && machineryObjectEditHistoryEnabled(catalog, processObject.objectTypeId),
  );
  const platformEditHistoryCapability = setupOptions?.platformEditHistory;
  const platformEditHistoryAvailable = editHistoryEnabled
    && platformEditHistoryCapability?.status === "available";
  const processReady = Boolean(processObject?.objectTypeId && processObject.statePropertyId);
  const selectedDataset = setupOptions?.changelogDatasets.find((dataset) => dataset.resourceId === datasetId);
  const mappedDatasetReady = Boolean(
    selectedDataset
    && changelogFields.processId
    && changelogFields.state
    && changelogFields.timestamp,
  );
  const managedSourceReady = source === "object_edit_history"
    ? platformEditHistoryAvailable && Boolean(candidate?.compatible)
    : Boolean(candidate?.compatible) || (source === "external_changelog" && mappedDatasetReady);
  const canCheck = Boolean(projectId)
    && processReady
    && (setupMode === "custom" ? Boolean(candidate?.compatible) : managedSourceReady);

  async function connect() {
    if (!projectId || !processObject || !canCheck || checking) return;
    setChecking(true);
    setPreflight(null);
    setPreflightError(null);
    try {
      const request: MachineryProcessLogSetupInstallRequest = {
        processObjectTypeId: processObject.objectTypeId,
        statePropertyId: processObject.statePropertyId,
        mode: setupMode,
        source,
        ...(candidateId ? { logObjectTypeId: candidateId } : {}),
        ...(setupMode === "managed" && source === "external_changelog" && datasetId
          ? {
              sourceDatasetResourceId: datasetId,
              changelogFields: changelogFields as ChangelogFields,
            }
          : {}),
      };
      if (
        setupMode === "managed"
        && preflight?.status === "installation_required"
        && preflight.artifacts.pipeline === "pending"
        && preflight.artifacts.processLogObject === "ready"
      ) {
        setInstalling(true);
        const initialized = await initializeMachineryProcessLogSetup(projectId, request);
        setInitialization(initialized);
        if (initialized.status === "ready") {
          onApply(applyMachineryProcessLogBinding(definition, processObject.id, initialized.binding));
          onClose();
        }
      } else if (setupMode === "managed" && preflight?.status === "installation_required") {
        setInstalling(true);
        const installed = await installMachineryProcessLogSetup(projectId, request);
        setInstallation(installed);
        if (installed.initialization) setInitialization(installed.initialization);
        if (installed.status === "installed") {
          if (installed.initialization?.status === "ready") {
            onApply(applyMachineryProcessLogBinding(definition, processObject.id, installed.initialization.binding));
            onClose();
          } else if (!installed.initialization) {
            setPreflight({
              ...preflight,
              status: "installation_required",
              ok: false,
              artifacts: { ...preflight.artifacts, pipeline: "pending" },
            });
          }
        }
      } else {
        const result = await preflightMachineryProcessLogSetup(projectId, request);
        setPreflight(result);
        if (result.status === "ready" && result.binding) {
          onApply(applyMachineryProcessLogBinding(definition, processObject.id, result.binding));
          onClose();
        }
      }
    } catch (error: unknown) {
      setPreflightError(error instanceof Error ? error.message : i18n.t("machinery.dataSetup.verifyFailed"));
    } finally {
      setChecking(false);
      setInstalling(false);
    }
  }

  return (
    <Drawer
      className="machinery-data-setup-drawer"
      hasBackdrop={false}
      isCloseButtonShown={false}
      isOpen={isOpen}
      onClose={onClose}
      position="right"
      size={760}
    >
      <MachineryDrawerHeader
        closeLabel={i18n.t("common.close")}
        icon="database"
        onClose={onClose}
        title={i18n.t("machinery.dataSetup.title")}
      />
      <div className="machinery-data-setup-drawer-body">
        <div className="machinery-setup-intro">
          <span aria-hidden="true" className="machinery-setup-intro-icon">
            <Icon icon="info-sign" size={16} />
          </span>
          <div>
            <strong>{i18n.t("machinery.dataSetup.introTitle")}</strong>
            <span>
              {i18n.t("machinery.dataSetup.introHelp")}
            </span>
          </div>
        </div>

        <SetupStep number={1} title={i18n.t("machinery.dataSetup.processObjectStep")}>
          {processObject ? (
            <div className="machinery-setup-summary-grid">
              <Summary
                icon={MACHINERY_ELEMENT_ICONS.rootProcess}
                label={i18n.t("machinery.dataSetup.process")}
                value={container?.label ?? processObject.label}
              />
              <Summary
                icon="database"
                label={i18n.t("machinery.dataSetup.objectType")}
                value={processObject.objectTypeId || i18n.t("machinery.dataSetup.notConfigured")}
              />
              <Summary
                icon="property"
                label={i18n.t("machinery.dataSetup.stateProperty")}
                value={processObject.statePropertyId || i18n.t("machinery.dataSetup.notConfigured")}
              />
            </div>
          ) : (
            <Callout intent="warning">{i18n.t("machinery.dataSetup.selectContainer")}</Callout>
          )}
          {!processReady && processObject ? (
            <Callout intent="warning">
              {i18n.t("machinery.dataSetup.processNotReady")}
            </Callout>
          ) : null}
        </SetupStep>

        <SetupStep number={2} title={i18n.t("machinery.dataSetup.setupMethod")}>
          <RadioGroup
            onChange={(event) => {
              setSetupMode(event.target.value as SetupMode);
              setPreflight(null);
              setPreflightError(null);
            }}
            selectedValue={setupMode}
          >
            <Radio
              labelElement={(
                <SourceLabel
                  detail={i18n.t("machinery.dataSetup.managedDetail")}
                  icon="automatic-updates"
                  label={i18n.t("machinery.dataSetup.managedLabel")}
                  tag={i18n.t("machinery.dataSetup.recommended")}
                />
              )}
              value="managed"
            />
            <Radio
              labelElement={(
                <SourceLabel
                  detail={i18n.t("machinery.dataSetup.customDetail")}
                  icon="property"
                  label={i18n.t("machinery.dataSetup.customLabel")}
                  tag={i18n.t("machinery.dataSetup.advanced")}
                />
              )}
              value="custom"
            />
          </RadioGroup>
        </SetupStep>

        <SetupStep number={3} title={setupMode === "managed" ? i18n.t("machinery.dataSetup.trackedChanges") : i18n.t("machinery.dataSetup.customLogObject")}>
          {!projectMetadata ? (
            <Callout icon="refresh">{i18n.t("machinery.dataSetup.loadingCatalog")}</Callout>
          ) : setupMode === "managed" ? (
            <>
              <RadioGroup
                onChange={(event) => {
                  setSource(event.target.value as LogSource);
                  setPreflight(null);
                  setPreflightError(null);
                }}
                selectedValue={source}
              >
                <Radio
                  labelElement={(
                    <SourceLabel
                      detail={i18n.t("machinery.dataSetup.externalChangelogDetail")}
                      icon="database"
                      label={i18n.t("machinery.dataSetup.externalChangelogLabel")}
                      tag={i18n.t("machinery.dataSetup.externalEdits")}
                    />
                  )}
                  value="external_changelog"
                />
                <Radio
                  disabled={!platformEditHistoryAvailable}
                  labelElement={(
                    <SourceLabel
                      detail={!editHistoryEnabled
                        ? i18n.t("machinery.dataSetup.editHistoryEnable")
                        : platformEditHistoryCapability?.reason
                          ?? i18n.t("machinery.dataSetup.editHistoryChecking")}
                      icon="history"
                      label={i18n.t("machinery.dataSetup.editHistoryLabel")}
                      tag={!editHistoryEnabled
                        ? i18n.t("machinery.dataSetup.notEnabled")
                        : platformEditHistoryCapability?.status === "available" ? i18n.t("machinery.dataSetup.available") : i18n.t("machinery.dataSetup.unavailable")}
                    />
                  )}
                  value="object_edit_history"
                />
              </RadioGroup>
              {candidate?.compatible ? (
                <Callout intent="success" title={i18n.t("machinery.dataSetup.managedDetectedTitle")}>
                  {i18n.t("machinery.dataSetup.managedDetectedBody", { label: candidate.label })}
                </Callout>
              ) : source === "external_changelog" ? (
                <ChangelogDatasetConfiguration
                  fields={changelogFields}
                  onDatasetChange={(nextDatasetId) => {
                    setDatasetId(nextDatasetId);
                    const dataset = setupOptions?.changelogDatasets.find((item) => item.resourceId === nextDatasetId);
                    setChangelogFields(dataset ? detectChangelogFields(dataset.columns) : {});
                    setPreflight(null);
                  }}
                  onFieldsChange={(fields) => {
                    setChangelogFields(fields);
                    setPreflight(null);
                  }}
                  options={setupOptions}
                  optionsError={optionsError}
                  selectedDatasetId={datasetId}
                />
              ) : null}
            </>
          ) : (
            <>
              <label className="machinery-setup-field">
                <span>{i18n.t("machinery.dataSetup.logObjectType")}</span>
                <HTMLSelect
                  fill
                  value={candidateId}
                  onChange={(event) => setCandidateId(event.target.value)}
                >
                  <option value="">{i18n.t("machinery.dataSetup.selectPublishedLogObjectType")}</option>
                  {candidates.map((item) => (
                    <option key={item.objectTypeId} value={item.objectTypeId}>
                      {item.label}{item.compatible ? ` ${i18n.t("machinery.dataSetup.standardContractSuffix")}` : ` ${i18n.t("machinery.dataSetup.incompatibleSuffix")}`}
                    </option>
                  ))}
                </HTMLSelect>
              </label>
              {candidate ? <ProcessLogContract candidate={candidate} /> : (
                <Callout intent="primary">
                  {i18n.t("machinery.dataSetup.customMappingHelp")}
                </Callout>
              )}
            </>
          )}
        </SetupStep>

        {isOpen && projectId && processObject?.objectTypeId && processObject.statePropertyId ? (
          <>
          <MachineryRetainedHistory projectId={projectId} objectTypeId={processObject.objectTypeId} statePropertyId={processObject.statePropertyId} />
          <MachineryRetainedHistory projectId={projectId} objectTypeId={processObject.objectTypeId} statePropertyId={processObject.statePropertyId} editHistory />
          </>
        ) : null}

        {preflight?.status === "installation_required" ? (
          <Callout intent="warning" title={i18n.t("machinery.dataSetup.installationRequiredTitle")}>
            {i18n.t("machinery.dataSetup.installationRequiredBody")}
            <SetupArtifactSummary response={preflight} />
          </Callout>
        ) : null}
        {preflight?.status === "blocked" ? (
          <Callout intent="danger" title={i18n.t("machinery.dataSetup.processDataNotReady")}>
            {preflight.issues.join(" ")}
          </Callout>
        ) : null}
        {installation ? (
          <Callout
            intent={installation.status === "installed" ? "success" : "warning"}
            title={installation.status === "installed" ? i18n.t("machinery.dataSetup.managedInstalledTitle") : i18n.t("machinery.dataSetup.managedAwaitingReviewTitle")}
          >
            {installation.status === "installed"
              ? i18n.t("machinery.dataSetup.managedInstalledBody")
              : i18n.t("machinery.dataSetup.managedAwaitingReviewBody", { installationId: installation.installation.installationId })}
          </Callout>
        ) : null}
        {initialization ? (
          <Callout
            intent={initialization.status === "ready" ? "success" : "warning"}
            title={initialization.status === "ready" ? i18n.t("machinery.dataSetup.initialBuildReadyTitle") : i18n.t("machinery.dataSetup.waitingForIndexTitle")}
          >
            {initialization.status === "ready"
              ? i18n.t("machinery.dataSetup.initialBuildReadyBody")
              : i18n.t("machinery.dataSetup.waitingForIndexBody", { status: initialization.objectIndex })}
          </Callout>
        ) : null}
        {preflightError ? <Callout intent="danger">{preflightError}</Callout> : null}

        <Callout className="machinery-setup-install-note" icon="endorsed" intent="primary">
          {setupMode === "managed"
            ? i18n.t("machinery.dataSetup.managedNote")
            : i18n.t("machinery.dataSetup.customNote")}
        </Callout>
      </div>
      <div className="machinery-data-setup-drawer-footer">
          <>
            <Button onClick={onClose}>{i18n.t("machinery.dataSetup.cancel")}</Button>
            <Button disabled={!canCheck || checking || installing} icon="tick" intent="primary" onClick={() => void connect()}>
              {checking ? <><Spinner size={14} /> {i18n.t("machinery.dataSetup.verifying")}</> : setupMode === "managed" ? i18n.t("machinery.dataSetup.reviewManaged") : i18n.t("machinery.dataSetup.connectCustom")}
            </Button>
          </>
      </div>
    </Drawer>
  );
}

function SetupStep({
  children,
  number,
  title,
}: {
  children: ReactNode;
  number: number;
  title: string;
}) {
  return (
    <section className="machinery-setup-step">
      <header>
        <span>{number}</span>
        <strong>{title}</strong>
      </header>
      <div className="machinery-setup-step-body">{children}</div>
    </section>
  );
}

function SourceLabel({
  detail,
  icon,
  label,
  tag,
}: {
  detail: string;
  icon: "automatic-updates" | "property" | "database" | "history";
  label: string;
  tag: string;
}) {
  return (
    <span className="machinery-setup-source-label">
      <span>
        <Icon aria-hidden icon={icon} size={14} />
        <strong>{label}</strong>
        <Tag minimal>{tag}</Tag>
      </span>
      <small>{detail}</small>
    </span>
  );
}

function Summary({
  icon,
  label,
  value,
}: {
  icon: "cube" | "database" | "property";
  label: string;
  value: string;
}) {
  return (
    <div>
      <span aria-hidden="true" className="machinery-setup-summary-icon">
        <Icon icon={icon} size={14} />
      </span>
      <span className="machinery-setup-summary-label">{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function ChangelogDatasetConfiguration({
  fields,
  onDatasetChange,
  onFieldsChange,
  options,
  optionsError,
  selectedDatasetId,
}: {
  fields: Partial<ChangelogFields>;
  onDatasetChange: (datasetId: string) => void;
  onFieldsChange: (fields: Partial<ChangelogFields>) => void;
  options: MachineryProcessLogSetupOptionsResponse | null;
  optionsError: string | null;
  selectedDatasetId: string;
}) {
  const i18n = useI18n();
  if (optionsError) return <Callout intent="danger">{optionsError}</Callout>;
  if (!options) return <Callout icon="refresh">{i18n.t("machinery.dataSetup.loadingDatasets")}</Callout>;
  const dataset = options.changelogDatasets.find((item) => item.resourceId === selectedDatasetId);
  return (
    <div className="machinery-setup-dataset">
      <label className="machinery-setup-field">
        <span>{i18n.t("machinery.dataSetup.changelogDataset")}</span>
        <HTMLSelect fill value={selectedDatasetId} onChange={(event) => onDatasetChange(event.target.value)}>
          <option value="">{i18n.t("machinery.dataSetup.selectProjectDataset")}</option>
          {options.changelogDatasets.map((item) => (
            <option key={item.resourceId} value={item.resourceId}>{item.name}</option>
          ))}
        </HTMLSelect>
      </label>
      {!options.changelogDatasets.length ? (
        <Callout intent="warning">
          {i18n.t("machinery.dataSetup.noActiveDataset")}
        </Callout>
      ) : null}
      {dataset ? (
        <div className="machinery-setup-column-grid">
          <ChangelogColumnField
            columns={dataset.columns}
            label={i18n.t("machinery.dataSetup.processIdRequired")}
            onChange={(value) => onFieldsChange({ ...fields, processId: value })}
            requiredType="string"
            value={fields.processId ?? ""}
          />
          <ChangelogColumnField
            columns={dataset.columns}
            label={i18n.t("machinery.dataSetup.stateRequired")}
            onChange={(value) => onFieldsChange({ ...fields, state: value })}
            requiredType="string"
            value={fields.state ?? ""}
          />
          <ChangelogColumnField
            columns={dataset.columns}
            label={i18n.t("machinery.dataSetup.timestampRequired")}
            onChange={(value) => onFieldsChange({ ...fields, timestamp: value })}
            requiredType="timestamp"
            value={fields.timestamp ?? ""}
          />
          <ChangelogColumnField
            columns={dataset.columns}
            label={i18n.t("machinery.dataSetup.isDeleted")}
            onChange={(value) => onFieldsChange({ ...fields, isDeleted: value || undefined })}
            requiredType="boolean"
            value={fields.isDeleted ?? ""}
          />
        </div>
      ) : null}
    </div>
  );
}

function ChangelogColumnField({
  columns,
  label,
  onChange,
  requiredType,
  value,
}: {
  columns: MachineryChangelogDatasetColumn[];
  label: string;
  onChange: (value: string) => void;
  requiredType: "string" | "timestamp" | "boolean";
  value: string;
}) {
  const i18n = useI18n();
  return (
    <label className="machinery-setup-field">
      <span>{label}</span>
      <HTMLSelect fill value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{i18n.t("machinery.dataSetup.selectColumn")}</option>
        {columns.filter((column) => column.type === requiredType).map((column) => (
          <option key={column.id} value={column.id}>{column.label}</option>
        ))}
      </HTMLSelect>
    </label>
  );
}

function detectChangelogFields(columns: MachineryChangelogDatasetColumn[]): Partial<ChangelogFields> {
  const byId = new Map(columns.map((column) => [column.id.toLocaleLowerCase().replace(/[^a-z0-9]/g, ""), column]));
  const find = (aliases: string[], type: MachineryChangelogDatasetColumn["type"]) => aliases
    .map((alias) => byId.get(alias.toLocaleLowerCase().replace(/[^a-z0-9]/g, "")))
    .find((column) => column?.type === type)?.id;
  return {
    processId: find(["processId", "objectId", "caseId"], "string"),
    state: find(["state", "newState", "currentState"], "string"),
    timestamp: find(["timestamp", "occurredAt", "changedAt", "updatedAt"], "timestamp"),
    isDeleted: find(["isDeleted", "deleted"], "boolean"),
  };
}

function SetupArtifactSummary({ response }: { response: MachineryProcessLogSetupPreflightResponse }) {
  const i18n = useI18n();
  const artifacts: Array<[string, keyof typeof response.artifacts]> = [
    [i18n.t("machinery.dataSetup.processObject"), "processObject"],
    [i18n.t("machinery.dataSetup.processLogObject"), "processLogObject"],
    [i18n.t("machinery.dataSetup.ontologyLink"), "ontologyLink"],
    [i18n.t("machinery.dataSetup.pipeline"), "pipeline"],
  ];
  return (
    <div className="machinery-setup-artifacts">
      {artifacts.map(([label, key]) => {
        const status = response.artifacts[key];
        return (
          <div key={key}>
            <span>{label}</span>
            <Tag intent={status === "ready" ? "success" : status === "incompatible" ? "danger" : "warning"} minimal>
              {status.replace("_", " ")}
            </Tag>
          </div>
        );
      })}
    </div>
  );
}

function ProcessLogContract({
  candidate,
}: {
  candidate: ReturnType<typeof machineryProcessLogCandidates>[number];
}) {
  const i18n = useI18n();
  const rows: Array<[string, string | undefined, boolean]> = [
    [i18n.t("machinery.dataSetup.logId"), candidate.fields.logId, true],
    [i18n.t("machinery.dataSetup.processId"), candidate.fields.processId, true],
    [i18n.t("machinery.dataSetup.oldState"), candidate.fields.oldState, true],
    [i18n.t("machinery.dataSetup.newState"), candidate.fields.newState, true],
    [i18n.t("machinery.dataSetup.timestamp"), candidate.fields.timestamp, true],
    [i18n.t("machinery.dataSetup.isLatest"), candidate.fields.latest, false],
    [i18n.t("machinery.dataSetup.durationMs"), candidate.fields.durationMillis, false],
    [i18n.t("machinery.dataSetup.path"), candidate.fields.path, false],
    [i18n.t("machinery.dataSetup.actionTypeRid"), candidate.fields.actionTypeRid, false],
    [i18n.t("machinery.dataSetup.owningRid"), candidate.fields.owningRid, false],
  ];
  return (
    <div className={`machinery-setup-contract ${candidate.compatible ? "is-ready" : "has-errors"}`}>
      <div className="machinery-setup-contract-heading">
        <strong>{candidate.label}</strong>
        <Tag intent={candidate.compatible ? "success" : "danger"} minimal>
          {candidate.compatible ? i18n.t("machinery.dataSetup.ready") : i18n.t("machinery.dataSetup.missingFields", { count: candidate.issues.length })}
        </Tag>
      </div>
      <div className="machinery-setup-contract-grid">
        {rows.map(([label, value, required]) => (
          <div key={label}>
            <span>{label}{required ? " *" : ""}</span>
            <code>{value || i18n.t("machinery.dataSetup.notMapped")}</code>
          </div>
        ))}
      </div>
      {!candidate.compatible ? (
        <Callout intent="danger">
          {i18n.t("machinery.dataSetup.missingRequiredFields", { fields: candidate.issues.join(", ") })}
        </Callout>
      ) : null}
    </div>
  );
}
