import {
  Button,
  Callout,
  Dialog,
  Icon,
  Menu,
  MenuItem,
  Popover
} from "@blueprintjs/core";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import type {
  ActionType,
  OntologyInterface,
  OntologyRegistryResponse,
  ProjectResourceBinding
} from "../../../shared/types";
import type { OntologyAuxiliaryResourceDraft } from "../../../shared/ontology-auxiliary-resource-model";
import type {
  OntologyInterfaceActionTypeConstraint,
  OntologyInterfaceLinkTypeConstraint,
  OntologyInterfacePropertyRequirement
} from "#shared/ontology";
import { useI18n } from "../../../i18n/context";
import {
  interfaceContract,
  interfaceDraft,
  interfaceObjectTypes
} from "./OntologyInterfaceModel";
import {
  InterfaceActionConstraintDialog,
  InterfaceLinkConstraintDialog
} from "./OntologyInterfaceConstraintDialogs";
import {
  InterfaceActions,
  InterfaceImplementations,
  InterfaceLinks,
  InterfaceOverview
} from "./OntologyInterfaceDetailSections";
import {
  InterfaceHistoryPanel,
  InterfacePermissionsPanel
} from "./OntologyInterfaceGovernancePanels";
import { InterfaceExtensionsPanel } from "./OntologyInterfaceExtensionsPanel";
import {
  InterfaceMetadataPanel,
  type InterfaceMetadataDraft
} from "./OntologyInterfaceMetadataPanel";
import { InterfacePropertiesPanel } from "./OntologyInterfacePropertiesPanel";
import { InterfaceIcon, displayText } from "./OntologyInterfaceUi";
import type { InterfaceCopy } from "./ontologyInterfaceCopy";
import type { InterfaceSection } from "./OntologyInterfacesWorkspace";

