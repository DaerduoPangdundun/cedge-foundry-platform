import {
  Button,
  Callout,
  Drawer,
  FormGroup,
  HTMLSelect,
  Icon,
  Spinner,
  Tag,
} from "@blueprintjs/core";
import type { MachineryProcessObject } from "#shared/machinery";
import type { PlatformSavedObjectSetRecord } from "#shared/objects";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { MACHINERY_ELEMENT_ICONS } from "./machineryIconography";
import { MachineryDrawerHeader } from "./MachineryDrawerHeader";

function compactObjectSetId(objectSetId: string) {
  const separator = objectSetId.lastIndexOf(":");
  const resourceKey = separator >= 0 ? objectSetId.slice(separator + 1) : objectSetId;
  if (resourceKey.length <= 16) return resourceKey;
  return `${resourceKey.slice(0, 9)}…${resourceKey.slice(-5)}`;
}

/**
 * Standalone Machinery follows the platform contract used by Analyze and
 * Monitor: a process definition is reusable, while its root ObjectSets are
 * explicit runtime inputs. The drawer keeps that binding visible and
 * auditable instead of silently choosing a client-side population.
 */
export function MachineryRootInputDrawer({
  error,
  isOpen,
  loading,
  objectSets,
  processObjects,
  value,
  onApply,
  onClose,
}: {
  error?: string | null;
  isOpen: boolean;
  loading?: boolean;
  objectSets: readonly PlatformSavedObjectSetRecord[];
  processObjects: readonly MachineryProcessObject[];
  value: Readonly<Record<string, string>>;
  onApply: (value: Record<string, string>) => void;
  onClose: () => void;
}) {
  const i18n = useI18n();
  const [draft, setDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    if (isOpen) setDraft({ ...value });
  }, [isOpen, value]);

  const orderedObjectSets = useMemo(
    () => [...objectSets].sort((left, right) => (
      left.name.localeCompare(right.name) || left.objectSetId.localeCompare(right.objectSetId)
    )),
    [objectSets],
  );
  const missingProcessObjects = processObjects.filter(
    (processObject) => !draft[processObject.id]?.trim(),
  );
  const canApply = processObjects.length > 0 && missingProcessObjects.length === 0;

  function update(processObjectId: string, objectSetId: string) {
    setDraft((current) => ({ ...current, [processObjectId]: objectSetId }));
  }

  return (
    <Drawer
      className="machinery-root-input-drawer"
      hasBackdrop={false}
      isCloseButtonShown={false}
      isOpen={isOpen}
      onClose={onClose}
      position="right"
      size={440}
    >
      <MachineryDrawerHeader
        closeLabel={i18n.t("common.close")}
        icon="filter-list"
        onClose={onClose}
        title={i18n.t("machinery.rootInputs.title")}
      />
      <div className="machinery-root-input-drawer-body">
        <div className="machinery-root-input-intro">
          <span aria-hidden="true" className="machinery-root-input-intro-icon">
            <Icon icon="info-sign" size={16} />
          </span>
          <div>
            <strong>{i18n.t("machinery.rootInputs.heading")}</strong>
            <span>{i18n.t("machinery.rootInputs.help")}</span>
          </div>
        </div>

        {error ? <Callout intent="danger">{error}</Callout> : null}
        {loading ? (
          <div className="machinery-root-input-loading" role="status">
            <Spinner size={22} />
            <span>{i18n.t("machinery.rootInputs.loading")}</span>
          </div>
        ) : null}
        {!loading && !processObjects.length ? (
          <Callout intent="warning">{i18n.t("machinery.rootInputs.noRoots")}</Callout>
        ) : null}
        {!loading && processObjects.length && !orderedObjectSets.length ? (
          <Callout intent="warning">{i18n.t("machinery.rootInputs.noObjectSets")}</Callout>
        ) : null}

        <div className="machinery-root-input-list">
          {processObjects.map((processObject) => {
            const candidates = orderedObjectSets.filter((objectSet) => (
              !processObject.objectTypeId || objectSet.objectTypeId === processObject.objectTypeId
            ));
            const candidateNameCounts = candidates.reduce<Map<string, number>>((counts, objectSet) => {
              counts.set(objectSet.name, (counts.get(objectSet.name) ?? 0) + 1);
              return counts;
            }, new Map());
            return (
              <section className="machinery-root-input-card" key={processObject.id}>
                <div className="machinery-root-input-card-heading">
                  <div className="machinery-root-input-card-identity">
                    <span aria-hidden="true" className="machinery-root-input-card-icon">
                      <Icon icon={MACHINERY_ELEMENT_ICONS.rootProcess} size={14} />
                    </span>
                    <div>
                      <strong>{processObject.label}</strong>
                      <code>{processObject.objectTypeId || i18n.t("machinery.rootInputs.unconfiguredType")}</code>
                    </div>
                  </div>
                  <Tag intent={draft[processObject.id] ? "success" : "warning"} minimal>
                    {draft[processObject.id]
                      ? i18n.t("machinery.rootInputs.bound")
                      : i18n.t("machinery.rootInputs.required")}
                  </Tag>
                </div>
                <FormGroup label={i18n.t("machinery.rootInputs.objectSet")}>
                  <HTMLSelect
                    aria-label={`${i18n.t("machinery.rootInputs.objectSet")} ${processObject.label}`}
                    disabled={loading || !candidates.length}
                    fill
                    onChange={(event) => update(processObject.id, event.currentTarget.value)}
                    value={draft[processObject.id] ?? ""}
                  >
                    <option value="">{i18n.t("machinery.rootInputs.selectObjectSet")}</option>
                    {candidates.map((objectSet) => (
                      <option key={objectSet.objectSetId} value={objectSet.objectSetId}>
                        {objectSet.name} ({objectSet.total.toLocaleString()})
                        {(candidateNameCounts.get(objectSet.name) ?? 0) > 1
                          ? ` · ${compactObjectSetId(objectSet.objectSetId)}`
                          : ""}
                      </option>
                    ))}
                  </HTMLSelect>
                </FormGroup>
                {!candidates.length && processObject.objectTypeId ? (
                  <small>{i18n.t("machinery.rootInputs.noCompatibleObjectSets")}</small>
                ) : null}
              </section>
            );
          })}
        </div>

      </div>
      <div className="machinery-root-input-actions">
        {missingProcessObjects.length && !loading ? (
          <small className="machinery-root-input-requirement">
            {i18n.t("machinery.rootInputs.requireAll")}
          </small>
        ) : null}
        <div className="machinery-root-input-drawer-footer">
          <Button onClick={onClose}>{i18n.t("machinery.rootInputs.cancel")}</Button>
          <Button
            disabled={!canApply || loading}
            intent="primary"
            onClick={() => {
              const next = Object.fromEntries(
                processObjects.map((processObject) => [processObject.id, draft[processObject.id]!.trim()]),
              );
              onApply(next);
              onClose();
            }}
          >
            {i18n.t("machinery.rootInputs.apply")}
          </Button>
        </div>
      </div>
    </Drawer>
  );
}
