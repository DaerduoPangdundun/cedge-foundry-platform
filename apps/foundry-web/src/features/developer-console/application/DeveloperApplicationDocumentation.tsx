import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import { AnchorButton, Button, Divider, Icon, Menu, MenuItem, Popover, Tag } from "@blueprintjs/core";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { I18nApi, MessageKey } from "../../../i18n/core";
import { localizedText } from "../../../shared/localized-text";
import type { DeveloperApplicationOperations } from "../developerConsoleClient";
import { copyToClipboard } from "../DeveloperConsoleModel";

export type DeveloperApplicationDocumentationLanguage = "TypeScript" | "Python" | "Java" | "cURL";

export function DeveloperApplicationOntologyDocumentation({ application, operations }: {
  application: DeveloperApplicationRecord;
  operations: DeveloperApplicationOperations;
}) {
  const i18n = useI18n();
  const copy = developerApplicationDocumentationCopy(i18n);
  const readyVersion = operations.versions
    .filter((version) => version.status === "ready")
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
  const objectTypes = readyVersion?.resourceManifest.objectTypes ?? [];
  const interfaceTypes = readyVersion?.resourceManifest.interfaceTypes ?? [];
  const actionTypes = readyVersion?.resourceManifest.actionTypes ?? [];
  const logicFunctions = readyVersion?.resourceManifest.logicFunctions ?? [];
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [selectedInterfaceId, setSelectedInterfaceId] = useState<string | null>(null);
  const [selectedActionId, setSelectedActionId] = useState<string | null>(null);
  const [selectedFunctionId, setSelectedFunctionId] = useState<string | null>(null);
  const [language, setLanguage] = useState<DeveloperApplicationDocumentationLanguage>("TypeScript");
  const contentRef = useRef<HTMLElement | null>(null);
  const selectedObject = objectTypes.find((objectType) => objectType.id === selectedObjectId) ?? null;
  const selectedInterface = interfaceTypes.find((interfaceType) => interfaceType.id === selectedInterfaceId) ?? null;
  const selectedAction = actionTypes.find((actionType) => actionType.id === selectedActionId) ?? null;
  const selectedFunction = logicFunctions.find((definition) => definition.id === selectedFunctionId) ?? null;
  const objectLabel = selectedObject ? osdkDocumentationLabel(localizedText(selectedObject.label, i18n.locale) ?? selectedObject.id) : "";
  const interfaceLabel = selectedInterface ? osdkDocumentationLabel(localizedText(selectedInterface.label, i18n.locale) ?? selectedInterface.id) : "";
  const apiName = selectedObject?.id.replace(/^[^.]*\./, "") ?? "Object";
  const linkedObject = objectTypes.find((objectType) => /supplier/i.test(objectType.id))
    ?? objectTypes.find((objectType) => objectType.id !== selectedObjectId);
  const linkedLabel = linkedObject ? osdkDocumentationLabel(localizedText(linkedObject.label, i18n.locale) ?? linkedObject.id) : "Supplier";
  const objectSections = selectedObject ? osdkObjectDocumentationSections(objectLabel, linkedLabel, copy) : [];

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [selectedObjectId]);

  const scrollToSection = (sectionId: string) => {
    const content = contentRef.current;
    const section = contentRef.current?.querySelector<HTMLElement>(`[data-doc-section="${sectionId}"]`);
    if (!content || !section) return;
    const nextTop = section.getBoundingClientRect().top - content.getBoundingClientRect().top + content.scrollTop;
    content.scrollTo({ top: Math.max(0, nextTop - 20), behavior: "smooth" });
  };

  return (
    <section className="developer-console-api-docs" aria-label={i18n.t("developerConsole.detail.ontologySdkDocumentation")}>
      <aside className="developer-console-api-docs__sidebar">
        <h2>{copy.apiDocumentation}</h2>
        <strong>{copy.guides}</strong>
        <Button active={!selectedObject && !selectedInterface && !selectedAction && !selectedFunction} alignText="left" minimal onClick={() => { setSelectedObjectId(null); setSelectedInterfaceId(null); setSelectedActionId(null); setSelectedFunctionId(null); }} text={copy.loadData} />
        <Button alignText="left" minimal text={copy.uploadAttachments} />
        <Button alignText="left" minimal text={copy.uploadMedia} />
        <AnchorButton alignText="left" href="#migrating" minimal rightIcon="share" text={copy.migrateSdk} />
        <AnchorButton alignText="left" href="#marketplace" minimal rightIcon="share" text={copy.marketplaceDeployment} />
        <AnchorButton alignText="left" href="#bootstrap" minimal rightIcon="share" text={copy.addOsdkToRepository} />
        <Divider />
        <strong>{copy.advanced}</strong>
        <Button alignText="left" minimal text={copy.generateSdk} />
        <Divider />
        <strong>{copy.objectTypes}</strong>
        {objectTypes.map((objectType) => {
          const label = osdkDocumentationLabel(localizedText(objectType.label, i18n.locale) ?? objectType.id);
          const active = selectedObjectId === objectType.id;
          return (
            <div className="developer-console-api-docs__object-entry" key={objectType.id}>
              <Button
                active={active}
                alignText="left"
                fill
                icon="folder-shared-open"
                minimal
                onClick={() => { setSelectedObjectId(objectType.id); setSelectedInterfaceId(null); setSelectedActionId(null); setSelectedFunctionId(null); }}
                text={`[OSDK] ${label}`}
              />
              {active ? (
                <div className="developer-console-api-docs__object-sections">
                  {objectSections.map((section) => (
                    <Button alignText="left" key={section.id} minimal onClick={() => scrollToSection(section.id)} text={section.label} />
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
        <Divider />
        <strong>{copy.actionTypes}</strong>
        {actionTypes.length ? actionTypes.map((actionType) => (
          <Button active={selectedActionId === actionType.id} alignText="left" icon="endorsed" key={actionType.id} minimal onClick={() => { setSelectedActionId(actionType.id); setSelectedObjectId(null); setSelectedInterfaceId(null); setSelectedFunctionId(null); }} text={actionType.title || actionType.id} />
        )) : <span>{copy.noActionTypes}</span>}
        <strong>{copy.interfaces}</strong>
        {interfaceTypes.length ? interfaceTypes.map((interfaceType) => (
          <Button active={selectedInterfaceId === interfaceType.id} alignText="left" icon="layout-auto" key={interfaceType.id} minimal onClick={() => { setSelectedInterfaceId(interfaceType.id); setSelectedObjectId(null); setSelectedActionId(null); setSelectedFunctionId(null); }} text={localizedText(interfaceType.label, i18n.locale) ?? interfaceType.id} />
        )) : <span>{copy.noInterfaces}</span>}
        <strong>{copy.functions}</strong>
        {logicFunctions.length ? logicFunctions.map((definition) => (
          <Button active={selectedFunctionId === definition.id} alignText="left" icon="function" key={definition.id} minimal onClick={() => { setSelectedFunctionId(definition.id); setSelectedObjectId(null); setSelectedInterfaceId(null); setSelectedActionId(null); }} text={localizedText(definition.title, i18n.locale) ?? definition.id} />
        )) : <span>{copy.noFunctions}</span>}
      </aside>
      <main className="developer-console-api-docs__content" ref={contentRef}>
        <header>
          <div>
            {selectedObject ? <Icon icon="folder-shared-open" size={26} /> : selectedInterface ? <Icon icon="layout-auto" size={26} /> : selectedAction ? <Icon icon="endorsed" size={26} /> : selectedFunction ? <Icon icon="function" size={26} /> : null}
            <h1>{selectedObject ? `[OSDK] ${objectLabel}` : selectedInterface ? `[OSDK] ${interfaceLabel}` : selectedAction ? selectedAction.title : selectedFunction ? localizedText(selectedFunction.title, i18n.locale) ?? selectedFunction.id : copy.loadingData}</h1>
            {selectedObject ? <span>{copy.viewIn} <strong>{copy.publicOntology}</strong> <Icon icon="share" /></span> : null}
          </div>
          <div className="developer-console-api-docs__selectors">
            <Popover content={<Menu>{(["TypeScript", "Python", "Java", "cURL"] as const).map((item) => <MenuItem active={language === item} key={item} onClick={() => setLanguage(item)} text={item} />)}</Menu>} placement="bottom-end">
              <Button icon="code" minimal rightIcon="caret-down" text={language} />
            </Popover>
            <Tag minimal>{readyVersion?.semver ?? "—"}</Tag>
          </div>
        </header>
        {selectedObject ? (
          <DeveloperApplicationObjectTypeDocumentation
            apiName={apiName}
            application={application}
            linkedLabel={linkedLabel}
            language={language}
            objectLabel={objectLabel}
            objectType={selectedObject}
          />
        ) : selectedInterface ? <DeveloperApplicationInterfaceDocumentation application={application} interfaceType={selectedInterface} language={language} />
          : selectedAction ? <DeveloperApplicationActionDocumentation action={selectedAction} application={application} language={language} />
          : selectedFunction ? <DeveloperApplicationFunctionDocumentation application={application} definition={selectedFunction} language={language} />
            : <DeveloperApplicationLoadingDataDocumentation application={application} language={language} objectTypes={objectTypes} />}
      </main>
    </section>
  );
}

function DeveloperApplicationInterfaceDocumentation({ application, interfaceType, language }: {
  application: DeveloperApplicationRecord;
  interfaceType: DeveloperApplicationOperations["versions"][number]["resourceManifest"]["interfaceTypes"][number];
  language: DeveloperApplicationDocumentationLanguage;
}) {
  const i18n = useI18n();
  const copy = developerApplicationDocumentationCopy(i18n);
  const properties = interfaceType.propertyRequirements ?? [];
  const accessor = interfaceType.id.replace(/[^A-Za-z0-9]+(.)/g, (_, character: string) => character.toUpperCase()).replace(/^[^A-Za-z_]/, "resource_");
  const code = language === "TypeScript"
    ? `const page = await client.interfaces.${accessor}.query({ pageSize: 30 });`
    : language === "Python"
      ? `page = client.interfaces.${accessor}.query(page_size=30)`
      : language === "Java"
        ? `var pages = client.queryInterface(${JSON.stringify(interfaceType.id)}, "{\\\"pageSize\\\":30}");`
        : `curl --request POST \\\n  --url "$FOUNDRY_URL/api/objects/query?projectId=${application.projectId}&scope=project" \\\n  --header "Authorization: Bearer $TOKEN"`;
  return (
    <article className="developer-console-api-docs__article">
      <p>{localizedText(interfaceType.description, i18n.locale) ?? copy.governedInterface(interfaceType.id)}</p>
      <section><h2>{copy.implementedBy}</h2><div>{interfaceType.implementedBy.map((id) => <Tag key={id}>{id}</Tag>)}</div></section>
      <section><h2>{copy.properties}</h2>{properties.length ? <dl>{properties.map((property) => <div key={property.propertyId}><dt><code>{property.apiName ?? property.propertyId}</code></dt><dd>{property.type}{property.required ? ` · ${copy.required}` : ""}</dd></div>)}</dl> : <p>{copy.noRequiredProperties}</p>}</section>
      <section><h2>{copy.queryInterface}</h2><DeveloperApplicationReferenceCodeBlock code={code} endpoint="/api/objects/query" method="POST" /></section>
    </article>
  );
}

export function osdkDocumentationLabel(label: string): string {
  return label.replace(/^\[OSDK\]\s*/i, "");
}

export function osdkObjectDocumentationSections(
  objectLabel: string,
  linkedLabel: string,
  copy: DeveloperApplicationDocumentationCopy
) {
  return [
    { id: "load-single", label: copy.loadSingle(objectLabel) },
    { id: "load-pages", label: copy.loadPages(objectLabel) },
    { id: "load-all", label: copy.loadAll(objectLabel) },
    { id: "load-ordered", label: copy.loadOrderedResults },
    { id: "load-linked", label: copy.loadLinked(linkedLabel) },
    { id: "filtering", label: copy.filtering },
    { id: "search-filters", label: copy.searchFilterTypes },
    { id: "aggregations", label: copy.aggregations },
    { id: "aggregation-types", label: copy.aggregationTypes },
    { id: "group-by-types", label: copy.groupByTypes },
    { id: "object-set-operations", label: copy.objectSetOperations },
    { id: "operation-types", label: copy.operationTypes },
    { id: "derived-properties", label: copy.derivedProperties },
    { id: "link-aggregations", label: copy.linkAggregationTypes },
    { id: "metadata", label: copy.loadMetadata(objectLabel) },
    { id: "subscribe", label: copy.subscribeObjectSets }
  ];
}

function DeveloperApplicationLoadingDataDocumentation({ application, language, objectTypes }: {
  application: DeveloperApplicationRecord;
  language: DeveloperApplicationDocumentationLanguage;
  objectTypes: NonNullable<DeveloperApplicationOperations["versions"][number]["resourceManifest"]>["objectTypes"];
}) {
  const copy = developerApplicationDocumentationCopy(useI18n());
  const objectType = objectTypes.find((candidate) => /delivery/i.test(candidate.id)) ?? objectTypes[0];
  const apiName = objectType?.id.replace(/^[^.]*\./, "") ?? "OsdkDeliveryLog";
  const endpoint = `/v2/ontologies/${application.projectId}/objects/${apiName}`;
  return (
    <div className="developer-console-api-docs__article">
      <p>{copy.loadDataIntro}</p>
      <Divider />
      <h2>{copy.loadingIndividualObjects}</h2>
      <p>{copy.loadingIndividualObjectsHelp}</p>
      <p>{copy.sdkLinkTraversalHelp}</p>
      <DeveloperApplicationDocsCodeBlock application={application} endpoint={`${endpoint}/{primaryKey}`} language={language} objectName={apiName} variant="one" />
      <Divider />
      <h2>{copy.loadingObjectLists}</h2>
      <h3>{copy.loadingPages}</h3>
      <p>{copy.loadingPagesHelp}</p>
      <p>{copy.objectsLimitHelp}</p>
      <DeveloperApplicationDocsCodeBlock application={application} endpoint={endpoint} language={language} objectName={apiName} variant="page" />
    </div>
  );
}

function DeveloperApplicationObjectTypeDocumentation({ apiName, application, language, linkedLabel, objectLabel, objectType }: {
  apiName: string;
  application: DeveloperApplicationRecord;
  language: DeveloperApplicationDocumentationLanguage;
  linkedLabel: string;
  objectLabel: string;
  objectType: DeveloperApplicationOperations["versions"][number]["resourceManifest"]["objectTypes"][number];
}) {
  const i18n = useI18n();
  const copy = developerApplicationDocumentationCopy(i18n);
  const endpoint = `/v2/ontologies/${application.projectId}/objects/${apiName}`;
  return (
    <div className="developer-console-api-docs__article developer-console-api-docs__article--object">
      <h3>{copy.description}</h3>
      <p><em>{localizedText(objectType.description, i18n.locale) || copy.noDescription}</em></p>
      <h3>{copy.properties}</h3>
      <div className="developer-console-api-docs__properties" role="table" aria-label={copy.objectProperties(objectLabel)}>
        <div role="row"><strong>{copy.property}</strong><strong>{copy.apiName}</strong><strong>{copy.type}</strong><strong>{copy.description}</strong></div>
        {objectType.properties.map((property) => (
          <div key={property.id} role="row">
            <span>{localizedText(property.label, i18n.locale) ?? property.id}</span>
            <code>{property.id}</code>
            <span>{property.type}</span>
            <em>{localizedText(property.description, i18n.locale) || copy.noDescription}</em>
          </div>
        ))}
      </div>
      <Divider />
      <section data-doc-section="load-single"><h2>{copy.loadSingle(objectLabel)}</h2><h3>{copy.parameters}</h3><p><strong>primaryKey</strong> <code>string</code></p><p>{copy.primaryKeyHelp(objectLabel)}</p><DeveloperApplicationDocsCodeBlock application={application} endpoint={`${endpoint}/{primaryKey}`} language={language} objectName={apiName} variant="one" /></section>
      <Divider />
      <section data-doc-section="load-pages"><h2>{copy.loadPages(objectLabel)}</h2><p>{copy.loadPagesHelp}</p><h3>{copy.parameters}</h3><p><strong>pageSize</strong> <code>integer</code> ({copy.optional})</p><p><strong>pageToken</strong> <code>string</code> ({copy.optional})</p><DeveloperApplicationDocsCodeBlock application={application} endpoint={endpoint} language={language} objectName={apiName} variant="page" /></section>
      <Divider />
      <section data-doc-section="load-all"><h2>{copy.loadAll(objectLabel)}</h2><p>{copy.loadAllHelp}</p><DeveloperApplicationDocsCodeBlock application={application} endpoint="/v2/ontologies/objectSets/loadObjects" language={language} objectName={apiName} variant="all" /></section>
      <Divider />
      <section data-doc-section="load-ordered"><h2>{copy.loadOrderedResults}</h2><p>{copy.loadOrderedHelp}</p><h3>{copy.parameters}</h3><p><strong>field</strong> <code>string</code></p><p><strong>direction</strong> <code>asc</code> | <code>desc</code></p><DeveloperApplicationDocsCodeBlock application={application} endpoint={endpoint} language={language} objectName={apiName} variant="ordered" /></section>
      <Divider />
      <section data-doc-section="load-linked"><h2>{copy.loadLinked(linkedLabel)}</h2><p>{copy.loadLinkedHelp(linkedLabel, objectLabel)}</p><p><strong>primaryKey</strong> <code>string</code></p><p><strong>pageSize</strong> <code>integer</code> ({copy.optional})</p><p><strong>pageToken</strong> <code>string</code> ({copy.optional})</p><DeveloperApplicationDocsCodeBlock application={application} endpoint={`${endpoint}/{primaryKey}/links/${linkedLabel}`} language={language} objectName={apiName} variant="linked" /></section>
      <Divider />
      <section data-doc-section="filtering"><h2>{copy.filtering}</h2><p>{copy.filteringHelp}</p><h3>{copy.parameters}</h3><p><strong>where</strong> <code>SearchQuery</code> ({copy.optional})</p><p><strong>orderBy</strong> <code>OrderByQuery</code> ({copy.optional})</p><DeveloperApplicationDocsCodeBlock application={application} endpoint={`${endpoint}/search`} language={language} objectName={apiName} variant="filter" /></section>
    </div>
  );
}

function DeveloperApplicationActionDocumentation({ action, application, language }: {
  action: DeveloperApplicationOperations["versions"][number]["resourceManifest"]["actionTypes"][number];
  application: DeveloperApplicationRecord;
  language: DeveloperApplicationDocumentationLanguage;
}) {
  const copy = developerApplicationDocumentationCopy(useI18n());
  const endpoint = `/v2/ontologies/${application.projectId}/actions/${action.id}/apply`;
  const parameters = action.parameters.map((parameter) => parameter.id);
  const code = developerApplicationOperationSnippet(language, "action", action.id, endpoint, parameters);
  return (
    <div className="developer-console-api-docs__article">
      <p>{action.description || copy.noDescription}</p>
      <h2>{copy.applyAction}</h2>
      <p><Tag minimal>{action.operation}</Tag> <Tag minimal>{action.riskLevel}</Tag></p>
      <h3>{copy.parameters}</h3>
      {action.parameters.length ? <ul>{action.parameters.map((parameter) => <li key={parameter.id}><code>{parameter.id}</code> · {parameter.type}{parameter.required ? ` · ${copy.required}` : ""}</li>)}</ul> : <p>{copy.noParameters}</p>}
      <DeveloperApplicationReferenceCodeBlock code={code} endpoint={endpoint} method="POST" />
    </div>
  );
}

function DeveloperApplicationFunctionDocumentation({ application, definition, language }: {
  application: DeveloperApplicationRecord;
  definition: DeveloperApplicationOperations["versions"][number]["resourceManifest"]["logicFunctions"][number];
  language: DeveloperApplicationDocumentationLanguage;
}) {
  const i18n = useI18n();
  const copy = developerApplicationDocumentationCopy(i18n);
  const apiName = definition.apiName || definition.id;
  const endpoint = `/v2/functions/${apiName}/execute`;
  const code = developerApplicationOperationSnippet(language, "function", apiName, endpoint, definition.inputs.map((input) => input.id));
  return (
    <div className="developer-console-api-docs__article">
      <p>{localizedText(definition.description, i18n.locale) || copy.noDescription}</p>
      <h2>{copy.executeFunction}</h2>
      <p><Tag minimal>{definition.status}</Tag> <Tag minimal>{definition.version}</Tag></p>
      <h3>{copy.inputs}</h3>
      {definition.inputs.length ? <ul>{definition.inputs.map((input) => <li key={input.id}><code>{input.id}</code> · {input.type}{input.required ? ` · ${copy.required}` : ""}</li>)}</ul> : <p>{copy.noInputs}</p>}
      <h3>{copy.outputs}</h3>
      {definition.outputs.length ? <ul>{definition.outputs.map((output) => <li key={output.id}><code>{output.id}</code> · {output.type}</li>)}</ul> : <p>{copy.noOutputs}</p>}
      <DeveloperApplicationReferenceCodeBlock code={code} endpoint={endpoint} method="POST" />
    </div>
  );
}

function DeveloperApplicationDocsCodeBlock({ application, endpoint, language, objectName, variant }: {
  application: DeveloperApplicationRecord;
  endpoint: string;
  language: DeveloperApplicationDocumentationLanguage;
  objectName: string;
  variant: "one" | "page" | "all" | "ordered" | "linked" | "filter";
}) {
  const method = variant === "all" || variant === "filter" ? "POST" : "GET";
  const code = developerApplicationDocumentationSnippet(application.slug, language, objectName, endpoint, variant);
  return <DeveloperApplicationReferenceCodeBlock code={code} endpoint={endpoint} method={method} />;
}

function DeveloperApplicationReferenceCodeBlock({ code, endpoint, method }: { code: string; endpoint: string; method: "GET" | "POST" }) {
  const copy = developerApplicationDocumentationCopy(useI18n());
  return (
    <div className="developer-console-api-docs__code">
      <header><strong>{method}</strong><code>{endpoint}</code><Button icon="clipboard" minimal aria-label={copy.copyCode} onClick={() => void copyToClipboard(code)} /></header>
      <pre><code>{code}</code></pre>
    </div>
  );
}

export function developerApplicationDocumentationCopy(i18n: I18nApi) {
  const t = (key: string, values?: Record<string, string | number>) =>
    i18n.t(`developerConsole.docs.${key}` as MessageKey, values);
  return {
    actionTypes: t("actionTypes"), addOsdkToRepository: t("addOsdkToRepository"),
    advanced: t("advanced"), aggregationTypes: t("aggregationTypes"), aggregations: t("aggregations"),
    apiDocumentation: t("apiDocumentation"), apiName: t("apiName"), applyAction: t("applyAction"),
    copyCode: t("copyCode"), derivedProperties: t("derivedProperties"), description: t("description"),
    executeFunction: t("executeFunction"), filtering: t("filtering"), filteringHelp: t("filteringHelp"),
    functions: t("functions"), generateSdk: t("generateSdk"), groupByTypes: t("groupByTypes"),
    guides: t("guides"), implementedBy: t("implementedBy"), inputs: t("inputs"),
    interfaces: t("interfaces"), linkAggregationTypes: t("linkAggregationTypes"), loadAllHelp: t("loadAllHelp"),
    loadData: t("loadData"), loadDataIntro: t("loadDataIntro"), loadOrderedHelp: t("loadOrderedHelp"),
    loadOrderedResults: t("loadOrderedResults"), loadPagesHelp: t("loadPagesHelp"),
    loadingData: t("loadingData"), loadingIndividualObjects: t("loadingIndividualObjects"),
    loadingIndividualObjectsHelp: t("loadingIndividualObjectsHelp"), loadingObjectLists: t("loadingObjectLists"),
    loadingPages: t("loadingPages"), loadingPagesHelp: t("loadingPagesHelp"), marketplaceDeployment: t("marketplaceDeployment"),
    migrateSdk: t("migrateSdk"), noActionTypes: t("noActionTypes"), noDescription: t("noDescription"),
    noFunctions: t("noFunctions"), noInputs: t("noInputs"), noInterfaces: t("noInterfaces"),
    noOutputs: t("noOutputs"), noParameters: t("noParameters"), noRequiredProperties: t("noRequiredProperties"),
    objectSetOperations: t("objectSetOperations"), objectTypes: t("objectTypes"), objectsLimitHelp: t("objectsLimitHelp"),
    operationTypes: t("operationTypes"), optional: t("optional"), outputs: t("outputs"),
    parameters: t("parameters"), properties: t("properties"), property: t("property"),
    publicOntology: t("publicOntology"), queryInterface: t("queryInterface"), required: t("required"),
    sdkLinkTraversalHelp: t("sdkLinkTraversalHelp"), searchFilterTypes: t("searchFilterTypes"),
    subscribeObjectSets: t("subscribeObjectSets"), type: t("type"), uploadAttachments: t("uploadAttachments"),
    uploadMedia: t("uploadMedia"), viewIn: t("viewIn"),
    governedInterface: (id: string) => t("governedInterface", { id }),
    loadAll: (object: string) => t("loadAll", { object }),
    loadLinked: (object: string) => t("loadLinked", { object }),
    loadLinkedHelp: (linked: string, object: string) => t("loadLinkedHelp", { linked, object }),
    loadMetadata: (object: string) => t("loadMetadata", { object }),
    loadPages: (object: string) => t("loadPages", { object }),
    loadSingle: (object: string) => t("loadSingle", { object }),
    objectProperties: (object: string) => t("objectProperties", { object }),
    primaryKeyHelp: (object: string) => t("primaryKeyHelp", { object })
  };
}

export type DeveloperApplicationDocumentationCopy = ReturnType<typeof developerApplicationDocumentationCopy>;

export function developerApplicationDocumentationSnippet(
  applicationSlug: string,
  language: DeveloperApplicationDocumentationLanguage,
  objectName: string,
  endpoint: string,
  variant: "one" | "page" | "all" | "ordered" | "linked" | "filter"
): string {
  const typescript = {
    one: `const object = await client(${objectName}).fetchOne("Id");`,
    page: `const page = await client(${objectName}).fetchPage({ $pageSize: 30 });`,
    all: `for await (const object of client(${objectName}).asyncIter()) {\n  objects.push(object);\n}`,
    ordered: `const page = await client(${objectName}).fetchPage({\n  $orderBy: { status: "asc" },\n  $pageSize: 30\n});`,
    linked: `return client(${objectName}).pivotTo("linkedObject").fetchPage();`,
    filter: `const page = await client(${objectName})\n  .where({ status: { isNull: true } })\n  .fetchPage({ $pageSize: 30 });`
  } as const;
  if (language === "TypeScript") return `import { ${objectName} } from "@${applicationSlug}/sdk";\nimport { client } from "./client";\n\n${typescript[variant]}`;
  if (language === "Python") {
    const operation = variant === "one"
      ? `result = client.ontology.objects.${objectName}.get(primary_key="Id")`
      : `result = client.ontology.objects.${objectName}.page(page_size=30)`;
    return `from ${applicationSlug.replace(/-/g, "_")}_sdk import ${objectName}\nfrom client import client\n\n${operation}\nprint(result)`;
  }
  if (language === "Java") {
    const body = JSON.stringify({ objectTypeId: objectName, pageSize: variant === "page" ? 30 : undefined }).replaceAll('"', '\\"');
    return `var result = client.queryObjects("${objectName}", "${body}");\nSystem.out.println(result);`;
  }
  const method = variant === "all" || variant === "filter" ? "POST" : "GET";
  return `curl --request ${method} \\\n  --url "$FOUNDRY_URL${endpoint}" \\\n  --header "Authorization: Bearer $TOKEN" \\\n  --header "Content-Type: application/json"`;
}

export function developerApplicationOperationSnippet(
  language: DeveloperApplicationDocumentationLanguage,
  kind: "action" | "function",
  apiName: string,
  endpoint: string,
  parameters: string[]
): string {
  const payload = parameters.length ? Object.fromEntries(parameters.map((parameter) => [parameter, `<${parameter}>`])) : {};
  if (language === "TypeScript") return `const result = await client.${kind === "action" ? "actions" : "functions"}.${apiName}(${JSON.stringify(payload, null, 2)});`;
  if (language === "Python") return `result = client.${kind === "action" ? "actions" : "functions"}.${apiName}(**${JSON.stringify(payload, null, 2)})`;
  if (language === "Java") return `var result = client.${kind === "action" ? "runAction" : "runFunction"}("${apiName}", ${JSON.stringify(JSON.stringify({ parameters: payload }))});`;
  return `curl --request POST \\\n  --url "$FOUNDRY_URL${endpoint}" \\\n  --header "Authorization: Bearer $TOKEN" \\\n  --header "Content-Type: application/json" \\\n  --data '${JSON.stringify({ parameters: payload })}'`;
}

export function withRequiredOntologySdkOperations(selection: DeveloperApplicationRecord["resourceSelection"]): DeveloperApplicationRecord["resourceSelection"] {
  const operations = new Set(selection.platformOperations);
  if (selection.objectTypeIds.length || selection.interfaceTypeIds.length) {
    operations.add("objects.query");
    operations.add("objects.read");
  }
  if (selection.linkTypeIds.length) operations.add("objects.traverse");
  if (selection.actionTypeIds.length) {
    operations.add("actions.validate");
    operations.add("actions.propose");
  }
  if (selection.logicFunctionIds.length) operations.add("logic.run");
  if (operations.size === selection.platformOperations.length) return selection;
  return { ...selection, platformOperations: [...operations] };
}