export function InterfaceDetail({
  actionTypes,
  copy,
  ontologyInterface,
  projectBinding,
  registry,
  saving,
  section,
  onBack,
  onImplement,
  onSelectObjectType,
  onSaveDraft,
  onSectionChange
}: {
  actionTypes: ActionType[];
  copy: InterfaceCopy;
  ontologyInterface: OntologyInterface;
  projectBinding?: ProjectResourceBinding;
  registry: OntologyRegistryResponse;
  saving: boolean;
  section: InterfaceSection;
  onBack: () => void;
  onImplement: () => void;
  onSelectObjectType: (objectType: OntologyRegistryResponse["objectTypes"][number]) => void;
  onSaveDraft: (draft: OntologyAuxiliaryResourceDraft) => Promise<void>;
  onSectionChange: (section: InterfaceSection) => void;
}) {
  const i18n = useI18n();
  const [linkEditorOpen, setLinkEditorOpen] = useState(false);
  const [actionEditorOpen, setActionEditorOpen] = useState(false);
  const [metadataEditorOpen, setMetadataEditorOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<OntologyInterfaceLinkTypeConstraint | null>(null);
  const [editingAction, setEditingAction] = useState<OntologyInterfaceActionTypeConstraint | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ kind: "link" | "action"; id: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const contract = useMemo(
    () => interfaceContract(ontologyInterface, registry.interfaces ?? []),
    [ontologyInterface, registry.interfaces]
  );
  const implementations = interfaceObjectTypes(ontologyInterface, registry);
  const detailTabs = [
    ["overview", "desktop", copy.overview],
    ["properties", "properties", copy.properties],
    ["extensions", "diagram-tree", copy.extensions],
    ["links", "link", copy.linkConstraints],
    ["actions", "endorsed", copy.actionConstraints],
    ["permissions", "lock", copy.permissions],
    ["history", "history", copy.history]
  ] as Array<[InterfaceSection, string, string]>;
  const navigationTarget = typeof document === "undefined"
    ? null
    : document.querySelector<HTMLElement>("[data-ontology-detail-navigation-slot]");
  const detailNavigation = (
    <div className="ontology-interface-detail-navigation">
      <nav className="manager-quick-nav object-context-nav" aria-label={copy.interfaceConfiguration}>
        <Button className="manager-quick-link" minimal onClick={onBack}>
          <Icon icon="arrow-left" />
          <span>{copy.interfaces}</span>
        </Button>
        <div className="object-context-card ontology-interface-context-card">
          <InterfaceIcon icon={ontologyInterface.icon} />
          <span>
            <strong>{displayText(ontologyInterface.label, i18n.locale) || ontologyInterface.id}</strong>
            <small>{copy.interfaceType}</small>
          </span>
        </div>
      </nav>
      <nav className="section-nav object-detail-section-nav" aria-label={copy.interfaceConfiguration}>
        {detailTabs.map(([id, icon, label]) => (
          <Button
            aria-label={label}
            active={section === id}
            className={section === id ? "nav-item active" : "nav-item"}
            key={id}
            minimal
            onClick={() => onSectionChange(id)}
            title={label}
          >
            <Icon icon={icon as never} />
            <span><strong>{label}</strong></span>
          </Button>
        ))}
      </nav>
    </div>
  );
  const persistDraft = (draft: OntologyAuxiliaryResourceDraft): Promise<void> => {
    setSaveError(null);
    return onSaveDraft(draft).catch((error: unknown) => {
      setSaveError(error instanceof Error ? error.message : String(error));
      throw error;
    });
  };
  const saveDefinition = (patch: {
    apiName?: string;
    description?: string;
    icon?: string;
    label?: string;
    searchable?: boolean;
    status?: InterfaceMetadataDraft["status"];
    visibility?: "public" | "project" | "private";
    propertyRequirements?: OntologyInterfacePropertyRequirement[];
    linkTypeConstraints?: OntologyInterfaceLinkTypeConstraint[];
    actionTypeConstraints?: OntologyInterfaceActionTypeConstraint[];
    extendsInterfaceIds?: string[];
  }) => persistDraft(interfaceDraft({
    id: ontologyInterface.id,
    apiName: patch.apiName ?? (ontologyInterface.apiName || ontologyInterface.id),
    icon: patch.icon ?? (ontologyInterface.icon || "widget"),
    label: patch.label ?? (displayText(ontologyInterface.label, i18n.locale) || ontologyInterface.id),
    description: patch.description ?? displayText(ontologyInterface.description, i18n.locale),
    propertyRequirements: patch.propertyRequirements ?? ontologyInterface.propertyRequirements ?? [],
    linkTypeConstraints: patch.linkTypeConstraints ?? ontologyInterface.linkTypeConstraints ?? [],
    actionTypeConstraints: patch.actionTypeConstraints ?? ontologyInterface.actionTypeConstraints ?? [],
    extendsInterfaceIds: patch.extendsInterfaceIds ?? ontologyInterface.extendsInterfaceIds ?? [],
    developmentStatus: patch.status ?? ontologyInterface.developmentStatus ?? "experimental",
    searchable: patch.searchable ?? ontologyInterface.searchable ?? true,
    visibility: patch.visibility ?? ontologyInterface.visibility ?? "project"
  }, projectBinding, ontologyInterface));

  return (
    <>
      {navigationTarget ? createPortal(detailNavigation, navigationTarget) : null}
      <div className="ontology-interface-detail">
        <div className="ontology-interface-detail__main">
          <header className="ontology-interface-detail__header">
            <InterfaceIcon icon={ontologyInterface.icon} />
            <div className="ontology-interface-detail__identity">
              <h1>{displayText(ontologyInterface.label, i18n.locale) || ontologyInterface.id}</h1>
              <span>{copy.interfaceType}</span>
            </div>
            <div className="ontology-interface-detail__actions">
              <Popover
                content={(
                  <Menu>
                    <MenuItem disabled={saving} icon="edit" text={copy.editInterface} onClick={() => setMetadataEditorOpen(true)} />
                    <MenuItem disabled={saving} icon="plus" text={copy.newImplementation} onClick={onImplement} />
                  </Menu>
                )}
                placement="bottom-end"
              >
                <Button disabled={saving} rightIcon="caret-down" text={copy.actions} />
              </Popover>
            </div>
          </header>
          {saveError ? <Callout intent="danger" icon="error">{saveError}</Callout> : null}
          <main className="ontology-interface-detail__content">
            {section === "overview" ? (
              <div className={`ontology-interface-metadata-workspace${metadataEditorOpen ? " has-editor" : ""}`}>
                <InterfaceOverview
                  contract={contract}
                  copy={copy}
                  implementations={implementations}
                  ontologyInterface={ontologyInterface}
                  saving={saving}
                  onEditMetadata={() => setMetadataEditorOpen(true)}
                  onEditProperties={() => onSectionChange("properties")}
                  onImplement={onImplement}
                  onSelectObjectType={onSelectObjectType}
                />
                {metadataEditorOpen ? (
                  <InterfaceMetadataPanel
                    copy={copy}
                    implementationCount={implementations.length}
                    interfaces={registry.interfaces ?? []}
                    ontologyInterface={ontologyInterface}
                    saving={saving}
                    onCancel={() => setMetadataEditorOpen(false)}
                    onSave={async (draft: InterfaceMetadataDraft) => {
                      try {
                        await saveDefinition(draft);
                        setMetadataEditorOpen(false);
                      } catch {
                        // The error is rendered in the detail header.
                      }
                    }}
                  />
                ) : null}
              </div>
            ) : null}
            {section === "properties" ? (
              <InterfacePropertiesPanel
                contract={contract}
                copy={copy}
                ontologyInterface={ontologyInterface}
                registry={registry}
                saving={saving}
                onSave={async (propertyRequirements) => {
                  try {
                    await saveDefinition({ propertyRequirements });
                  } catch {
                    // The error is rendered in the detail header.
                  }
                }}
              />
            ) : null}
            {section === "links" ? (
              <InterfaceLinks
                  copy={copy}
                  constraints={contract.linkTypeConstraints}
                  saving={saving}
                onCreate={() => {
                  setEditingLink(null);
                  setLinkEditorOpen(true);
                }}
                onDelete={(id) => setPendingDelete({ kind: "link", id })}
                onEdit={(constraint) => {
                  setEditingLink(constraint);
                  setLinkEditorOpen(true);
                }}
              />
            ) : null}
            {section === "actions" ? (
              <InterfaceActions
                actionTypes={actionTypes}
                copy={copy}
                constraints={contract.actionTypeConstraints}
                saving={saving}
                onCreate={() => {
                  setEditingAction(null);
                  setActionEditorOpen(true);
                }}
                onDelete={(id) => setPendingDelete({ kind: "action", id })}
                onEdit={(constraint) => {
                  setEditingAction(constraint);
                  setActionEditorOpen(true);
                }}
              />
            ) : null}
            {section === "implementations" ? (
              <InterfaceImplementations
                contract={contract}
                copy={copy}
                implementations={implementations}
                ontologyInterface={ontologyInterface}
                projectBinding={projectBinding}
                saving={saving}
                onImplement={onImplement}
                onSelectObjectType={onSelectObjectType}
                onSaveDraft={persistDraft}
              />
            ) : null}
            {section === "permissions" ? (
              <InterfacePermissionsPanel
                copy={copy}
                interfaceId={ontologyInterface.id}
                projectBinding={projectBinding}
              />
            ) : null}
            {section === "history" ? (
              <InterfaceHistoryPanel
                copy={copy}
                interfaceId={ontologyInterface.id}
                projectBinding={projectBinding}
              />
            ) : null}
            {section === "extensions" ? (
              <InterfaceExtensionsPanel
                copy={copy}
                ontologyInterface={ontologyInterface}
                registry={registry}
                saving={saving}
                onSave={async (extendsInterfaceIds) => {
                  try {
                    await saveDefinition({ extendsInterfaceIds });
                  } catch {
                    // The error is rendered in the detail header.
                  }
                }}
              />
            ) : null}
          </main>
        </div>
      </div>
      <InterfaceLinkConstraintDialog
        copy={copy}
        constraint={editingLink}
        existingConstraintIds={(ontologyInterface.linkTypeConstraints ?? []).map((item) => item.id)}
        open={linkEditorOpen}
        registry={registry}
        saving={saving}
        onClose={() => {
          if (!saving) setLinkEditorOpen(false);
        }}
        onSave={async (constraint) => {
          try {
            await saveDefinition({
              linkTypeConstraints: [
                ...(ontologyInterface.linkTypeConstraints ?? []).filter((item) => item.id !== constraint.id),
                constraint
              ]
            });
            setLinkEditorOpen(false);
          } catch {
            // The error is rendered in the detail header.
          }
        }}
      />
      <InterfaceActionConstraintDialog
        copy={copy}
        constraint={editingAction}
        existingConstraintIds={(ontologyInterface.actionTypeConstraints ?? []).map((item) => item.id)}
        open={actionEditorOpen}
        saving={saving}
        onClose={() => {
          if (!saving) setActionEditorOpen(false);
        }}
        onSave={async (constraint) => {
          try {
            await saveDefinition({
              actionTypeConstraints: [
                ...(ontologyInterface.actionTypeConstraints ?? []).filter((item) => item.id !== constraint.id),
                constraint
              ]
            });
            setActionEditorOpen(false);
          } catch {
            // The error is rendered in the detail header.
          }
        }}
      />
      <LocalizedDialog
        isOpen={Boolean(pendingDelete)}
        title={copy.removeConstraint}
        onClose={() => {
          if (!saving) setPendingDelete(null);
        }}
      >
        <div className="bp6-dialog-body">
          <Callout intent="warning" icon="warning-sign">{copy.removeConstraintWarning}</Callout>
        </div>
        <div className="bp6-dialog-footer">
          <div className="bp6-dialog-footer-actions">
            <Button disabled={saving} text={copy.cancel} onClick={() => setPendingDelete(null)} />
            <Button
              intent="danger"
              disabled={saving}
              loading={saving}
              text={copy.remove}
              onClick={() => {
                if (!pendingDelete) return;
                const operation = pendingDelete.kind === "link"
                  ? saveDefinition({
                    linkTypeConstraints: (ontologyInterface.linkTypeConstraints ?? [])
                      .filter((item) => item.id !== pendingDelete.id)
                  })
                  : saveDefinition({
                    actionTypeConstraints: (ontologyInterface.actionTypeConstraints ?? [])
                      .filter((item) => item.id !== pendingDelete.id)
                  });
                void operation.then(() => setPendingDelete(null)).catch(() => undefined);
              }}
            />
          </div>
        </div>
      </LocalizedDialog>
    </>
  );
}
