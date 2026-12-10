import { Button, Callout, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type {
  ActionType,
  FileExplorerRecord,
  ObjectType,
  OntologyInterface,
  OntologyRegistryResponse,
  ProjectResourceBinding
} from "../../../shared/types";
import type { OntologyAuxiliaryResourceDraft } from "../../../shared/ontology-auxiliary-resource-model";
import { useI18n } from "../../../i18n/context";
import { InterfaceDetail } from "./OntologyInterfaceDetail";
import { InterfaceWizard } from "./OntologyInterfaceCreateWizard";
import { InterfaceImplementationDialog } from "./OntologyInterfaceImplementationDialog";
import { InterfaceIcon, displayText } from "./OntologyInterfaceUi";
import { interfaceCopy } from "./ontologyInterfaceCopy";
import "./OntologyInterfacesWorkspace.css";
import "./OntologyInterfacesOfficial.css";

export type InterfaceSection = "overview" | "properties" | "links" | "actions" | "implementations" | "extensions" | "permissions" | "history";

type Props = {
  canEdit?: boolean;
  actionTypes: ActionType[];
  createOpen: boolean;
  projectBinding?: ProjectResourceBinding;
  projectOptions: FileExplorerRecord[];
  registry: OntologyRegistryResponse;
  saving: boolean;
  selected: OntologyInterface | null;
  onCloseCreate: () => void;
  onCreate: () => void;
  onSaveDraft: (draft: OntologyAuxiliaryResourceDraft) => Promise<void>;
  onSelect: (ontologyInterface: OntologyInterface) => void;
  onSelectObjectType: (objectType: ObjectType) => void;
  onBack: () => void;
};

export function OntologyInterfacesWorkspace({
  canEdit = true,
  actionTypes,
  createOpen,
  projectBinding,
  projectOptions,
  registry,
  saving,
  selected,
  onCloseCreate,
  onCreate,
  onSaveDraft,
  onSelect,
  onSelectObjectType,
  onBack
}: Props) {
  const i18n = useI18n();
  const copy = interfaceCopy(i18n.locale);
  const [query, setQuery] = useState("");
  const [implementationOpen, setImplementationOpen] = useState(false);
  const [section, setSection] = useState<InterfaceSection>("overview");
  useEffect(() => {
    setSection("overview");
    setImplementationOpen(false);
  }, [selected?.id, canEdit]);

  if (selected) {
    return (
      <>
        <InterfaceDetail
          key={selected.id}
          canEdit={canEdit}
          actionTypes={actionTypes}
          copy={copy}
          ontologyInterface={selected}
          projectBinding={projectBinding}
          registry={registry}
          saving={saving}
          section={section}
          onBack={onBack}
          onImplement={() => setImplementationOpen(true)}
          onSelectObjectType={onSelectObjectType}
          onSaveDraft={onSaveDraft}
          onSectionChange={setSection}
        />
        <InterfaceImplementationDialog
          actionTypes={actionTypes}
          copy={copy}
          ontologyInterface={selected}
          open={canEdit && implementationOpen}
          projectBinding={projectBinding}
          registry={registry}
          saving={saving}
          onClose={() => setImplementationOpen(false)}
          onSave={onSaveDraft}
        />
      </>
    );
  }

  const interfaces = (registry.interfaces ?? []).filter((item) => {
    const haystack = [item.id, item.apiName, displayText(item.label, i18n.locale), displayText(item.description, i18n.locale)]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(query.trim().toLowerCase());
  });
  return (
    <div className="ontology-interfaces">
      <header className="ontology-interfaces__catalog-header">
        <div>
          <div className="ontology-interfaces__eyebrow">{copy.ontologyManager}</div>
          <h1>{copy.interfaces}</h1>
          <p>{copy.catalogDescription}</p>
        </div>
        {canEdit ? <Button intent="primary" icon="plus" text={copy.newInterface} onClick={onCreate} /> : null}
      </header>
      <Callout className="ontology-interfaces__principle" icon="info-sign">
        <strong>{copy.abstractContract}</strong>
        <span>{copy.abstractContractDescription}</span>
      </Callout>
      <div className="ontology-interfaces__catalog-toolbar">
        <InputGroup
          aria-label={copy.searchInterfaces}
          fill
          leftIcon="search"
          placeholder={copy.searchInterfaces}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        <Tag minimal>{interfaces.length}</Tag>
      </div>
      {interfaces.length ? (
        <div className="ontology-interfaces__grid">
          {interfaces.map((item) => (
            <Button className="ontology-interface-card" key={item.id} minimal onClick={() => onSelect(item)}>
              <InterfaceIcon icon={item.icon} />
              <span className="ontology-interface-card__body">
                <strong>{displayText(item.label, i18n.locale) || item.id}</strong>
                <code>{item.apiName || item.id}</code>
                <small>{displayText(item.description, i18n.locale)}</small>
              </span>
              <span className="ontology-interface-card__stats">
                <span><b>{item.propertyRequirements?.length ?? item.propertyIds.length}</b>{copy.properties}</span>
                <span><b>{item.implementedBy.length}</b>{copy.implementations}</span>
                <Icon icon="chevron-right" />
              </span>
            </Button>
          ))}
        </div>
      ) : (
        <div className="ontology-interfaces__empty">
          <InterfaceIcon />
          <h2>{query.trim() ? i18n.t("ontology.catalog.noSearchResults") : copy.noInterfaces}</h2>
          <p>{query.trim() ? i18n.t("ontology.catalog.noSearchResultsDescription") : copy.noInterfacesDescription}</p>
        </div>
      )}
      <InterfaceWizard
        copy={copy}
        existing={null}
        open={canEdit && createOpen}
        projectBinding={projectBinding}
        projectOptions={projectOptions}
        registry={registry}
        saving={saving}
        onClose={onCloseCreate}
        onSave={onSaveDraft}
      />
    </div>
  );
}

export { InterfaceImplementationDialog };
export type { InterfaceImplementationCopy } from "./ontologyInterfaceCopy";
