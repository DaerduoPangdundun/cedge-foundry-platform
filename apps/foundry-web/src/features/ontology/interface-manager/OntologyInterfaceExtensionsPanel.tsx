import {
  Button,
  Callout,
  Dialog,
  Icon,
  InputGroup,
  Popover,
  Tag
} from "@blueprintjs/core";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import type { OntologyInterface, OntologyRegistryResponse } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import {
  interfaceCanExtend,
  interfaceContract
} from "./OntologyInterfaceModel";
import { InterfaceIcon, displayText } from "./OntologyInterfaceUi";
import type { InterfaceCopy } from "./ontologyInterfaceCopy";

export function InterfaceExtensionsPanel({
  canEdit,
  copy,
  ontologyInterface,
  registry,
  saving,
  onSave
}: {
  canEdit: boolean;
  copy: InterfaceCopy;
  ontologyInterface: OntologyInterface;
  registry: OntologyRegistryResponse;
  saving: boolean;
  onSave: (extendsInterfaceIds: string[]) => Promise<void>;
}) {
  const i18n = useI18n();
  const zh = i18n.locale === "zh-CN";
  const [query, setQuery] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const interfaces = registry.interfaces ?? [];
  const extensionIds = ontologyInterface.extendsInterfaceIds ?? [];
  const extensions = extensionIds
    .map((id) => interfaces.find((item) => item.id === id))
    .filter((item): item is OntologyInterface => Boolean(item));
  const candidates = interfaces.filter((item) => (
    !extensionIds.includes(item.id)
    && interfaceCanExtend(item.id, ontologyInterface, interfaces)
    && [
      item.id,
      item.apiName,
      displayText(item.label, i18n.locale),
      displayText(item.description, i18n.locale)
    ].filter(Boolean).join(" ").toLowerCase().includes(query.trim().toLowerCase())
  ));
  const preview = candidates.find((candidate) => candidate.id === previewId) ?? candidates[0] ?? null;
  const confirming = interfaces.find((candidate) => candidate.id === confirmId) ?? null;
  const inheritedContract = useMemo(
    () => confirming ? interfaceContract(confirming, interfaces) : null,
    [confirming, interfaces]
  );

  const picker = (
    <div className="ontology-interface-extension-picker">
      <InputGroup
        autoFocus
        leftIcon="search"
        placeholder={zh ? "搜索…" : "Search…"}
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
      <div className="ontology-interface-extension-picker__body">
        <div className="ontology-interface-extension-picker__list">
          {candidates.map((candidate) => (
            <Button
              className={preview?.id === candidate.id ? "is-active" : ""}
              key={candidate.id}
              minimal
              onClick={() => {
                setConfirmId(candidate.id);
                setPickerOpen(false);
              }}
              onFocus={() => setPreviewId(candidate.id)}
              onMouseEnter={() => setPreviewId(candidate.id)}
            >
              <InterfaceIcon icon={candidate.icon} />
              <span>{displayText(candidate.label, i18n.locale) || candidate.id}</span>
            </Button>
          ))}
          {!candidates.length ? <p>{zh ? "没有可添加的接口" : "No interfaces available"}</p> : null}
        </div>
        <div className="ontology-interface-extension-picker__preview">
          {preview ? (
            <>
              <div><InterfaceIcon icon={preview.icon} /><strong>{displayText(preview.label, i18n.locale) || preview.id}</strong></div>
              <hr />
              <span>{zh ? "描述" : "Description"}</span>
              <p>{displayText(preview.description, i18n.locale) || copy.noDescription}</p>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );

  return (
    <>
      <section className="ontology-interface-extensions-panel">
        <header>
          <strong>{copy.extensions} <Tag minimal>{extensions.length}</Tag></strong>
          {canEdit ? <Popover
            content={picker}
            isOpen={pickerOpen && !confirming}
            placement="bottom-end"
            onInteraction={(nextOpen) => {
              if (confirming) return;
              setPickerOpen(nextOpen);
              if (nextOpen) {
                setQuery("");
                setPreviewId(null);
              }
            }}
          >
            <Button disabled={saving} icon="plus" minimal text={zh ? "添加扩展" : "Add extension"} />
          </Popover> : null}
        </header>
        {saveError ? <Callout intent="danger" icon="error">{saveError}</Callout> : null}
        {extensions.length ? (
          <div className="ontology-interface-extension-rows">
            {extensions.map((extension) => {
              const contract = interfaceContract(extension, interfaces);
              return (
                <div key={extension.id}>
                  <InterfaceIcon icon={extension.icon} />
                  <span>
                    <strong>{displayText(extension.label, i18n.locale) || extension.id}</strong>
                    <code>{extension.apiName || extension.id}</code>
                  </span>
                  <Tag minimal>{contract.propertyRequirements.length} {copy.properties}</Tag>
                  <Tag minimal>{contract.linkTypeConstraints.length} {copy.linkTypes}</Tag>
                  <Tag minimal>{contract.actionTypeConstraints.length} {copy.actions}</Tag>
                  {canEdit ? <Button
                    aria-label={zh ? "移除扩展" : "Remove extension"}
                    disabled={saving}
                    icon="more"
                    minimal
                    onClick={() => setRemoveId(extension.id)}
                  /> : null}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="ontology-interface-extensions-empty">
            <Icon icon="diagram-tree" />
            <h2>{zh ? "没有扩展" : "No extensions"}</h2>
            <p>{zh ? "此接口未扩展其他接口。" : "This interface does not extend another interface."}</p>
          </div>
        )}
      </section>

      <LocalizedDialog
        className="ontology-interface-extension-confirm"
        isOpen={canEdit && Boolean(confirming)}
        title={zh ? "扩展接口" : "Extend interface"}
        onClose={() => {
          if (!saving) setConfirmId(null);
        }}
      >
        <div className="bp6-dialog-body">
          <p>
            {zh ? "扩展 " : "Extending "}
            <strong>{confirming ? displayText(confirming.label, i18n.locale) || confirming.id : ""}</strong>
            {zh ? " 将从被扩展接口继承以下定义：" : " will add the following definitions by inheriting from the extended interface:"}
          </p>
          <InheritedContractSection
            count={inheritedContract?.propertyRequirements.length ?? 0}
            icon="citation"
            title={zh ? "继承的属性" : "Inherited properties"}
          >
            {inheritedContract?.propertyRequirements.map((property) => (
              <span key={property.propertyId}>
                <Icon icon="citation" />
                {displayText(property.label, i18n.locale) || property.propertyId}
              </span>
            ))}
          </InheritedContractSection>
          <InheritedContractSection
            count={inheritedContract?.linkTypeConstraints.length ?? 0}
            icon="link"
            title={zh ? "继承的关系类型约束" : "Inherited link type constraints"}
          >
            {inheritedContract?.linkTypeConstraints.map((constraint) => (
              <span key={constraint.id}><Icon icon="link" />{displayText(constraint.label, i18n.locale) || constraint.id}</span>
            ))}
          </InheritedContractSection>
          <InheritedContractSection
            count={inheritedContract?.actionTypeConstraints.length ?? 0}
            icon="endorsed"
            title={zh ? "继承的动作类型约束" : "Inherited action type constraints"}
          >
            {inheritedContract?.actionTypeConstraints.map((constraint) => (
              <span key={constraint.id}><Icon icon="endorsed" />{displayText(constraint.label, i18n.locale) || constraint.id}</span>
            ))}
          </InheritedContractSection>
        </div>
        <div className="bp6-dialog-footer">
          <div className="bp6-dialog-footer-actions">
            <Button disabled={saving} text={copy.cancel} onClick={() => setConfirmId(null)} />
            <Button
              disabled={saving}
              intent="primary"
              loading={saving}
              text={copy.confirm}
              onClick={() => {
                if (!confirming) return;
                setSaveError(null);
                void onSave([...extensionIds, confirming.id])
                  .then(() => setConfirmId(null))
                  .catch((error: unknown) => setSaveError(error instanceof Error ? error.message : String(error)));
              }}
            />
          </div>
        </div>
      </LocalizedDialog>

      <LocalizedDialog
        isOpen={canEdit && Boolean(removeId)}
        title={zh ? "移除接口扩展" : "Remove interface extension"}
        onClose={() => {
          if (!saving) setRemoveId(null);
        }}
      >
        <div className="bp6-dialog-body">
          <p>{zh
            ? "移除扩展会同时移除从该接口继承的属性、关系类型约束和动作类型约束。"
            : "Removing the extension also removes inherited properties, link type constraints, and action type constraints."}</p>
        </div>
        <div className="bp6-dialog-footer">
          <div className="bp6-dialog-footer-actions">
          <Button disabled={saving} text={copy.cancel} onClick={() => setRemoveId(null)} />
            <Button
              disabled={saving}
              intent="danger"
              loading={saving}
              text={copy.remove}
              onClick={() => {
                if (!removeId) return;
                setSaveError(null);
                void onSave(extensionIds.filter((id) => id !== removeId))
                  .then(() => setRemoveId(null))
                  .catch((error: unknown) => setSaveError(error instanceof Error ? error.message : String(error)));
              }}
            />
          </div>
        </div>
      </LocalizedDialog>
    </>
  );
}

function InheritedContractSection({
  children,
  count,
  icon,
  title
}: {
  children: ReactNode;
  count: number;
  icon: "citation" | "endorsed" | "link";
  title: string;
}) {
  return (
    <section>
      <header><strong>{title}</strong><Tag minimal>{count}</Tag></header>
      <div className="ontology-interface-inherited-list">
        {children}
        {!count ? <span><Icon icon={icon} />—</span> : null}
      </div>
    </section>
  );
}
