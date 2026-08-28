import { Button, Checkbox, HTMLSelect, InputGroup, Tag } from "@blueprintjs/core";
import type {
  MarketplaceInputPreset,
  MarketplaceProductInput
} from "../../../shared/types";
import { useI18n } from "../../../i18n/context";

interface MarketplaceInputPresetEditorProps {
  inputs: MarketplaceProductInput[];
  onChange(input: MarketplaceProductInput): void;
}

export function MarketplaceInputPresetEditor({
  inputs,
  onChange
}: MarketplaceInputPresetEditorProps) {
  const i18n = useI18n();
  if (!inputs.length) return null;

  return (
    <section className="marketplace-input-preset-editor">
      <header>
        <div>
          <h3>{i18n.t("marketplace.builder.inputPresetsTitle")}</h3>
          <p>{i18n.t("marketplace.builder.inputPresetsDescription")}</p>
        </div>
        <Tag minimal>{inputs.length}</Tag>
      </header>
      <div className="marketplace-input-preset-editor__list">
        {inputs.map((input) => {
          const policy = input.presetPolicy;
          return (
            <article key={input.id}>
              <div className="marketplace-input-preset-editor__heading">
                <div>
                  <strong>{input.label}</strong>
                  <small>{input.id} · {input.type}</small>
                </div>
                <HTMLSelect
                  aria-label={i18n.t("marketplace.builder.inputPresetMethodFor", {
                    name: input.label
                  })}
                  onChange={(event) => {
                    const method = event.currentTarget.value;
                    if (method === "none") {
                      onChange({ ...input, presetPolicy: undefined });
                      return;
                    }
                    const sourceValue = input.defaultValue ?? "";
                    onChange({
                      ...input,
                      presetPolicy: {
                        method: method as "source" | "overrides",
                        allowCustomValues: true,
                        presets: method === "source"
                          ? [{ id: "source", label: input.label, value: sourceValue }]
                          : [{ id: "preset-1", label: "Preset 1", value: "" }],
                        ...(method === "source" && sourceValue
                          ? { defaultPresetId: "source" }
                          : {})
                      }
                    });
                  }}
                  value={policy?.method ?? "none"}
                >
                  <option value="none">{i18n.t("marketplace.builder.inputPresetNone")}</option>
                  <option value="source">{i18n.t("marketplace.builder.inputPresetSource")}</option>
                  <option value="overrides">{i18n.t("marketplace.builder.inputPresetOverrides")}</option>
                </HTMLSelect>
              </div>
              {policy ? (
                <>
                  <div className="marketplace-input-preset-editor__presets">
                    {policy.presets.map((preset, index) => (
                      <div className="marketplace-input-preset-editor__preset" key={preset.id}>
                        <InputGroup
                          aria-label={i18n.t("marketplace.builder.inputPresetId")}
                          onChange={(event) => updatePreset(
                            input,
                            index,
                            { ...preset, id: event.currentTarget.value },
                            onChange
                          )}
                          placeholder={i18n.t("marketplace.builder.inputPresetId")}
                          value={preset.id}
                        />
                        <InputGroup
                          aria-label={i18n.t("marketplace.builder.inputPresetLabel")}
                          onChange={(event) => updatePreset(
                            input,
                            index,
                            { ...preset, label: event.currentTarget.value },
                            onChange
                          )}
                          placeholder={i18n.t("marketplace.builder.inputPresetLabel")}
                          value={preset.label}
                        />
                        <InputGroup
                          aria-label={i18n.t("marketplace.builder.inputPresetValue")}
                          onChange={(event) => updatePreset(
                            input,
                            index,
                            { ...preset, value: event.currentTarget.value },
                            onChange
                          )}
                          placeholder={i18n.t("marketplace.builder.inputPresetValue")}
                          value={preset.value}
                        />
                        <Button
                          aria-label={i18n.t("marketplace.builder.removeInputPreset")}
                          disabled={policy.presets.length === 1}
                          icon="trash"
                          minimal
                          onClick={() => onChange({
                            ...input,
                            presetPolicy: {
                              ...policy,
                              presets: policy.presets.filter((_, presetIndex) => presetIndex !== index),
                              ...(policy.defaultPresetId === preset.id
                                ? { defaultPresetId: undefined }
                                : {})
                            }
                          })}
                          type="button"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="marketplace-input-preset-editor__controls">
                    <Button
                      disabled={policy.method === "source"}
                      icon="add"
                      onClick={() => onChange({
                        ...input,
                        presetPolicy: {
                          ...policy,
                          presets: [
                            ...policy.presets,
                            nextPreset(policy.presets)
                          ]
                        }
                      })}
                      text={i18n.t("marketplace.builder.addInputPreset")}
                      type="button"
                    />
                    <label>
                      <span>{i18n.t("marketplace.builder.inputPresetDefault")}</span>
                      <HTMLSelect
                        onChange={(event) => onChange({
                          ...input,
                          presetPolicy: {
                            ...policy,
                            defaultPresetId: event.currentTarget.value || undefined
                          }
                        })}
                        value={policy.defaultPresetId ?? ""}
                      >
                        <option value="">{i18n.t("marketplace.builder.inputPresetNoDefault")}</option>
                        {policy.presets.map((preset) => (
                          <option key={preset.id} value={preset.id}>{preset.label || preset.id}</option>
                        ))}
                      </HTMLSelect>
                    </label>
                    <Checkbox
                      checked={policy.allowCustomValues}
                      label={i18n.t("marketplace.builder.inputPresetAllowCustom")}
                      onChange={(event) => onChange({
                        ...input,
                        presetPolicy: {
                          ...policy,
                          allowCustomValues: event.currentTarget.checked
                        }
                      })}
                    />
                  </div>
                </>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function updatePreset(
  input: MarketplaceProductInput,
  index: number,
  preset: MarketplaceInputPreset,
  onChange: (input: MarketplaceProductInput) => void
) {
  const policy = input.presetPolicy;
  if (!policy) return;
  const previousId = policy.presets[index]?.id;
  const presets = policy.presets.map((candidate, presetIndex) =>
    presetIndex === index ? preset : candidate
  );
  onChange({
    ...input,
    presetPolicy: {
      ...policy,
      presets,
      ...(policy.defaultPresetId === previousId
        ? { defaultPresetId: preset.id }
        : {})
    }
  });
}

function nextPreset(presets: MarketplaceInputPreset[]): MarketplaceInputPreset {
  const ids = new Set(presets.map((preset) => preset.id));
  let index = presets.length + 1;
  while (ids.has(`preset-${index}`)) index += 1;
  return { id: `preset-${index}`, label: `Preset ${index}`, value: "" };
}
