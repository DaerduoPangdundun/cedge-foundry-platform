import {
  Button,
  Callout,
  Classes,
  FormGroup,
  HTMLSelect,
  Icon,
  Spinner,
  Tag
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import { useI18n } from "../../../i18n/context";
import type { ActionType } from "../../../shared/types";
import { loadDataConnectionRegistry } from "../../data-connection/shared/services/dataConnectionClient";
import {
  actionTypeExecutionBindingKey,
  actionTypeExecutionBindingRevisionPayload,
  actionTypeExecutionOperation,
  actionTypeExecutionSourceOptions,
  type ActionTypeExecutionSourceOption
} from "./ActionTypeExecutionBindingModel";

export function ActionTypeExecutionBindingCard({
  actionType,
  canEdit = true,
  projectId,
  onCreateActionTypeDraft
}: {
  actionType: ActionType;
  canEdit?: boolean;
  projectId: string | null;
  onCreateActionTypeDraft: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const i18n = useI18n();
  const operation = actionTypeExecutionOperation(actionType);
  const currentBinding = actionType.executor?.dataConnection;
  const interfaceBinding = actionType.executor?.name === "interface_data_connection_writeback"
    && actionType.executor.supported;
  const bound = Boolean(currentBinding || interfaceBinding);
  const canConfigure = Boolean(canEdit && projectId && operation);
  const [open, setOpen] = useState(false);
  const [loadState, setLoadState] = useState<
    | { status: "idle" | "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; options: ActionTypeExecutionSourceOption[] }
  >({ status: "idle" });
  const [selectedKey, setSelectedKey] = useState("");
  const [revisionParameterId, setRevisionParameterId] = useState(
    currentBinding?.expectedRevisionParameterId ?? ""
  );
  const [revisionParameterIdsByObjectParameterId, setRevisionParameterIdsByObjectParameterId] = useState<
    Record<string, string>
  >(currentBinding?.expectedRevisionParameterIdsByObjectParameterId ?? {});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !canConfigure || !projectId || operation?.dynamicInterface) return;
    let active = true;
    setLoadState({ status: "loading" });
    void loadDataConnectionRegistry(projectId)
      .then((registry) => {
        if (!active) return;
        const options = actionTypeExecutionSourceOptions(registry);
        setLoadState({ status: "ready", options });
        const existingKey = currentBinding
          ? actionTypeExecutionBindingKey(currentBinding)
          : "";
        setSelectedKey(options.some((option) => actionTypeExecutionBindingKey(option) === existingKey)
          ? existingKey
          : actionTypeExecutionBindingKey(options[0] ?? { sourceId: "", objectRef: "" }));
      })
      .catch((error: unknown) => {
        if (active) {
          setLoadState({
            status: "error",
            message: error instanceof Error ? error.message : String(error)
          });
        }
      });
    return () => {
      active = false;
    };
  }, [canConfigure, open, projectId, actionType.id, actionType.version, operation?.dynamicInterface]);

  const selectedSource = useMemo(
    () => loadState.status === "ready"
      ? loadState.options.find((option) => actionTypeExecutionBindingKey(option) === selectedKey)
      : undefined,
    [loadState, selectedKey]
  );
  const parameterOptions = actionType.parameters ?? [];
  const revisionProtectionEnabled = operation?.multiRecord
    ? Boolean(operation.recordIdParameterIds?.length)
      && operation.recordIdParameterIds!.every((parameterId) =>
        Boolean(revisionParameterIdsByObjectParameterId[parameterId])
      )
    : Boolean(revisionParameterId);

  return (
    <>
      <section className="object-resource-card action-type-execution-binding-card">
        <header>
          <h4>{i18n.t("actionDetail.executionSource.title")}</h4>
          <Tag minimal intent={bound ? "success" : "warning"}>
            {bound
              ? i18n.t("actionDetail.executionSource.bound")
              : i18n.t("actionDetail.executionSource.unbound")}
          </Tag>
          {canEdit ? <Button
            small
            icon="database"
            disabled={!canConfigure}
            text={bound
              ? i18n.t("actionDetail.executionSource.change")
              : i18n.t("actionDetail.executionSource.configure")}
            onClick={() => {
              setRevisionParameterId(currentBinding?.expectedRevisionParameterId ?? "");
              setRevisionParameterIdsByObjectParameterId(
                currentBinding?.expectedRevisionParameterIdsByObjectParameterId ?? {}
              );
              setSaveError(null);
              setOpen(true);
            }}
          /> : null}
        </header>
        {operation?.dynamicInterface && interfaceBinding ? (
          <div className="action-type-execution-binding-card__binding">
            <Icon icon="git-branch" />
            <span>
              <strong>{operation.interfaceId}</strong>
              <small>{i18n.t("actionDetail.executionSource.interfaceDynamicLabel")}</small>
            </span>
            <Tag minimal>{operation.action}</Tag>
            <Tag minimal intent="success">
              {i18n.t("actionDetail.executionSource.interfaceResolutionTag")}
            </Tag>
          </div>
        ) : currentBinding ? (
          <div className="action-type-execution-binding-card__binding">
            <Icon icon="data-connection" />
            <span>
              <strong>{currentBinding.sourceId}</strong>
              <small>{currentBinding.sourceTypeId} / {currentBinding.objectRef}</small>
            </span>
            <Tag minimal>{currentBinding.action}</Tag>
            <Tag
              minimal
              intent={currentBinding.objectStorageVersion === "osv2" ? "success" : "danger"}
            >
              {currentBinding.objectStorageVersion === "osv2"
                ? i18n.t("actionDetail.executionSource.currentStorage")
                : i18n.t("actionDetail.executionSource.storageUnspecified")}
            </Tag>
            {currentBinding.action === "update" ? (
              <Tag
                minimal
                intent={currentBinding.expectedRevisionParameterId
                  || Object.keys(currentBinding.expectedRevisionParameterIdsByObjectParameterId ?? {}).length
                  ? "success"
                  : "none"}
                icon={currentBinding.expectedRevisionParameterId
                  || Object.keys(currentBinding.expectedRevisionParameterIdsByObjectParameterId ?? {}).length
                  ? "shield"
                  : "disable"}
              >
                {currentBinding.expectedRevisionParameterId
                  || Object.keys(currentBinding.expectedRevisionParameterIdsByObjectParameterId ?? {}).length
                  ? i18n.t("actionDetail.executionSource.versionControlEnabled")
                  : i18n.t("actionDetail.executionSource.versionControlDisabled")}
              </Tag>
            ) : null}
            {currentBinding.multiRecordWriteMode === "partial_with_reconciliation" ? (
              <Tag minimal intent="warning" icon="multi-select">
                {i18n.t("actionDetail.executionSource.multiRecord")}
              </Tag>
            ) : null}
          </div>
        ) : (
          <Callout intent="warning" icon="lock">
            {i18n.t("actionDetail.executionSource.unboundHelp")}
          </Callout>
        )}
        {!projectId ? (
          <Callout intent="danger">{i18n.t("actionDetail.executionSource.projectRequired")}</Callout>
        ) : !operation ? (
          <Callout intent="warning">{i18n.t("actionDetail.executionSource.ruleRequired")}</Callout>
        ) : null}
      </section>

      <LocalizedDialog
        isOpen={canConfigure && open}
        title={i18n.t("actionDetail.executionSource.dialogTitle")}
        onClose={() => !saving && setOpen(false)}
      >
        <div className={Classes.DIALOG_BODY}>
          <Callout icon="git-branch" intent="primary">
            {i18n.t("actionDetail.executionSource.help")}
          </Callout>
          {operation?.dynamicInterface ? (
            <Callout icon="automatic-updates" intent="success">
              {i18n.t("actionDetail.executionSource.interfaceDynamicHelp")}
            </Callout>
          ) : null}
          {!operation?.dynamicInterface && loadState.status === "loading" ? <Spinner size={24} /> : null}
          {!operation?.dynamicInterface && loadState.status === "error" ? (
            <Callout intent="danger">{loadState.message}</Callout>
          ) : null}
          {!operation?.dynamicInterface && loadState.status === "ready" && !loadState.options.length ? (
            <Callout intent="warning">{i18n.t("actionDetail.executionSource.noSources")}</Callout>
          ) : null}
          {!operation?.dynamicInterface && loadState.status === "ready" && loadState.options.length ? (
            <>
              <FormGroup label={i18n.t("actionDetail.executionSource.sourceObject")}>
                <HTMLSelect
                  disabled={saving}
                  fill
                  value={selectedKey}
                  onChange={(event) => setSelectedKey(event.currentTarget.value)}
                >
                  {loadState.options.map((option) => (
                    <option
                      key={actionTypeExecutionBindingKey(option)}
                      value={actionTypeExecutionBindingKey(option)}
                    >
                      {option.sourceName} / {option.objectRef} ({option.sourceTypeName})
                    </option>
                  ))}
                </HTMLSelect>
              </FormGroup>
              <Callout icon="database" intent="primary">
                {i18n.t("actionDetail.executionSource.currentStorageHelp")}
              </Callout>
              {operation?.multiRecord ? (
                <Callout icon="multi-select" intent="warning">
                  {i18n.t("actionDetail.executionSource.multiRecordHelp")}
                </Callout>
              ) : null}
              {operation?.action === "update" ? (
                <Callout icon="key">
                  {i18n.t("actionDetail.executionSource.recordId", {
                    value: operation.recordIdParameterIds?.join(", ") ?? operation.recordIdParameterId ?? ""
                  })}
                </Callout>
              ) : null}
              {operation?.action === "update" && operation.multiRecord ? (
                operation.recordIdParameterIds?.map((objectParameterId) => (
                  <FormGroup
                    key={objectParameterId}
                    label={i18n.t("actionDetail.executionSource.revisionParameterForObject", {
                      value: objectParameterId
                    })}
                    helperText={i18n.t("actionDetail.executionSource.revisionParameterHelp")}
                  >
                    <HTMLSelect
                      disabled={saving}
                      fill
                      value={revisionParameterIdsByObjectParameterId[objectParameterId] ?? ""}
                      onChange={(event) => setRevisionParameterIdsByObjectParameterId((current) => ({
                        ...current,
                        [objectParameterId]: event.currentTarget.value
                      }))}
                    >
                      <option value="">{i18n.t("common.notAvailable")}</option>
                      {parameterOptions.map((parameter) => (
                        <option key={parameter.id} value={parameter.id}>
                          {parameter.label ?? parameter.id}
                        </option>
                      ))}
                    </HTMLSelect>
                  </FormGroup>
                ))
              ) : operation?.action === "update" ? (
                <FormGroup
                  label={i18n.t("actionDetail.executionSource.revisionParameter")}
                  helperText={i18n.t("actionDetail.executionSource.revisionParameterHelp")}
                >
                  <HTMLSelect
                    disabled={saving}
                    fill
                    value={revisionParameterId}
                    onChange={(event) => setRevisionParameterId(event.currentTarget.value)}
                  >
                    <option value="">{i18n.t("common.notAvailable")}</option>
                    {parameterOptions.map((parameter) => (
                      <option key={parameter.id} value={parameter.id}>
                        {parameter.label ?? parameter.id}
                      </option>
                    ))}
                  </HTMLSelect>
                </FormGroup>
              ) : null}
              {operation?.action === "update" && !revisionProtectionEnabled ? (
                <Callout intent="warning" icon="warning-sign">
                  {i18n.t("actionDetail.executionSource.versionControlDisabledHelp")}
                </Callout>
              ) : null}
            </>
          ) : null}
          {saveError ? <Callout intent="danger">{saveError}</Callout> : null}
        </div>
        <div className={Classes.DIALOG_FOOTER}>
          <div className={Classes.DIALOG_FOOTER_ACTIONS}>
            <Button disabled={saving} text={i18n.t("common.cancel")} onClick={() => setOpen(false)} />
            <Button
              intent="primary"
              loading={saving}
              disabled={saving || (!operation?.dynamicInterface && !selectedSource)}
              text={i18n.t("actionDetail.executionSource.createDraft")}
              onClick={async () => {
                if (!operation?.dynamicInterface && !selectedSource) return;
                setSaving(true);
                setSaveError(null);
                try {
                  await onCreateActionTypeDraft(
                    actionTypeExecutionBindingRevisionPayload(
                      actionType,
                      selectedSource,
                      operation?.multiRecord ? undefined : revisionParameterId || undefined,
                      operation?.multiRecord ? revisionParameterIdsByObjectParameterId : undefined
                    )
                  );
                  setOpen(false);
                } catch (error) {
                  setSaveError(error instanceof Error
                    ? error.message
                    : i18n.t("actionDetail.executionSource.failed"));
                } finally {
                  setSaving(false);
                }
              }}
            />
          </div>
        </div>
      </LocalizedDialog>
    </>
  );
}
