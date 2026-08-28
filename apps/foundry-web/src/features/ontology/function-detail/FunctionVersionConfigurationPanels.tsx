import { Button, HTMLSelect, InputGroup } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type {
  LogicFunctionDefinition,
  LogicFunctionRuntimeConfigurationUpdateRequest,
  LogicFunctionSnapshotMode,
  LogicFunctionVersionRecord
} from "../../../shared/types";

export type FunctionRuntimeConfigurationForm = {
  timeoutMs: string;
  memoryMb: string;
  snapshotMode: "" | LogicFunctionSnapshotMode;
};

export function FunctionConfigurationTab({
  definition,
  error,
  form,
  saving,
  onSave,
  onUpdate
}: {
  definition: LogicFunctionDefinition;
  error: string | null;
  form: FunctionRuntimeConfigurationForm;
  saving: boolean;
  onSave: () => void;
  onUpdate: (field: keyof FunctionRuntimeConfigurationForm, value: string) => void;
}) {
  const i18n = useI18n();
  const configurable = new Set(functionRuntimeDescriptor(definition).configurableResources);
  const canSave = Boolean(
    (configurable.has("timeout") && form.timeoutMs.trim())
    || (configurable.has("memory") && form.memoryMb.trim())
    || (configurable.has("snapshot") && form.snapshotMode)
  );

  return (
    <div className="detail-body ontology-function-configuration-body">
      <section className="object-resource-card ontology-function-runtime-card">
        <header>
          <h4>{i18n.t("ontology.functionRuntimeConfiguration")}</h4>
        </header>
        <div className="ontology-function-runtime-settings">
          {configurable.has("timeout") ? (
            <div className="ontology-function-runtime-setting">
              <div>
                <label htmlFor="function-runtime-timeout">
                  {i18n.t("ontology.functionTimeoutSeconds")}
                </label>
                <p>{i18n.t("ontology.functionTimeoutDescription")}</p>
              </div>
              <div className="ontology-function-runtime-control">
                <InputGroup
                  disabled={saving}
                  id="function-runtime-timeout"
                  inputMode="decimal"
                  min={1}
                  value={millisecondsToSeconds(form.timeoutMs)}
                  onChange={(event) => onUpdate(
                    "timeoutMs",
                    secondsToMilliseconds(event.currentTarget.value)
                  )}
                />
                <span>{i18n.t("ontology.functionSeconds")}</span>
              </div>
            </div>
          ) : null}
          {configurable.has("memory") ? (
            <div className="ontology-function-runtime-setting">
              <div>
                <label htmlFor="function-runtime-memory">
                  {i18n.t("ontology.functionMemoryMb")}
                </label>
                <p>{i18n.t("ontology.functionMemoryDescription")}</p>
              </div>
              <div className="ontology-function-runtime-control">
                <InputGroup
                  disabled={saving}
                  id="function-runtime-memory"
                  inputMode="numeric"
                  min={512}
                  max={5120}
                  value={form.memoryMb}
                  onChange={(event) => onUpdate("memoryMb", event.currentTarget.value)}
                />
                <span>MiB</span>
              </div>
            </div>
          ) : null}
          {configurable.has("snapshot") ? (
            <div className="ontology-function-runtime-setting">
              <div>
                <label htmlFor="function-runtime-snapshot">
                  {i18n.t("ontology.functionConsistentSnapshot")}
                </label>
                <p>{i18n.t("ontology.functionSnapshotDescription")}</p>
              </div>
              <div className="ontology-function-runtime-control">
                <HTMLSelect
                  disabled={saving}
                  fill
                  id="function-runtime-snapshot"
                  value={form.snapshotMode}
                  onChange={(event) => onUpdate("snapshotMode", event.currentTarget.value)}
                >
                  <option value="">{i18n.t("ontology.functionConfigurationDefault")}</option>
                  <option value="default">{i18n.t("ontology.functionSnapshotDefault")}</option>
                  <option value="disabled">{i18n.t("ontology.functionSnapshotDisabled")}</option>
                  <option value="enabled">{i18n.t("ontology.functionSnapshotEnabled")}</option>
                </HTMLSelect>
              </div>
            </div>
          ) : null}
        </div>
        {error ? <div className="ontology-function-mcp-error" role="alert">{error}</div> : null}
        <footer className="ontology-function-runtime-footer">
          <span>{i18n.t("ontology.functionConfigurationPerVersion")}</span>
          <Button
            disabled={saving || !canSave}
            intent="primary"
            loading={saving}
            text={i18n.t("common.save")}
            onClick={onSave}
          />
        </footer>
      </section>
    </div>
  );
}

export function functionRuntimeConfigurationForm(
  definition: LogicFunctionDefinition
): FunctionRuntimeConfigurationForm {
  const configuration = definition.runtimeConfiguration;
  return {
    timeoutMs: configuration?.timeoutMs === undefined ? "" : String(configuration.timeoutMs),
    memoryMb: configuration?.memoryMb === undefined ? "" : String(configuration.memoryMb),
    snapshotMode: configuration?.snapshotMode ?? ""
  };
}

export function functionRuntimeConfigurationPayload(
  form: FunctionRuntimeConfigurationForm,
  definition: LogicFunctionDefinition
): LogicFunctionRuntimeConfigurationUpdateRequest {
  const configurable = new Set(functionRuntimeDescriptor(definition).configurableResources);
  return {
    ...(configurable.has("timeout") ? optionalIntegerPayload("timeoutMs", form.timeoutMs) : {}),
    ...(configurable.has("memory") ? optionalIntegerPayload("memoryMb", form.memoryMb) : {}),
    ...(configurable.has("snapshot") && form.snapshotMode ? { snapshotMode: form.snapshotMode } : {})
  };
}

export function functionRuntimeDescriptor(definition: LogicFunctionDefinition) {
  return definition.runtime ?? {
    kind: "aip_logic" as const,
    deployment: "in_process" as const,
    language: "aip_logic" as const,
    supportsConfiguration: true,
    configurableResources: ["timeout"] as Array<"timeout" | "memory" | "snapshot">,
    isolated: false
  };
}

export function versionDefinition(
  current: LogicFunctionDefinition,
  versions: LogicFunctionVersionRecord[],
  version: string
): LogicFunctionDefinition {
  return versions.find((record) => record.version === version)?.definition ?? current;
}

function optionalIntegerPayload(
  field: "timeoutMs" | "memoryMb",
  value: string
): Partial<LogicFunctionRuntimeConfigurationUpdateRequest> {
  const trimmed = value.trim();
  if (!trimmed) return {};
  return { [field]: Number(trimmed) };
}

function millisecondsToSeconds(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const milliseconds = Number(trimmed);
  return Number.isFinite(milliseconds) ? String(milliseconds / 1000) : value;
}

function secondsToMilliseconds(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const seconds = Number(trimmed);
  return Number.isFinite(seconds) ? String(Math.round(seconds * 1000)) : value;
}
